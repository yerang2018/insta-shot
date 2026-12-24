import {
  DEFAULT_GUIDANCE_CONFIG,
  evaluateOnce,
  type GuidanceConfig,
  type InstructionId,
  SCALE_BASIS_NAMES,
  type Measurement,
} from './guidance.ts';
import { isUsableAspect, type Observation } from './observation.ts';
import { phraseFor, phraseForGuidance } from './phrases.ts';
import { POSE_JOINTS, type NormalizedPoint, type PoseJoint } from './pose-comparison.ts';
import { buildRecipe } from './recipe.ts';

/**
 * 정답 시험지 채점.
 * 예랑님이 사진을 "비슷"(합격)과 "다름"(탈락)으로 나눠 두면, 앱의 판정이 그것과 같은지 채점한다.
 * 파일 이름이 곧 정답이다.
 *   레퍼런스.jpg        따라 찍고 싶은 사진
 *   비슷-1.jpg          합격. 앱이 "지금 찍어요"를 내야 정답
 *   다름-멀다.jpg       탈락. 앱이 "한 걸음 앞으로"를 내야 정답
 *   다름-왼쪽-2.jpg     탈락. 사람이 왼쪽에 치우침. 앱이 "카메라를 왼쪽으로"를 내야 정답
 *   다름.jpg            탈락. 이유를 안 적었으면 초록불만 아니면 정답
 */

export type Expectation =
  | { kind: 'pass' }
  | { kind: 'fail'; reason: string | null; accepted: InstructionId[] | null };

const COMPOSITION_FIXES: InstructionId[] = [
  'move-closer', 'move-back', 'pan-camera-left', 'pan-camera-right', 'tilt-camera-up', 'tilt-camera-down',
];

/** 탈락 이유와, 그때 앱이 내야 하는 안내. */
export const FAIL_REASONS: Record<string, InstructionId[]> = {
  멀다: ['move-closer'],
  작다: ['move-closer'],
  가깝다: ['move-back'],
  크다: ['move-back'],
  왼쪽: ['pan-camera-left'],
  오른쪽: ['pan-camera-right'],
  위: ['tilt-camera-up'],
  아래: ['tilt-camera-down'],
  기울어짐: ['level-tilted-left', 'level-tilted-right'],
  기울었다: ['level-tilted-left', 'level-tilted-right'],
  잘림: COMPOSITION_FIXES,
  잘렸다: COMPOSITION_FIXES,
  포즈: ['adjust-pose'],
  흐림: ['refocus'],
};

const PASS_WORDS = ['비슷', '합격', 'pass'];
const FAIL_WORDS = ['다름', '탈락', '불합격', 'fail'];
const REFERENCE_WORDS = ['레퍼런스', 'reference'];

/** 맥은 한글 파일 이름을 자모로 풀어서 저장한다. 비교하기 전에 한 글자로 다시 모은다. */
function baseName(fileName: string): string {
  return fileName.normalize('NFC').replace(/\.[^.]+$/, '').trim().toLowerCase();
}

export function isReferenceFileName(fileName: string): boolean {
  const name = baseName(fileName);
  return REFERENCE_WORDS.some((word) => name.startsWith(word));
}

/** 파일 이름에서 정답을 읽는다. 정답을 알 수 없는 이름이면 null. */
export function expectationFromFileName(fileName: string): Expectation | null {
  const name = baseName(fileName);
  if (PASS_WORDS.some((word) => name.startsWith(word))) return { kind: 'pass' };
  const failWord = FAIL_WORDS.find((word) => name.startsWith(word));
  if (failWord == null) return null;
  const reason = name
    .slice(failWord.length)
    .split(/[-_\s]+/)
    .find((part) => part.length > 0 && !/^\d+$/.test(part)) ?? null;
  return { kind: 'fail', reason, accepted: reason == null ? null : FAIL_REASONS[reason] ?? null };
}

/** 글자로 저장된 관측값을 읽는다. 형식이 맞지 않으면 null. */
export function parseObservation(value: unknown): Observation | null {
  if (typeof value !== 'object' || value == null) return null;
  const raw = value as Record<string, unknown>;
  if (!isUsableAspect(raw.frameAspect)) return null;

  let person: Observation['person'] = null;
  if (raw.person != null) {
    const box = raw.person as Record<string, unknown>;
    const numbers = [box.x, box.y, box.width, box.height];
    if (!numbers.every((item) => typeof item === 'number' && Number.isFinite(item))) return null;
    person = { x: box.x as number, y: box.y as number, width: box.width as number, height: box.height as number };
  }

  let content: Observation['content'];
  if (typeof raw.content === 'object' && raw.content != null) {
    const box = raw.content as Record<string, unknown>;
    if ([box.x, box.y, box.width, box.height].every((item) => typeof item === 'number' && Number.isFinite(item))) {
      content = { x: box.x as number, y: box.y as number, width: box.width as number, height: box.height as number };
    }
  }

  const landmarks: Observation['landmarks'] = {};
  if (typeof raw.landmarks === 'object' && raw.landmarks != null) {
    for (const joint of POSE_JOINTS as readonly PoseJoint[]) {
      const point = (raw.landmarks as Record<string, unknown>)[joint] as Partial<NormalizedPoint> | undefined;
      if (
        point != null
        && typeof point.x === 'number' && Number.isFinite(point.x)
        && typeof point.y === 'number' && Number.isFinite(point.y)
        && typeof point.confidence === 'number' && Number.isFinite(point.confidence)
      ) {
        landmarks[joint] = { x: point.x, y: point.y, confidence: point.confidence };
      }
    }
  }

  const observation: Observation = { frameAspect: raw.frameAspect, person, landmarks };
  if (typeof raw.rollDegrees === 'number' && Number.isFinite(raw.rollDegrees)) observation.rollDegrees = raw.rollDegrees;
  if (content) observation.content = content;
  return observation;
}

export type SheetShot = { file: string; observation: Observation };
export type SheetCase = { name: string; reference: Observation | null; shots: SheetShot[] };

export type Verdict =
  /** 판정도 안내도 정답. */
  | 'correct'
  /** 합격과 탈락을 틀림. 가장 심각하다. */
  | 'wrong-verdict'
  /** 탈락인 건 맞혔지만 다른 안내를 냄. */
  | 'wrong-instruction'
  /** 채점할 수 없어서 건너뜀. */
  | 'skipped';

export type ShotResult = {
  caseName: string;
  file: string;
  verdict: Verdict;
  /** 사람이 읽는 설명. */
  note: string;
  got: InstructionId | null;
  matchPercent: number | null;
  measurement: Measurement | null;
};

export type SheetReport = {
  results: ShotResult[];
  graded: number;
  skipped: number;
  /** 합격과 탈락을 맞힌 수. */
  verdictCorrect: number;
  /** 안내 문장까지 맞힌 수. */
  instructionCorrect: number;
  verdictAccuracy: number | null;
  instructionAccuracy: number | null;
};

const signedPercent = (value: number) => {
  const rounded = Math.round(value * 100);
  return rounded === 0 ? '0%' : `${rounded > 0 ? '+' : ''}${rounded}%`;
};
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** 측정값을 사람이 읽는 한 줄로 푼다. 합격선을 어떻게 고칠지 정할 때 본다. */
export function describeMeasurement(measurement: Measurement, config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG): string {
  if (measurement.status === 'no-person') return '사람을 찾지 못함';
  const parts = [
    `사람 크기 ${signedPercent(measurement.scaleRatio - 1)} (합격선 ${percent(config.scaleTolerance)}, ${SCALE_BASIS_NAMES[measurement.scaleBasis]} 기준)`,
    `가로 ${signedPercent(measurement.horizontalOffset)} (합격선 ${percent(config.offsetToleranceX)})`,
    `세로 ${signedPercent(measurement.verticalOffset)} (합격선 ${percent(config.offsetToleranceY)})`,
  ];
  if (measurement.rollOffset != null) {
    parts.push(`기울기 ${measurement.rollOffset.toFixed(1)}도 (합격선 ${config.rollToleranceDegrees}도)`);
  }
  parts.push(measurement.poseScore == null
    ? '포즈 판단 안 함'
    : `포즈 ${Math.round(measurement.poseScore)}점 (합격선 ${config.minPoseScore}점)`);
  return parts.join(', ');
}

function gradeShot(
  caseName: string,
  shot: SheetShot,
  reference: Observation | null,
  config: GuidanceConfig,
): ShotResult {
  const skip = (note: string): ShotResult => ({
    caseName, file: shot.file, verdict: 'skipped', note, got: null, matchPercent: null, measurement: null,
  });

  const expectation = expectationFromFileName(shot.file);
  if (expectation == null) return skip('파일 이름이 "비슷"이나 "다름"으로 시작하지 않아서 정답을 알 수 없음');
  if (reference == null) return skip('레퍼런스 파일이 없음');
  const built = buildRecipe(reference);
  if (!built.ok) return skip('레퍼런스에서 사람을 찾지 못해서 레시피를 만들 수 없음');

  const needsRoll = expectation.kind === 'fail' && expectation.accepted?.includes('level-tilted-left');
  if (needsRoll && shot.observation.rollDegrees == null) {
    return skip('기울기는 사진만으로 알 수 없어서 채점하지 않음 (폰의 기울기 센서 값이 필요함)');
  }

  const evaluation = evaluateOnce(built.recipe, shot.observation, config);
  const got = evaluation.instruction;
  const said = `"${phraseForGuidance(got, evaluation.strength, evaluation.measurement.status === 'measured' ? evaluation.measurement : {})}"`;
  const detail = describeMeasurement(evaluation.measurement, config);
  const result = (verdict: Verdict, note: string): ShotResult => ({
    caseName, file: shot.file, verdict, note, got, matchPercent: evaluation.matchPercent, measurement: evaluation.measurement,
  });

  if (expectation.kind === 'pass') {
    return got === 'hold'
      ? result('correct', '합격 사진에 초록불')
      : result('wrong-verdict', `합격이어야 하는데 앱이 ${said}라고 함. ${detail}`);
  }
  if (got === 'hold') return result('wrong-verdict', `탈락이어야 하는데 앱이 초록불을 켬. ${detail}`);
  if (expectation.accepted == null) {
    return result('correct', expectation.reason == null
      ? `탈락 사진에 ${said}`
      : `탈락 사진에 ${said} (이유 "${expectation.reason}"는 목록에 없어서 탈락 여부만 채점)`);
  }
  if (expectation.accepted.includes(got)) return result('correct', `탈락 사진에 ${said}`);
  const wanted = expectation.accepted.map((id) => `"${phraseFor(id)}"`).join(' 또는 ');
  return result('wrong-instruction', `탈락은 맞혔지만 안내가 다름. 기대 ${wanted}, 실제 ${said}. ${detail}`);
}

export function gradeSheet(cases: SheetCase[], config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG): SheetReport {
  const results = cases.flatMap((item) => item.shots.map((shot) => gradeShot(item.name, shot, item.reference, config)));
  const gradedResults = results.filter((item) => item.verdict !== 'skipped');
  const graded = gradedResults.length;
  const verdictCorrect = gradedResults.filter((item) => item.verdict !== 'wrong-verdict').length;
  const instructionCorrect = gradedResults.filter((item) => item.verdict === 'correct').length;
  return {
    results,
    graded,
    skipped: results.length - graded,
    verdictCorrect,
    instructionCorrect,
    verdictAccuracy: graded === 0 ? null : verdictCorrect / graded,
    instructionAccuracy: graded === 0 ? null : instructionCorrect / graded,
  };
}

/** 성적표를 글로 만든다. */
export function formatReport(report: SheetReport): string {
  const lines = ['정답 시험지 채점 결과', ''];
  if (report.graded === 0) {
    lines.push('채점할 사진이 없어요.');
  } else {
    lines.push(`채점한 사진 ${report.graded}장${report.skipped > 0 ? ` (건너뜀 ${report.skipped}장)` : ''}`);
    lines.push(`합격과 탈락 판정: ${report.verdictCorrect}장 정답 (${percent(report.verdictAccuracy!)})`);
    lines.push(`안내 문장까지: ${report.instructionCorrect}장 정답 (${percent(report.instructionAccuracy!)})`);
  }

  const section = (title: string, verdict: Verdict) => {
    const items = report.results.filter((item) => item.verdict === verdict);
    if (items.length === 0) return;
    lines.push('', title);
    for (const item of items) lines.push(`- ${item.caseName}/${item.file}: ${item.note}`);
  };
  section('판정이 틀린 사진 (가장 먼저 고칠 것)', 'wrong-verdict');
  section('안내가 다른 사진', 'wrong-instruction');
  section('건너뛴 사진', 'skipped');
  return lines.join('\n');
}
