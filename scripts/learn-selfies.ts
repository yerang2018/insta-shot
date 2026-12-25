/**
 * 예랑님이 준 잘 찍은 셀카를 잰 값에서 셀카 표를 만든다(DESIGN.md 12-3번).
 * AI를 훈련하는 것이 아니다. 사진마다 얼굴 크기, 자리, 기울기, 돌린 정도를 재고, 찍은 방법이 같은 사진끼리 묶어 가운데 값과 범위를 적는다.
 * 쓰는 법: node --experimental-strip-types scripts/learn-selfies.ts local-notes/selfie-readings.json --write
 * 읽은 값 파일은 커밋하지 않는다. 표에는 숫자만 들어가고 사진이나 계정 이름은 없다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMPOSITION_ASPECT, type Range } from '../src/domain/compositions.ts';
import type { SelfieKind, SelfieSpot, SelfieTable } from '../src/domain/selfie.ts';
import { lookIndex, usablePitch, type LookScale } from '../src/domain/selfie-look.ts';
import { quantile } from './learn-compositions.ts';

/**
 * 읽은 값 한 장. face는 사진 부분만 잘라 낸 것 기준의 얼굴 틀 [x, y, 너비, 높이](0~1), a는 가로 ÷ 세로.
 * kind는 폰을 어디에 들고 찍었는지로, 레퍼런스에 붙은 설명과 사진을 보고 사람이 적는다(사진에서는 폰 높이를 잴 수 없다).
 * light는 [얼굴 밝기, 화면 전체 밝기], lower는 보이는 턱 쪽 길이 비율(입~턱 ÷ 눈~입). skip이 있으면 쓰지 않는다(거울 셀카, 가로 사진, 셀카가 아닌 사진).
 * jaw, noseL, eyeMouth는 폰 높이에 따라 바뀌는 나머지 비율이고, pitch는 얼굴의 위아래 각도다(selfie-look.ts).
 */
export type SelfiePhoto = {
  kind: SelfieKind; a: number; face: [number, number, number, number]; roll: number; yaw: number;
  light?: [number, number] | null; lower?: number | null; quality?: number; skip?: string;
  jaw?: number | null; noseL?: number | null; eyeMouth?: number | null;
  pitch?: number | null;
  /** 예랑님이 "기준이 될 셀카"로 고른 사진(2026-12-26). 자리에 이런 사진이 3장 이상이면 그 자리의 기준은 모두 이 사진들에서만 낸다. */
  standard?: boolean;
  /**
   * 얼굴 크기와 자리를 믿을 수 없는 까닭(얼굴이 화면을 꽉 채움, 사진 가장자리에서 잘림, 가로 사진).
   * 이런 사진은 크기·자리 기준에서만 빼고, 각도와 찍힌 비율의 기준에는 넣는다.
   */
  noPlace?: string;
};

type Measured = {
  kind: SelfieKind; faceHeight: number; faceX: number; faceY: number; roll: number; yaw: number; light: number | null; lower: number | null;
  /** 세로 인상에 쓸 비율과 각도. 얼굴 점을 믿기 어려운 사진(품질이 낮거나 많이 돌리거나 기울인 얼굴)은 null. */
  shape: { lower: number; jaw: number | null; noseL: number | null; eyeMouth: number | null; pitch: number | null } | null;
  /** 얼굴의 위아래 각도(도). 못 쟀으면 null. */
  pitch: number | null;
  standard: boolean;
  /** 얼굴 크기와 자리를 기준에 쓸 수 있는지. */
  place: boolean;
};

/** 보여 줄 순서. */
export const KIND_ORDER: SelfieKind[] = ['eye', 'high', 'low', 'tilted', 'turn'];
/**
 * 같은 높이에서 찍었어도 팔을 뻗어 멀리 찍은 셀카와 가까이 찍은 셀카는 다른 자리로 본다.
 * 얼굴 틀 높이가 화면 높이의 4분의 1보다 작으면 멀리 찍은 것이다. 사진이 늘어도 경계가 움직이지 않게 값을 고정했다.
 */
export const FAR_BELOW = 0.25;
/** 범위가 너무 좁아지지 않게 두는 최소 폭. 얼굴 크기는 ±10%, 자리는 화면의 ±5%. */
const MIN_SIZE = 1.1, MIN_PLACE = 0.05;
/** 얼굴 각도의 최소 폭(도). 사진이 적은 자리는 각도를 믿을 근거가 약해서 더 넓게 둔다: 3장 이상, 2장, 1장 순. */
const MIN_ROLL = [10, 18, 25], MIN_YAW = [12, 21, 30];
/** 보이는 턱 쪽 길이 비율의 최소 폭. 같은 순서. */
const MIN_LOWER = [0.08, 0.12, 0.16];
/** Apple Vision 얼굴 품질이 이보다 낮은 사진(작거나 소품에 가린 얼굴)은 윤곽 점을 믿지 않아 턱 쪽 비율을 쓰지 않는다. */
const MIN_SHAPE_QUALITY = 0.3;
/** 고개를 이보다 많이 돌리거나 기울인 얼굴은 얼굴 점이 어긋나서 세로 인상에 쓰지 않는다(도). 앱에서 읽을 때와 같은 선이다. */
const MAX_LOOK_ANGLE = 45;
/** 세로 인상 범위의 최소 폭(기준 사진들의 퍼진 정도가 단위). 같은 사진을 뒤집어 읽어도 이 절반쯤은 흔들린다. 3장 이상, 2장, 1장 순. */
const MIN_LOOK = [0.5, 0.7, 0.9];
/** 얼굴 위아래 각도 범위의 최소 폭(도). 같은 순서. 같은 사진을 좌우로 뒤집어 읽으면 4도쯤 흔들려서 5도보다 좁히지 않는다. */
const MIN_PITCH = [5, 7, 9];

const round = (value: number) => Math.round(value * 1000) / 1000;

/** 한 장을 3:4 화면 기준으로 옮기고, 얼굴을 돌리거나 기울인 쪽이 +가 되게 좌우를 맞춘다. skip은 null. 가로 사진은 noPlace가 붙었을 때만 각도와 비율을 쓴다. */
export function measureSelfie(photo: SelfiePhoto): Measured | null {
  if (photo.skip || !(photo.a > 0) || (photo.a >= 1 && !photo.noPlace)) return null;
  const [x, y, width, height] = photo.face;
  if (!(width > 0) || !(height > 0)) return null;
  // 4:5로 올린 사진은 3:4에서 위아래가 잘린 것으로 본다. 가로 폭은 그대로다.
  const scale = COMPOSITION_ASPECT / photo.a;
  const flip = (Math.abs(photo.roll) / 25 >= Math.abs(photo.yaw) / 30 ? photo.roll : photo.yaw) < 0;
  const centerX = x + width / 2;
  return {
    kind: photo.kind, faceHeight: height * scale, faceX: flip ? 1 - centerX : centerX, faceY: 0.5 + (y + height / 2 - 0.5) * scale,
    roll: flip ? -photo.roll : photo.roll, yaw: flip ? -photo.yaw : photo.yaw,
    light: photo.light && photo.light[0] >= 0 ? photo.light[0] : null,
    lower: photo.lower != null && photo.lower > 0 && (photo.quality ?? 1) >= MIN_SHAPE_QUALITY ? photo.lower : null,
    shape: photo.lower != null && photo.lower > 0 && (photo.quality ?? 1) >= MIN_SHAPE_QUALITY && Math.abs(photo.yaw) < MAX_LOOK_ANGLE && Math.abs(photo.roll) < MAX_LOOK_ANGLE
      ? { lower: photo.lower, jaw: photo.jaw ?? null, noseL: photo.noseL ?? null, eyeMouth: photo.eyeMouth ?? null, pitch: usablePitch(photo.pitch) ? photo.pitch : null } : null,
    pitch: usablePitch(photo.pitch) ? photo.pitch : null,
    standard: photo.standard === true,
    place: !photo.noPlace,
  };
}

/** 기준 사진들에서 세로 인상의 네 비율마다 [평균, 퍼진 정도]를 낸다. 잰 사진이 3장이 안 되면 null. */
export function learnLookScale(photos: readonly Measured[]): LookScale | null {
  const of = (pick: (shape: NonNullable<Measured['shape']>) => number | null): [number, number] => {
    const values = photos.flatMap((photo) => { const value = photo.shape ? pick(photo.shape) : null; return value != null && value > 0 ? [value] : []; });
    if (values.length < 3) return [0, 0];
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return [round(mean), round(Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length))];
  };
  const lower = of((shape) => Math.log(shape.lower));
  // 로그 값은 음수라 위의 "> 0" 거름에 걸린다. 따로 낸다.
  const logs = photos.flatMap((photo) => photo.shape ? [Math.log(photo.shape.lower)] : []);
  if (logs.length < 3) return null;
  const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  lower[0] = round(mean); lower[1] = round(Math.sqrt(logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / logs.length));
  // 각도는 음수도 있어서 따로 낸다.
  const pitches = photos.flatMap((photo) => photo.shape?.pitch != null ? [photo.shape.pitch] : []);
  const pitchMean = pitches.reduce((sum, value) => sum + value, 0) / Math.max(1, pitches.length);
  const pitch: [number, number] = pitches.length < 3 ? [0, 0] : [round(pitchMean), round(Math.sqrt(pitches.reduce((sum, value) => sum + (value - pitchMean) ** 2, 0) / pitches.length))];
  return { lower, jaw: of((shape) => shape.jaw), noseL: of((shape) => shape.noseL), eyeMouth: of((shape) => shape.eyeMouth), pitch };
}

/**
 * 멀리 찍은 사진과 가까이 찍은 사진으로 나눈다. 사진이 없는 쪽은 뺀다.
 * 얼굴 크기를 믿을 수 없는 사진(화면을 꽉 채우거나 잘린 얼굴, 가로 사진)은 가까이 찍은 쪽에 넣는다. 크기를 잰 사진이 하나도 없는 묶음은 자리가 되지 못한다.
 */
export function splitBySize(photos: readonly Measured[]): Measured[][] {
  const far = photos.filter((photo) => photo.place && photo.faceHeight < FAR_BELOW), near = photos.filter((photo) => photo.place && photo.faceHeight >= FAR_BELOW);
  const loose = photos.filter((photo) => !photo.place);
  if (near.length) near.push(...loose); else if (far.length) far.push(...loose);
  return [far, near].filter((group) => group.length > 0);
}

/**
 * 범위의 양 끝을 사진들의 어디에서 잡는지. 기준 셀카만으로 낸 범위는 그 사진들의 가운데 80%를 덮는다:
 * 예랑님이 고른 사진처럼 들었는데 "아직 아니에요"가 나오면 안 되기 때문이다. 그 밖의 사진이 섞인 범위는 가운데 절반만 덮는다.
 */
export const STANDARD_SPREAD: [number, number] = [0.1, 0.9], OTHER_SPREAD: [number, number] = [0.25, 0.75];
/**
 * 기준 셀카가 모자란 자리의 얼굴 각도와 비율은 그 자리 사진 전부(가장 작은 값부터 가장 큰 값까지)를 덮는다.
 * 얼굴 각도는 맞을 때까지 말하는데, 근거가 다른 셀카 몇 장뿐인 자리에서 좁은 범위로 계속 말하면 안 되기 때문이다.
 */
export const OTHER_ANGLE_SPREAD: [number, number] = [0, 1];

function range(values: readonly number[], widen: (middle: number) => [number, number], [small, large]: [number, number] = OTHER_SPREAD): Range {
  const middle = quantile(values, 0.5), [low, high] = widen(middle);
  return [round(Math.min(quantile(values, small), low)), round(middle), round(Math.max(quantile(values, large), high))];
}
const around = (half: number) => (middle: number): [number, number] => [middle - half, middle + half];

/** 한 자리에 기준 사진이 이만큼은 있어야 그 사진들만으로 기준을 낸다. */
export const STANDARD_MIN = 3;

export function learnSpot(id: string, kind: SelfieKind, photos: readonly Measured[], scale: LookScale | null = null): SelfieSpot {
  // 예랑님이 기준으로 고른 사진이 가장 먼저다(2026-12-26 "그 사진들의 비율, 각도를 최대한 정확하게"). 값마다 그런 사진이 3장 이상 있으면 그 사진들에서만 내고,
  // 모자라면 자리의 사진 전부에서 내되, 그 한두 장의 기준 사진은 범위 안에 들게 범위를 넓힌다(cover): 기준 사진과 똑같이 들었는데 범위 밖이면 안 된다.
  const chosen = photos.filter((photo) => photo.standard);
  type Picked = { values: number[]; spread: [number, number]; cover: number[] };
  const pick = (of: (photo: Measured) => number | null, other: [number, number] = OTHER_ANGLE_SPREAD): Picked => {
    const all = (list: readonly Measured[]) => list.flatMap((photo) => of(photo) ?? []);
    const mine = all(chosen);
    return mine.length >= STANDARD_MIN ? { values: mine, spread: STANDARD_SPREAD, cover: [] } : { values: all(photos), spread: other, cover: mine };
  };
  const few = ({ values }: Picked) => Math.max(0, 3 - values.length);
  const span = (picked: Picked, widen: (middle: number) => [number, number]): Range => {
    const [small, middle, large] = range(picked.values, widen, picked.spread);
    return [round(Math.min(small, ...picked.cover)), middle, round(Math.max(large, ...picked.cover))];
  };
  const placed = (key: 'faceHeight' | 'faceX' | 'faceY') => pick((photo) => photo.place ? photo[key] : null, OTHER_SPREAD);
  const rolls = pick((photo) => photo.roll), yaws = pick((photo) => photo.yaw);
  const lowers = pick((photo) => photo.lower), pitches = pick((photo) => photo.pitch);
  const looks: Picked = scale ? pick((photo) => lookIndex(photo.shape, scale)) : { values: [], spread: OTHER_SPREAD, cover: [] };
  return {
    id, kind, count: photos.length, standard: chosen.length,
    faceHeight: span(placed('faceHeight'), (middle) => [middle / MIN_SIZE, middle * MIN_SIZE]),
    faceX: span(placed('faceX'), around(MIN_PLACE)), faceY: span(placed('faceY'), around(MIN_PLACE)),
    roll: span(rolls, around(MIN_ROLL[few(rolls)]!)), yaw: span(yaws, around(MIN_YAW[few(yaws)]!)),
    lower: lowers.values.length ? span(lowers, around(MIN_LOWER[few(lowers)]!)) : null,
    look: looks.values.length ? span(looks, around(MIN_LOOK[few(looks)]!)) : null,
    pitch: pitches.values.length ? span(pitches, around(MIN_PITCH[few(pitches)]!)) : null,
  };
}

export function learnSelfies(photos: readonly SelfiePhoto[]): SelfieTable {
  const measured = photos.flatMap((photo) => measureSelfie(photo) ?? []);
  const look = learnLookScale(measured);
  const standards = (group: readonly Measured[]) => group.filter((photo) => photo.standard).length;
  const spots = KIND_ORDER.flatMap((kind) => {
    const groups = splitBySize(measured.filter((photo) => photo.kind === kind)).sort((a, b) => b.length - a.length);
    // 같은 종류에 기준 셀카로 선 자리가 있으면, 기준 셀카가 한 장도 없는 자리는 뺀다: 그렇게 든 사람도 기준 셀카의 자리로 이끈다.
    const backed = groups.some((group) => standards(group) >= STANDARD_MIN);
    return groups.filter((group) => !backed || standards(group) > 0).map((group, index) => learnSpot(`${kind}-${index + 1}`, kind, group, look));
  });
  const lights = measured.flatMap((photo) => photo.light ?? []);
  return {
    // 자리에 쓴 사진만 센다. 세로 인상의 눈금과 얼굴 밝기 범위는 뺀 자리의 사진까지 넣어 낸다(사진이 찍히는 모습의 폭을 재는 것이라서).
    photos: spots.reduce((sum, spot) => sum + spot.count, 0),
    standard: measured.filter((photo) => photo.standard).length,
    faceLight: lights.length ? [round(Math.min(...lights)), round(quantile(lights, 0.5)), round(Math.max(...lights))] : null,
    look,
    spots,
  };
}

export function selfiesSource(table: SelfieTable): string {
  return `import type { SelfieTable } from './selfie.ts';

/**
 * 셀카 표. 손으로 고치지 않는다. scripts/learn-selfies.ts가 예랑님이 준 잘 찍은 셀카 ${table.photos}장을 잰 값에서 만들었다.
 * 그 가운데 ${table.standard ?? 0}장은 예랑님이 "기준이 될 셀카"로 고른 것이다. 자리에 그런 사진이 3장 이상이면 그 자리의 기준은 모두 그 사진들에서만 낸다(모자라면 자리의 사진 전부).
 * 자리마다 묶인 사진들의 얼굴 크기, 자리, 기울기, 돌린 정도, 턱 쪽 길이 비율, 세로 인상, 얼굴 위아래 각도의 [작은 쪽, 가운데, 큰 쪽]만 있다. 사진이나 계정 이름은 없다.
 * look은 세로 인상을 맞추는 눈금(값마다 [평균, 퍼진 정도])이다.
 */
export const SELFIES: SelfieTable = {
  photos: ${table.photos},
  standard: ${table.standard ?? 0},
  faceLight: ${JSON.stringify(table.faceLight)},
  look: ${JSON.stringify(table.look)},
  spots: [
${table.spots.map((spot) => `    ${JSON.stringify(spot)},`).join('\n')}
  ],
};
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('읽은 값 파일을 적어 주세요.'); process.exit(1); }
  const table = learnSelfies(Object.values(JSON.parse(readFileSync(file, 'utf8')) as Record<string, SelfiePhoto>));
  console.log(`${table.photos}장`, `얼굴 밝기 ${JSON.stringify(table.faceLight)}`, `세로 인상 눈금 ${JSON.stringify(table.look)}`);
  for (const spot of table.spots) console.log(spot.id, `${spot.count}장`, `크기 ${spot.faceHeight}`, `가로 ${spot.faceX}`, `세로 ${spot.faceY}`, `기울기 ${spot.roll}`, `돌림 ${spot.yaw}`, `턱 ${spot.lower}`, `세로 인상 ${spot.look}`, `위아래 각도 ${spot.pitch}`, `기준 ${spot.standard ?? 0}장`);
  if (process.argv.includes('--write')) writeFileSync(new URL('../src/domain/selfie-table.ts', import.meta.url), selfiesSource(table));
}
