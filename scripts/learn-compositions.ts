/**
 * 인플루언서 사진들을 읽은 값에서 추천 구도 표를 만든다.
 *
 *   node --experimental-strip-types scripts/learn-compositions.ts 읽은값.json [--write]
 *
 * 읽은값.json: { "사진 이름": { "a": 가로÷세로, "p": [x, y, 너비, 높이], "j": { "nose": [x, y, 자신감], ... } }, ... }
 * 앉은 사진인데 눈이 선 것으로 읽었으면 사람이 "sitting": true를 적어 준다. 거울 셀카처럼 다른 방식으로 찍은 사진은 "skip": true로 뺀다.
 * 이 파일과 사진은 local-notes/ 같은 곳에만 두고 저장소에 올리지 않는다. 저장소에는 여러 장을 합친 표만 올린다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMPOSITION_ASPECT, COMPOSITION_CONFIDENCE, readFraming, type CompositionTable, type Framing, type FramingId, FRAMING_IDS, type Range } from '../src/domain/compositions.ts';
import type { Observation } from '../src/domain/observation.ts';
import type { NormalizedPoint } from '../src/domain/pose-comparison.ts';

type Compact = { sitting?: boolean; skip?: boolean; a: number; p: [number, number, number, number] | null; j: Record<string, [number, number, number]> };

export function expand(photo: Compact): Observation {
  return {
    frameAspect: photo.a,
    person: photo.p && { x: photo.p[0], y: photo.p[1], width: photo.p[2], height: photo.p[3] },
    landmarks: Object.fromEntries(Object.entries(photo.j).map(([joint, [x, y, confidence]]) => [joint, { x, y, confidence }])),
  };
}

export function quantile(values: readonly number[], at: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * at, low = Math.floor(position), high = Math.ceil(position);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (position - low);
}
const median = (values: readonly number[]) => quantile(values, 0.5);
const round = (value: number) => Math.round(value * 1000) / 1000;
const range = (values: readonly number[]): Range => [round(quantile(values, 0.25)), round(median(values)), round(quantile(values, 0.75))];

/** 사진이 이보다 적은 구도는 표에 넣지 않는다. 한두 사람의 사진을 그대로 옮긴 것이 되기 때문이다. */
export const MIN_PHOTOS = 4;
/** 가운데에서 이만큼 넘게 비켜 있으면 일부러 옆에 둔 사진으로 본다. */
const OFF_CENTER = 0.1;

/** sitting은 사람이 보고 앉았다고 적어 준 사진들. */
export function learnCompositions(photos: readonly Observation[], sitting: ReadonlySet<Observation> = new Set()): CompositionTable {
  // 세로 사진만 본다. 거울 셀카처럼 다른 방식으로 찍은 사진이 조금 섞여도 가운데 값은 거의 움직이지 않는다.
  const read = photos.filter((photo) => photo.frameAspect >= 0.7 && photo.frameAspect <= 0.85)
    .flatMap((photo) => {
      const now = readFraming(photo);
      return now && now.noseY != null ? [{ photo, now: sitting.has(photo) ? { ...now, framing: 'sitting' as const } : now, noseY: now.noseY }] : [];
    });
  const framings: CompositionTable['framings'] = {};
  for (const id of FRAMING_IDS) {
    const group = read.filter((item) => item.now.framing === id);
    if (group.length >= MIN_PHOTOS) framings[id] = learnFraming(id, group);
  }
  const away = read.map((item) => item.now.centerX - 0.5);
  const side = away.filter((value) => Math.abs(value) >= OFF_CENTER).map(Math.abs), center = away.filter((value) => Math.abs(value) < OFF_CENTER);
  return {
    photos: read.length,
    framings,
    sideShift: side.length >= MIN_PHOTOS ? range(side) : null,
    centerX: center.length ? round(0.5 + median(center)) : 0.5,
  };
}

function learnFraming(id: FramingId, group: { photo: Observation; now: { torso: number }; noseY: number }[]): Framing {
  const joints: Framing['joints'] = {};
  // 앉은 자세는 다리가 사진마다 달라서 평균 다리를 만들지 않는다.
  for (const part of (id === 'sitting' ? ['shoulder', 'hip'] : ['shoulder', 'hip', 'knee', 'ankle']) as ('shoulder' | 'hip' | 'knee' | 'ankle')[]) {
    const name = `${part[0]!.toUpperCase()}${part.slice(1)}`;
    const seen = group.flatMap((item) => {
      const left = item.photo.landmarks[`left${name}` as 'leftHip'], right = item.photo.landmarks[`right${name}` as 'rightHip'];
      const sure = (point?: NormalizedPoint) => point != null && point.confidence >= COMPOSITION_CONFIDENCE;
      if (!sure(left) || !sure(right)) return [];
      const unit = item.now.torso;
      return [{ x: Math.abs(left!.x - right!.x) / 2 * item.photo.frameAspect / unit, y: ((left!.y + right!.y) / 2 - item.noseY) / unit }];
    });
    if (seen.length >= group.length / 2) joints[part] = [round(median(seen.map((at) => at.x))), round(median(seen.map((at) => at.y)))];
  }
  const boxes = group.map((item) => ({ ...item.photo.person!, item }));
  const cut = boxes.filter((box) => box.y + box.height >= 0.985).length > group.length / 2;
  return {
    count: group.length, torso: range(group.map((item) => item.now.torso)), noseY: range(group.map((item) => item.noseY)),
    above: round(median(boxes.map((box) => (box.item.noseY - box.y) / box.item.now.torso))),
    below: id !== 'full' && cut ? null : round(median(boxes.map((box) => (box.y + box.height - box.item.noseY) / box.item.now.torso))),
    halfWidth: round(median(boxes.map((box) => box.width / 2 * box.item.photo.frameAspect / box.item.now.torso))),
    joints,
  };
}

export function tableSource(table: CompositionTable): string {
  return `import type { CompositionTable } from './compositions.ts';

/**
 * 추천 구도 표. 손으로 고치지 않는다. scripts/learn-compositions.ts가 예랑님이 고른 인플루언서 사진 ${table.photos}장을 잰 값에서 만들었다.
 * 여러 장의 가운데 값만 있고, 사진이나 계정 이름은 없다.
 */
export const COMPOSITION_TABLE: CompositionTable = ${JSON.stringify(table, null, 2)};
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('읽은 값 파일을 적어 주세요.'); process.exit(1); }
  const photos = Object.values(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Compact>).filter((photo) => !photo.skip).map((photo) => ({ photo, read: expand(photo) }));
  const table = learnCompositions(photos.map((item) => item.read), new Set(photos.filter((item) => item.photo.sitting).map((item) => item.read)));
  console.log(JSON.stringify(table, null, 2), `\n비교 틀 비율 ${COMPOSITION_ASPECT}`);
  if (process.argv.includes('--write')) writeFileSync(new URL('../src/domain/composition-table.ts', import.meta.url), tableSource(table));
}
