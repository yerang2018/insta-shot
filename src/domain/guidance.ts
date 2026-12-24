import type { NormalizedBox, PoseAction, PoseJoint } from './pose-comparison.ts';
import { faceBelowHorizon, projectIntoGuide, type Observation, type ProjectedObservation } from './observation.ts';
import { lensMatches, type ReferenceLens } from './lens.ts';
import { compareLimbs, looksSeatedFacing, postureOf, type LimbFocus } from './pose-limbs.ts';
import {
  classifyCrop,
  confidentPoint,
  noseY,
  torsoLength,
  type CropKind,
  type Recipe,
} from './recipe.ts';

/** 화면에 띄울 수 있는 안내의 종류. 문장은 phrases.ts에 있다. */
export type InstructionId = PoseAction | 'no-person' | 'level-tilted-left' | 'level-tilted-right' | 'refocus'
  | 'switch-lens' | 'feet-cut' | 'head-cut' | 'sit-down' | 'stand-up' | 'lower-phone';

/** 차이가 조금인지 많이인지. 문장을 "살짝"과 "많이"로 나눠 고를 때 쓴다. */
export type Strength = 'small' | 'large';

/**
 * 합격선 모음. 여기 숫자만 고치면 앱이 얼마나 깐깐하게 볼지가 바뀐다.
 * 지금 값은 임시이고, 정답 시험지 점수를 보면서 예랑님 눈에 맞게 맞춘다.
 */
export type GuidanceConfig = {
  /** 사람 크기 허용 오차. 0.1이면 레퍼런스보다 10% 넘게 크거나 작을 때 거리 안내를 한다. */
  scaleTolerance: number;
  /** 가로 위치 허용 오차(틀 너비 대비). */
  offsetToleranceX: number;
  /** 세로 위치 허용 오차(틀 높이 대비). */
  offsetToleranceY: number;
  /** 좌우 기울기 허용 오차(도). */
  rollToleranceDegrees: number;
  /**
   * 카메라가 이보다 더 내려다보면 폰을 낮추라고 한다(도). 위에서 찍으면 얼굴이 크고 몸이 짧게 나온다.
   * 예랑님이 별로라고 한 사진 33장 중 20장이 13~57도였고, 인플루언서 사진은 선 사진이 모두 10도 아래, 앉은 사진이 20도 아래였다.
   * 레퍼런스를 몇 도로 찍었는지는 사진에서 알 수 없어서, 레퍼런스를 따라 찍을 때는 여유를 두고 잡는다.
   */
  maxPitchDownDegrees: number;
  /** 앉은 레퍼런스일 때의 값. 앉은 사람은 낮아서 조금 더 내려다보게 된다. 앉았는지 섰는지 모르면 두 값의 가운데를 쓴다. */
  maxPitchDownSittingDegrees: number;
  /** 폰을 낮추라는 안내를 끄려면 합격선보다 이만큼 더 세워야 한다(도). */
  pitchReleaseMargin: number;
  /** false면 포즈는 보지 않는다(안내도 안 하고 초록불도 막지 않는다). 기본은 true. 현장 시험용 스위치. */
  checkPose: boolean;
  /** false면 앉았는지 섰는지가 달라도 말하지 않는다. 추천 구도처럼 따라 할 자세가 없을 때 쓴다. */
  checkPosture: boolean;
  /** 포즈 점수가 이보다 낮으면 포즈 안내를 한다(0~100). */
  minPoseScore: number;
  /** 포즈 안내를 끄려면 합격선보다 이만큼 더 높아야 한다. */
  poseReleaseMargin: number;
  /** 팔다리 하나라도 이 각도보다 많이 다르면 포즈 안내를 한다(도). 예랑님이 고른 "눈에 띄게 다르면 안 됨"이다. */
  maxLimbDegrees: number;
  /** 포즈 안내를 끄려면 합격선보다 이만큼 더 가까워야 한다(도). */
  limbReleaseMargin: number;
  /**
   * 완충: 이미 안내 중인 항목은 허용 오차의 이 비율 안으로 들어와야 꺼진다.
   * 폰을 든 손이 화면의 2%쯤 천천히 흔들려도 켜졌다 꺼졌다 하지 않으려면 0.5가 필요했다(떨림 시험으로 확인).
   */
  releaseFactor: number;
  /** 차이가 허용 오차의 이 배수를 넘으면 "많이"로 본다. */
  largeFactor: number;
  /** 관절 점을 믿는 최소 자신감 점수. */
  minLandmarkConfidence: number;
  /** 사람이 이보다 흐리면 초점 안내를 한다(0~1). 줄인 사진 시험에서 또렷한 61장은 모두 0.42 아래, 많이 흐린 폰 사진은 0.72였다. 살짝 흐린 폰 사진(0.48)은 통과한다. */
  maxBlur: number;
  /** 초점 안내를 끄려면 합격선보다 이만큼 더 또렷해야 한다. */
  blurReleaseMargin: number;
};

export const DEFAULT_GUIDANCE_CONFIG: GuidanceConfig = {
  scaleTolerance: 0.1,
  offsetToleranceX: 0.06,
  offsetToleranceY: 0.06,
  rollToleranceDegrees: 3,
  maxPitchDownDegrees: 15,
  maxPitchDownSittingDegrees: 22,
  pitchReleaseMargin: 2,
  checkPose: true,
  checkPosture: true,
  minPoseScore: 75,
  poseReleaseMargin: 5,
  maxLimbDegrees: 25,
  limbReleaseMargin: 5,
  releaseFactor: 0.5,
  largeFactor: 2.5,
  minLandmarkConfidence: 0.4,
  maxBlur: 0.52,
  blurReleaseMargin: 0.04,
};

/** segments 몸의 여러 부위 길이, few 어깨너비처럼 덜 정확한 부위 몇 개, torso 몸통 길이, box 사람 틀 높이, box-width 사람 틀 너비, box-cut 위아래가 다 잘릴 만큼 가까움. */
export type ScaleBasis = 'segments' | 'torso' | 'few' | 'box' | 'box-width' | 'box-cut' | 'unknown';

/** 개발용 화면과 채점 결과에 적는 이름. */
export const SCALE_BASIS_NAMES: Record<ScaleBasis, string> = {
  segments: '몸 부위 길이', torso: '몸통 길이', few: '부위 몇 개', box: '사람 틀 높이', 'box-width': '사람 틀 너비', 'box-cut': '위아래 잘림', unknown: '못 잼',
};

export type Measurement =
  | { status: 'no-person' }
  | {
    status: 'measured';
    /** 지금 사람 크기 ÷ 레퍼런스 사람 크기. 1보다 작으면 멀리서 찍고 있다는 뜻. */
    scaleRatio: number;
    /** 크기를 무엇으로 쟀는지. unknown이면 잴 자가 없어서 거리는 말하지 않는다(scaleRatio는 1). */
    scaleBasis: ScaleBasis;
    /** 양수면 사람이 레퍼런스보다 오른쪽에 있다. */
    horizontalOffset: number;
    /** 양수면 사람이 레퍼런스보다 아래에 있다. */
    verticalOffset: number;
    /** 세로 위치를 무엇으로 쟀는지. 몸통 가운데, 어깨 높이, 코, 사람 틀 윗변 순으로 양쪽 모두에서 잴 수 있는 첫 번째를 쓴다. */
    verticalBasis: 'torso' | 'shoulders' | 'nose' | 'box';
    /** 양수면 폰이 오른쪽으로 기울었다. 센서 값이 없으면 null. */
    rollOffset: number | null;
    /** 카메라가 내려다보는 각도가 합격선을 얼마나 넘었는지(도). 음수면 괜찮다. 센서 값이 없거나 레퍼런스도 위에서 찍은 사진이면 null. */
    pitchExcess: number | null;
    /** 사람이 흐린 정도(0~1). 못 쟀으면 null. */
    blur: number | null;
    /** 포즈가 닮은 정도(0~100). 믿을 만큼 잴 수 없으면 null. */
    poseScore: number | null;
    /** 포즈에서 가장 많이 다른 부위. 포즈 안내 문장을 고를 때 쓴다. */
    poseFocus: LimbFocus | null;
    /** 비교한 모든 부위의 차이. 포즈를 못 쟀으면 빈 목록. */
    poseLimbs: LimbFocus[];
    /** 지금 화면에서 사람이 어디까지 나왔는지. */
    crop: CropKind;
    /** 몸이 잘린 정도가 레퍼런스와 다를 때, 레퍼런스에서는 어디까지 나왔는지. 거리 안내 문장에 쓴다. 같거나 모르면 null. */
    cropGoal: { wider: boolean; crop: CropKind } | null;
    /** 발끝에서 비교 틀 아랫변까지 남은 여백. 레퍼런스에 발밑 여백이 없으면 비교하지 않으므로 null. */
    footRoom: number | null;
    /** 머리 끝에서 비교 틀 윗변까지 남은 여백. 비교하지 않으면 null. */
    headRoom: number | null;
    /** 바꿔야 할 렌즈 배율. 이미 맞거나 레퍼런스의 렌즈를 모르면 null. */
    lens: ReferenceLens | null;
    /**
     * 레퍼런스는 앉았는데 서 있으면 'sit'. 같거나 모르면 null. 포즈 안내를 꺼도 본다.
     * 'stand'는 지금 쓰지 않는다: 카메라를 보고 의자에 앉은 사진은 허벅지가 아래로 뻗어 선 것처럼 읽혀서(캡처 7060, 7062) 앉아 있는 사람에게 "서 주세요"라고 할 수 있다.
     */
    postureGoal: 'sit' | 'stand' | null;
  };

export type Choice = { instruction: InstructionId; strength: Strength };

export type Evaluation = Choice & { measurement: Measurement; matchPercent: number | null };

function centerX(box: NormalizedBox): number {
  return box.x + box.width / 2;
}

type Landmarks = Observation['landmarks'];

/** 크기를 재는 자로 쓰는 부위. 양쪽 사진에서 모두 또렷한 것만 쓴다. */
const RULERS: [PoseJoint, PoseJoint][] = [
  ['leftShoulder', 'leftHip'], ['rightShoulder', 'rightHip'],
  ['leftShoulder', 'leftElbow'], ['leftElbow', 'leftWrist'], ['rightShoulder', 'rightElbow'], ['rightElbow', 'rightWrist'],
  ['leftHip', 'leftKnee'], ['leftKnee', 'leftAnkle'], ['rightHip', 'rightKnee'], ['rightKnee', 'rightAnkle'],
];
/** 어깨너비와 골반너비는 몸을 조금만 돌려도 좁아 보인다. 그래서 팔다리까지 5개 이상 모여 가운데 값이 버텨 줄 때만 함께 쓴다. */
const WIDTH_RULERS: [PoseJoint, PoseJoint][] = [['leftShoulder', 'rightShoulder'], ['leftHip', 'rightHip']];
/** 자가 이보다 적으면 팔 하나만 굽혀도 크기가 틀어져서 쓰지 않는다. */
const MIN_RULERS = 5;
/** 가슴 위 사진에서 몸통 대신 쓰는 자: 코에서 양 어깨까지. 앉거나 가까이 서면 사람 틀이 팔다리나 의자까지 잡아서 틀보다 낫다. */
const HEAD_RULERS: [PoseJoint, PoseJoint][] = [['nose', 'leftShoulder'], ['nose', 'rightShoulder']];
/** 레퍼런스에서 이보다 짧게 보이는 부위는 자로 쓰지 않는다(사진 높이의 2%). */
const MIN_RULER_LENGTH = 0.02;
const TORSO_JOINTS = ['leftShoulder', 'rightShoulder', 'leftHip', 'rightHip'] as const;

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 가운데 값. 자세가 달라져 한두 부위가 짧거나 길게 보여도 끌려가지 않는다. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** 부위마다 "지금 길이 ÷ 레퍼런스 길이". */
function lengthRatios(reference: Landmarks, live: Landmarks, rulers: [PoseJoint, PoseJoint][], aspect: number, confidence: number): number[] {
  const length = (landmarks: Landmarks, from: PoseJoint, to: PoseJoint) => {
    const a = landmarks[from], b = landmarks[to];
    return confidentPoint(a, confidence) && confidentPoint(b, confidence) ? Math.hypot((a.x - b.x) * aspect, a.y - b.y) : null;
  };
  return rulers.flatMap(([from, to]) => {
    const before = length(reference, from, to), now = length(live, from, to);
    return before != null && now != null && before >= MIN_RULER_LENGTH ? [now / before] : [];
  });
}

/**
 * 지금 사람 크기 ÷ 레퍼런스 사람 크기. 믿을 만한 자부터 차례로 쓴다.
 * 몸 부위 여러 개 → 몸통 → 사람 틀 높이 → 사람 틀 너비 → 남은 부위 몇 개 → 못 잼.
 * 사람 틀은 손에 든 물건이나 발밑 물건까지 들어가기도 해서 관절보다 덜 정확하다.
 */
function sizeDifference(recipe: Recipe, view: ProjectedObservation, person: NormalizedBox, config: GuidanceConfig): { ratio: number; basis: ScaleBasis } {
  const live = view.landmarks;
  const confidence = config.minLandmarkConfidence;
  const all = lengthRatios(recipe.landmarks, live, [...RULERS, ...WIDTH_RULERS], recipe.aspect, confidence);
  if (all.length >= MIN_RULERS) return { ratio: median(all), basis: 'segments' };
  const torso = lengthRatios(recipe.landmarks, live, RULERS.slice(0, 2), recipe.aspect, confidence);
  if (torso.length > 0) return { ratio: average(torso), basis: 'torso' };
  if (recipe.source === 'curated') {
    const upper = upperBodyRatio(recipe.landmarks, live, recipe.aspect, confidence);
    if (upper != null) return { ratio: upper, basis: 'few' };
  }
  if (recipe.crop === 'chest-up' || view.clippedVertically) {
    // 상반신 사진은 사람 틀이 자주 틀린다(아래로 치우치면 틀이 반으로 줄기도 했다). 너무 가까워 골반이 화면 밖에 있을 때도
    // 잘린 틀은 자가 못 된다. 어깨와 코가 보이면 그걸로 잰다.
    const upper = lengthRatios(recipe.landmarks, live, [...WIDTH_RULERS.slice(0, 1), ...HEAD_RULERS], recipe.aspect, confidence);
    if (upper.length >= 2) return { ratio: median(upper), basis: 'few' };
  }

  // 화면에 잘린 틀은 가까이 가도 더 커지지 않아서 자가 될 수 없다.
  // 지금 화면 쪽은 비교 틀이 아니라 카메라 장면 가장자리에서 잘렸는지를 본다. 카메라는 비교 틀보다 넓게 보기 때문에,
  // 비교 틀 밖으로 조금 나간 머리나 발도 카메라에는 다 보인다.
  const now = cutSides(person), before = cutSides(recipe.subject);
  const fullHeight = view.fullPersonHeight ?? person.height, fullWidth = view.fullPersonWidth ?? person.width;
  if (!view.clippedVertically && !before.top && !before.bottom) {
    return { ratio: fullHeight / recipe.subject.height, basis: 'box' };
  }
  if (!before.left && !before.right) {
    const ratio = fullWidth / recipe.subject.width;
    // 양옆까지 잘렸으면 보이는 너비는 실제보다 좁다. 그래도 레퍼런스보다 넓다면 "더 가깝다"는 것은 확실하다.
    if (!view.clippedHorizontally || ratio > 1) return { ratio, basis: 'box-width' };
  }
  if (all.length > 0) return { ratio: median(all), basis: 'few' };
  // 레퍼런스에는 위아래 여백이 있는데 지금은 양쪽이 다 잘렸으면 너무 가까운 것이다.
  if (now.top && now.bottom && !before.top && !before.bottom) {
    return { ratio: Math.max(person.height / recipe.subject.height, 1 + config.scaleTolerance * 1.5), basis: 'box-cut' };
  }
  return { ratio: 1, basis: 'unknown' };
}

/**
 * 추천 구도에서 골반이 안 보일 때(긴 외투, 가방) 어깨너비와 코 높이로 재는 자.
 * 추천 구도의 사람 틀은 평균 몸이라 외투를 입은 사람의 틀과 견주면 틀린다. 몸을 돌리면 어깨너비가, 고개를 숙이면 코 높이가 짧아 보이므로 둘 중 큰 쪽을 믿는다.
 */
function upperBodyRatio(before: Landmarks, now: Landmarks, aspect: number, confidence: number): number | null {
  const read = ({ nose, leftShoulder: left, rightShoulder: right }: Landmarks) =>
    confidentPoint(nose, confidence) && confidentPoint(left, confidence) && confidentPoint(right, confidence)
      ? { width: Math.hypot((left.x - right.x) * aspect, left.y - right.y), neck: (left.y + right.y) / 2 - nose.y } : null;
  const wanted = read(before), seen = read(now);
  return wanted && seen ? Math.max(seen.width / wanted.width, seen.neck / wanted.neck) : null;
}

const EDGE = 0.01;
function cutSides(box: NormalizedBox) {
  return { top: box.y <= EDGE, bottom: box.y + box.height >= 1 - EDGE, left: box.x <= EDGE, right: box.x + box.width >= 1 - EDGE };
}

/**
 * 사람이 레퍼런스 자리에서 얼마나 옮겨져 있는지.
 * 양쪽 사진에서 똑같이 보이는 어깨와 골반끼리만 견준다. 한쪽에서 관절 하나가 안 보인다고 가운데가 옮겨진 것처럼 재지 않기 위해서다.
 * 어깨도 골반도 안 보이면 가로는 사람 틀 가운데, 세로는 코(없으면 사람 틀 윗변)로 잰다.
 */
function positionDifference(recipe: Recipe, live: Landmarks, person: NormalizedBox, confidence: number) {
  // person은 비교 틀에 맞춰 자르기 전의 사람 틀이다. 잘라 낸 틀은 머리가 틀 위로 나가도 0에서 멈춰서 "카메라를 위로"를 못 낸다.
  const shifts = TORSO_JOINTS.flatMap((name) => {
    const before = recipe.landmarks[name], now = live[name];
    return confidentPoint(before, confidence) && confidentPoint(now, confidence) ? [{ name, x: now.x - before.x, y: now.y - before.y }] : [];
  });
  if (shifts.length > 0) {
    return {
      x: average(shifts.map((shift) => shift.x)), y: average(shifts.map((shift) => shift.y)),
      verticalBasis: shifts.some((shift) => shift.name.endsWith('Hip')) ? 'torso' as const : 'shoulders' as const,
    };
  }
  const x = centerX(person) - centerX(recipe.subject);
  const nose = noseY(live, confidence);
  return recipe.noseY != null && nose != null
    ? { x, y: nose - recipe.noseY, verticalBasis: 'nose' as const }
    : { x, y: person.y - recipe.subject.y, verticalBasis: 'box' as const };
}

/** 골반(가슴 위 사진은 어깨)에서 아랫변까지가 몸통(어깨너비)의 몇 배까지면 정말 거기서 잘린 것으로 보는지. 실제 사진에서 허리 위는 0.4 이하, 무릎 위는 0.7~0.9, 무릎이 코트에 가린 전신은 1.7이었다. */
const CUT_REACH: Partial<Record<CropKind, number>> = { 'knee-up': 1.3, 'waist-up': 0.6, 'chest-up': 1.5 };

/** 사람 틀의 아랫변이 이 아래에 있으면 화면 끝에서 잘린 것으로 본다. 사람 틀은 실제보다 조금 짧게 잡힐 때가 있어서 딱 1이 아니어도 된다. */
const CUT_BOTTOM = 0.95;

/** 잘렸는지 확인할 때만 쓰는 자신감 기준. 허리 근처에서 잘리면 골반 점의 자신감이 0.4 언저리를 오가서 조금 낮춘다. */
const CUT_CONFIDENCE = 0.3;
/** 골반이 아예 안 보일 때, 어깨에서 아랫변까지가 어깨너비의 몇 배까지면 잘린 것으로 보는지. 전신은 3배가 넘는다. */
const SHOULDER_REACH = 2.2;

function reallyCut(crop: CropKind, landmarks: Landmarks, person: NormalizedBox, aspect: number): boolean {
  const reach = CUT_REACH[crop];
  const bottom = person.y + person.height;
  if (reach == null || bottom < CUT_BOTTOM) return false;
  const seen = (...names: PoseJoint[]) => names.flatMap((name) => {
    const point = landmarks[name];
    return confidentPoint(point, CUT_CONFIDENCE) ? [point] : [];
  });
  const below = (points: { y: number }[]) => bottom - Math.max(...points.map((point) => point.y));
  const hips = seen('leftHip', 'rightHip'), torso = torsoLength(landmarks, aspect, CUT_CONFIDENCE);
  if (crop !== 'chest-up' && hips.length > 0 && torso != null) return below(hips) / torso < reach;
  const shoulders = seen('leftShoulder', 'rightShoulder');
  if (shoulders.length < 2) return false;
  const width = Math.hypot((shoulders[0].x - shoulders[1].x) * aspect, shoulders[0].y - shoulders[1].y);
  return width > 0 && below(shoulders) / width < (crop === 'chest-up' ? reach : SHOULDER_REACH);
}

const CROP_ORDER: CropKind[] = ['chest-up', 'waist-up', 'knee-up', 'full-body'];

/**
 * 잘린 곳이 다르면 레퍼런스에서는 어디까지 나왔는지 돌려준다.
 * 관절을 못 찾은 것과 정말로 잘린 것을 가리려고, 덜 보이는 쪽이 실제로 그만큼 잘렸는지도 본다.
 */
function cropDifference(recipe: Recipe, crop: CropKind, live: Landmarks, person: NormalizedBox): { wider: boolean; crop: CropKind } | null {
  const wanted = CROP_ORDER.indexOf(recipe.crop), now = CROP_ORDER.indexOf(crop);
  if (wanted < 0 || now < 0 || wanted === now) return null;
  const wider = wanted > now;
  const really = wider
    // 무릎을 순간 못 찾아도 말이 바뀌지 않게, 레퍼런스보다 한 단계 짧은 곳까지만 나왔는지를 본다.
    ? reallyCut(CROP_ORDER[wanted - 1], live, person, recipe.aspect)
    : reallyCut(recipe.crop, recipe.landmarks, recipe.subject, recipe.aspect);
  return really ? { wider, crop: recipe.crop } : null;
}

/** 레퍼런스의 발밑이나 머리 위 여백이 이보다 좁으면, 잘렸는지를 따지지 않는다. */
const MIN_REFERENCE_ROOM = 0.025;
/** 여백이 이보다 좁으면 잘린 것으로 보고, CLEAR만큼 생기면 안 잘린 것으로 본다. */
const CUT_ROOM = 0.005;
const CLEAR_ROOM = 0.015;

function rooms(recipe: Recipe, live: Landmarks, person: NormalizedBox, confidence: number) {
  const { subject } = recipe;
  // 팔을 머리 위로 들면 사람 틀의 윗변은 머리가 아니라 손이다. 그때는 머리가 잘렸는지 알 수 없다.
  const armsUp = (landmarks: Landmarks) => {
    const shoulders = [landmarks.leftShoulder, landmarks.rightShoulder].filter((point) => confidentPoint(point, confidence));
    const hands = [landmarks.leftElbow, landmarks.rightElbow, landmarks.leftWrist, landmarks.rightWrist].filter((point) => confidentPoint(point, confidence));
    return shoulders.length === 0 || hands.some((hand) => hand!.y < Math.min(...shoulders.map((point) => point!.y)));
  };
  return {
    footRoom: recipe.crop === 'full-body' && 1 - (subject.y + subject.height) >= MIN_REFERENCE_ROOM ? 1 - (person.y + person.height) : null,
    headRoom: subject.y >= MIN_REFERENCE_ROOM && !armsUp(recipe.landmarks) && !armsUp(live) ? person.y : null,
  };
}

/**
 * 위에서 내려다본 사진은 머리가 몸통에 비해 크다. 코에서 머리 끝까지가 몸통 길이의 몇 배인지가 이보다 크면 레퍼런스도 위에서 찍은 것으로 본다.
 * 인플루언서 사진은 가운데 값이 0.35이고 열에 아홉이 0.42 아래였다. 그런 레퍼런스에서는 폰을 낮추라고 하지 않는다.
 */
const TOP_VIEW_HEAD = 0.5;
function looksShotFromAbove(recipe: Recipe): boolean {
  if (recipe.torsoLength == null || recipe.noseY == null || recipe.subject.y <= 0.005) return false;
  return (recipe.noseY - recipe.subject.y) / recipe.torsoLength > TOP_VIEW_HEAD;
}

/** 폰이 얼굴보다 이만큼(도) 높으면 앉았는지 섰는지 다리로 가릴 수 없다. */
const HIGH_VIEW_DEGREES = 8;

/** 사람 틀의 높이가 너비의 이만큼이면 서 있는 사람으로 본다. */
const STANDING_OUTLINE = 2.2;

function pitchExcess(recipe: Recipe, pitchDown: number | undefined, posture: ReturnType<typeof postureOf>, config: GuidanceConfig): number | null {
  if (pitchDown == null || !Number.isFinite(pitchDown)) return null;
  if (recipe.maxPitchDownDegrees != null) return pitchDown - recipe.maxPitchDownDegrees;
  if (looksShotFromAbove(recipe)) return null;
  const { maxPitchDownDegrees: standing, maxPitchDownSittingDegrees: sitting } = config;
  if (posture === 'sitting' || looksSeatedFacing(recipe.landmarks)) return pitchDown - sitting;
  // 긴 외투에 무릎이 가리면 자세를 모른다. 그래도 사람 틀이 길쭉하면 선 사람이다(앉은 사진은 정면 의자 두 장을 빼면 모두 2배 아래).
  const tall = recipe.subject.height / (recipe.subject.width * recipe.aspect) >= STANDING_OUTLINE;
  return pitchDown - (posture === 'standing' || tall ? standing : (standing + sitting) / 2);
}

/** 지금 배율이 안 맞을 때 바꿔야 할 렌즈. 레퍼런스의 렌즈를 모르면 말하지 않는다. */
function wantedLens(recipe: Recipe, shownZoom: number | undefined, minShownZoom: number | undefined): ReferenceLens | null {
  if (shownZoom == null) return null;
  if (recipe.avoidUltraWide && lensMatches(0.5, shownZoom)) return 1;
  if (recipe.lens == null || lensMatches(recipe.lens, shownZoom)) return null;
  return recipe.lens !== 0.5 || (minShownZoom ?? 1) < 0.75 ? recipe.lens : null;
}

/** 레시피와 지금 화면의 차이를 항목별로 잰다. AI가 아니라 단순 계산이다. */
export function measure(
  recipe: Recipe,
  observation: Observation,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): Measurement {
  const live = projectIntoGuide(observation, recipe.aspect);
  if (!live.person) return { status: 'no-person' };

  const confidence = config.minLandmarkConfidence;
  const liveCrop = classifyCrop(live.landmarks, confidence);

  const size = sizeDifference(recipe, live, live.person, config);
  const position = positionDifference(recipe, live.landmarks, live.fullPerson ?? live.person, confidence);

  const rollOffset = typeof live.rollDegrees === 'number' ? live.rollDegrees - recipe.rollDegrees : null;

  // 포즈: 팔다리가 뻗은 방향을 비교한다. 양쪽 모두에서 또렷하게 보이는 부위만 본다.
  const limbs = compareLimbs(recipe.landmarks, live.landmarks, recipe.aspect, confidence);
  const poseScore = limbs.status === 'compared' ? limbs.score : null;
  const poseFocus = limbs.status === 'compared' ? limbs.worst : null;
  const poseLimbs = limbs.status === 'compared' ? limbs.limbs : [];
  const wanted = postureOf(recipe.landmarks, recipe.aspect);
  const shown = postureOf(live.landmarks, recipe.aspect);
  // 앉은 사람을 높은 데서 내려다보면 무릎이 내려가 보여 선 것처럼 읽힌다. 이미 앉은 사람에게 "앉아 주세요"라고 하지 않는다.
  const fromHigh = (faceBelowHorizon(observation) ?? 0) > HIGH_VIEW_DEGREES;
  const postureGoal = config.checkPosture && wanted === 'sitting' && shown === 'standing' && !fromHigh ? 'sit' : null;

  return {
    status: 'measured',
    scaleRatio: size.ratio,
    scaleBasis: size.basis,
    horizontalOffset: position.x,
    verticalOffset: position.y,
    verticalBasis: position.verticalBasis,
    rollOffset,
    pitchExcess: pitchExcess(recipe, live.pitchDownDegrees, wanted, config),
    blur: live.blur ?? null,
    poseScore,
    poseFocus,
    poseLimbs,
    crop: liveCrop,
    cropGoal: cropDifference(recipe, liveCrop, live.landmarks, live.person),
    ...rooms(recipe, live.allLandmarks, live.fullPerson ?? live.person, confidence),
    lens: wantedLens(recipe, live.shownZoom, live.minShownZoom),
    postureGoal,
  };
}

/** 차이가 이보다 작으면(도) "조금 더"라고 말한다. */
const GENTLE_DEGREES = 45;
export function poseStrength(focus: LimbFocus | null): Strength {
  return focus != null && focus.differenceDegrees < GENTLE_DEGREES ? 'small' : 'large';
}

/** 포즈를 고쳐야 하는지. 포즈를 못 쟀으면 틀린 말을 하는 대신 아니라고 본다. active는 이미 포즈 안내 중인지. */
export function poseIsOff(
  measurement: Extract<Measurement, { status: 'measured' }>,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
  active = false,
): boolean {
  if (!config.checkPose || measurement.poseScore == null) return false;
  const limit = config.maxLimbDegrees - (active ? config.limbReleaseMargin : 0);
  return measurement.poseScore < config.minPoseScore + (active ? config.poseReleaseMargin : 0)
    || measurement.poseLimbs.some((item) => item.differenceDegrees > limit);
}

/**
 * 차이 중에서 지금 말할 한 가지를 고른다.
 * 순서는 렌즈, 앉기, 거리, 좌우, 폰 높이, 위아래, 잘린 발과 머리, 기울기, 포즈, 초점이다. 큰 것부터 맞춰야 뒤의 안내가 의미가 있다.
 * active는 지금 화면에 떠 있는 안내다. 떠 있는 안내는 조금 더 깐깐한 선을 넘어야 꺼진다(완충).
 */
export function chooseInstruction(
  measurement: Measurement,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
  active: InstructionId | null = null,
): Choice {
  if (measurement.status === 'no-person') return { instruction: 'no-person', strength: 'small' };

  const limit = (base: number, id: InstructionId) => (active === id ? base * config.releaseFactor : base);
  const strength = (deviation: number, base: number): Strength => (
    Math.abs(deviation) > base * config.largeFactor ? 'large' : 'small'
  );
  const pick = (instruction: InstructionId, deviation: number, base: number): Choice => (
    { instruction, strength: strength(deviation, base) }
  );

  // 렌즈를 바꾸면 사람 크기가 크게 달라진다. 그래서 거리보다 먼저 말한다.
  if (measurement.lens != null) return { instruction: 'switch-lens', strength: 'small' };

  // 앉은 사진에 서서 찍으면(또는 그 반대) 키가 달라져서 거리와 위치 안내가 모두 엉뚱해진다. 그래서 먼저 말한다.
  if (measurement.postureGoal) return { instruction: measurement.postureGoal === 'sit' ? 'sit-down' : 'stand-up', strength: 'small' };

  // 많이 내려다보면 몸이 짧아 보여서 크기를 재는 자도 틀어진다. 그때는 거리보다 폰 높이를 먼저 말한다.
  const tooHigh = measurement.pitchExcess != null && measurement.pitchExcess > (active === 'lower-phone' ? -config.pitchReleaseMargin : 0);
  const farTooHigh = tooHigh && (active === 'lower-phone' || measurement.pitchExcess! > STEEP_EXCESS);
  if (farTooHigh && measurement.verticalOffset >= -limit(config.offsetToleranceY, 'tilt-camera-up')) return { instruction: 'lower-phone', strength: 'small' };

  const scale = measurement.scaleRatio - 1;
  if (scale < -limit(config.scaleTolerance, 'move-closer')) return pick('move-closer', scale, config.scaleTolerance);
  if (scale > limit(config.scaleTolerance, 'move-back')) return pick('move-back', scale, config.scaleTolerance);

  const horizontal = measurement.horizontalOffset;
  if (horizontal > limit(config.offsetToleranceX, 'pan-camera-right')) {
    return pick('pan-camera-right', horizontal, config.offsetToleranceX);
  }
  if (horizontal < -limit(config.offsetToleranceX, 'pan-camera-left')) {
    return pick('pan-camera-left', horizontal, config.offsetToleranceX);
  }

  const vertical = measurement.verticalOffset;
  const feetCut = measurement.footRoom != null && measurement.footRoom < (active === 'feet-cut' ? CLEAR_ROOM : CUT_ROOM);
  const headCut = measurement.headRoom != null && measurement.headRoom < (active === 'head-cut' ? CLEAR_ROOM : CUT_ROOM);
  // 카메라를 올리면 발이, 내리면 머리가 잘리게 되는 만큼 여백이 없으면, 뒤로 가야 둘 다 풀린다.
  // 이걸 안 보면 "카메라를 위로"와 "발이 잘려요"가 번갈아 나온다(레퍼런스보다 다리가 길게 나온 사람).
  const shift = Math.abs(vertical) - config.offsetToleranceY * config.releaseFactor;
  const room = vertical < 0 ? measurement.footRoom : measurement.headRoom;
  if (Math.abs(vertical) > config.offsetToleranceY && room != null && room - shift < CUT_ROOM) return { instruction: 'move-back', strength: 'small' };
  // 너무 위에서 내려다보면 얼굴이 크고 몸이 짧게 나온다. 카메라를 위로 들면 풀리는 자리면 그 말을 먼저 하고, 아니면 폰을 낮추라고 한다.
  if (tooHigh && vertical >= -limit(config.offsetToleranceY, 'tilt-camera-up')) {
    return { instruction: 'lower-phone', strength: 'small' };
  }
  if (vertical > limit(config.offsetToleranceY, 'tilt-camera-down')) {
    return pick('tilt-camera-down', vertical, config.offsetToleranceY);
  }
  if (vertical < -limit(config.offsetToleranceY, 'tilt-camera-up')) {
    return pick('tilt-camera-up', vertical, config.offsetToleranceY);
  }

  // 자리와 크기가 합격선 안이어도 발이나 머리가 살짝 잘릴 수 있다.
  if (feetCut || headCut) {
    // 카메라만 움직여서는 반대쪽이 잘리거나 자리가 어긋나면, 뒤로 가야 다 들어온다.
    const need = CLEAR_ROOM - (feetCut ? measurement.footRoom! : measurement.headRoom!);
    const slack = config.offsetToleranceY + (feetCut ? vertical : -vertical);
    if ((feetCut && headCut) || need > slack) return { instruction: 'move-back', strength: 'small' };
    return { instruction: feetCut ? 'feet-cut' : 'head-cut', strength: 'small' };
  }

  const roll = measurement.rollOffset;
  if (roll != null) {
    if (roll > limit(config.rollToleranceDegrees, 'level-tilted-right')) {
      return pick('level-tilted-right', roll, config.rollToleranceDegrees);
    }
    if (roll < -limit(config.rollToleranceDegrees, 'level-tilted-left')) {
      return pick('level-tilted-left', roll, config.rollToleranceDegrees);
    }
  }

  if (poseIsOff(measurement, config, active === 'adjust-pose')) {
    return { instruction: 'adjust-pose', strength: poseStrength(measurement.poseFocus) };
  }

  // 구도와 포즈가 다 맞아도 흐리면 "지금 찍어요"라고 하지 않는다. 못 쟀으면 조용히 넘어간다.
  if (measurement.blur != null) {
    const blurLine = config.maxBlur - (active === 'refocus' ? config.blurReleaseMargin : 0);
    if (measurement.blur > blurLine) return { instruction: 'refocus', strength: 'small' };
  }

  return { instruction: 'hold', strength: 'small' };
}

/** 합격선을 이만큼(도) 넘게 내려다보면 거리보다 폰 높이를 먼저 말한다. */
const STEEP_EXCESS = 8;

/** 일치도에서 내려다본 각도를 셀 때 한 칸으로 보는 크기(도). */
const PITCH_STEP = 5;

/** 화면에 보여 줄 일치도(0~100). 합격 판정에는 쓰지 않고 보여 주기만 한다. */
export function matchPercent(
  measurement: Measurement,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): number | null {
  if (measurement.status === 'no-person') return null;
  const error = (deviation: number, tolerance: number) => Math.min(1, Math.abs(deviation) / (tolerance * 4));
  const errors = [
    error(measurement.scaleRatio - 1, config.scaleTolerance),
    error(measurement.horizontalOffset, config.offsetToleranceX),
    error(measurement.verticalOffset, config.offsetToleranceY),
  ];
  if (measurement.rollOffset != null) errors.push(error(measurement.rollOffset, config.rollToleranceDegrees));
  if (measurement.pitchExcess != null) errors.push(error(Math.max(0, measurement.pitchExcess), PITCH_STEP));

  const worst = Math.max(...errors);
  const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
  const composition = 100 * (1 - (worst + mean) / 2);
  const combined = measurement.poseScore == null
    ? composition
    : composition * 0.7 + measurement.poseScore * 0.3;
  return Math.max(0, Math.min(100, Math.round(combined)));
}

/** 한 장면만 놓고 판정한다. 완충 없이 바로 답이 나와서 정답 시험지 채점에 쓴다. */
export function evaluateOnce(
  recipe: Recipe,
  observation: Observation,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): Evaluation {
  const measurement = measure(recipe, observation, config);
  return { ...chooseInstruction(measurement, config), measurement, matchPercent: matchPercent(measurement, config) };
}
