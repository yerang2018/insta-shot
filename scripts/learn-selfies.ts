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
import { quantile } from './learn-compositions.ts';

/**
 * 읽은 값 한 장. face는 사진 부분만 잘라 낸 것 기준의 얼굴 틀 [x, y, 너비, 높이](0~1), a는 가로 ÷ 세로.
 * kind는 폰을 어디에 들고 찍었는지로, 레퍼런스에 붙은 설명과 사진을 보고 사람이 적는다(사진에서는 폰 높이를 잴 수 없다).
 * light는 [얼굴 밝기, 화면 전체 밝기], lower는 보이는 턱 쪽 길이 비율(입~턱 ÷ 눈~입). skip이 있으면 쓰지 않는다(거울 셀카, 가로 사진, 셀카가 아닌 사진).
 */
export type SelfiePhoto = {
  kind: SelfieKind; a: number; face: [number, number, number, number]; roll: number; yaw: number;
  light?: [number, number] | null; lower?: number | null; quality?: number; skip?: string;
};

type Measured = { kind: SelfieKind; faceHeight: number; faceX: number; faceY: number; roll: number; yaw: number; light: number | null; lower: number | null };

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

const round = (value: number) => Math.round(value * 1000) / 1000;

/** 한 장을 3:4 화면 기준으로 옮기고, 얼굴을 돌리거나 기울인 쪽이 +가 되게 좌우를 맞춘다. 가로 사진과 skip은 null. */
export function measureSelfie(photo: SelfiePhoto): Measured | null {
  if (photo.skip || !(photo.a > 0) || photo.a >= 1) return null;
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
  };
}

/** 멀리 찍은 사진과 가까이 찍은 사진으로 나눈다. 사진이 없는 쪽은 뺀다. */
export function splitBySize(photos: readonly Measured[]): Measured[][] {
  return [photos.filter((photo) => photo.faceHeight < FAR_BELOW), photos.filter((photo) => photo.faceHeight >= FAR_BELOW)].filter((group) => group.length > 0);
}

function range(values: readonly number[], widen: (middle: number) => [number, number]): Range {
  const middle = quantile(values, 0.5), [low, high] = widen(middle);
  return [round(Math.min(quantile(values, 0.25), low)), round(middle), round(Math.max(quantile(values, 0.75), high))];
}
const around = (half: number) => (middle: number): [number, number] => [middle - half, middle + half];

export function learnSpot(id: string, kind: SelfieKind, photos: readonly Measured[]): SelfieSpot {
  const few = Math.max(0, 3 - photos.length);
  const of = (key: 'faceHeight' | 'faceX' | 'faceY' | 'roll' | 'yaw') => photos.map((photo) => photo[key]);
  const lowers = photos.flatMap((photo) => photo.lower ?? []);
  return {
    id, kind, count: photos.length,
    faceHeight: range(of('faceHeight'), (middle) => [middle / MIN_SIZE, middle * MIN_SIZE]),
    faceX: range(of('faceX'), around(MIN_PLACE)), faceY: range(of('faceY'), around(MIN_PLACE)),
    roll: range(of('roll'), around(MIN_ROLL[few]!)), yaw: range(of('yaw'), around(MIN_YAW[few]!)),
    lower: lowers.length ? range(lowers, around(MIN_LOWER[Math.max(0, 3 - lowers.length)]!)) : null,
  };
}

export function learnSelfies(photos: readonly SelfiePhoto[]): SelfieTable {
  const measured = photos.flatMap((photo) => measureSelfie(photo) ?? []);
  const spots = KIND_ORDER.flatMap((kind) => {
    const groups = splitBySize(measured.filter((photo) => photo.kind === kind)).sort((a, b) => b.length - a.length);
    return groups.map((group, index) => learnSpot(`${kind}-${index + 1}`, kind, group));
  });
  const lights = measured.flatMap((photo) => photo.light ?? []);
  return {
    photos: measured.length,
    faceLight: lights.length ? [round(Math.min(...lights)), round(quantile(lights, 0.5)), round(Math.max(...lights))] : null,
    spots,
  };
}

export function selfiesSource(table: SelfieTable): string {
  return `import type { SelfieTable } from './selfie.ts';

/**
 * 셀카 표. 손으로 고치지 않는다. scripts/learn-selfies.ts가 예랑님이 고른 잘 찍은 셀카 ${table.photos}장을 잰 값에서 만들었다.
 * 자리마다 묶인 사진들의 얼굴 크기, 자리, 기울기, 돌린 정도, 턱 쪽 길이 비율의 [작은 쪽, 가운데, 큰 쪽]만 있다. 사진이나 계정 이름은 없다.
 */
export const SELFIES: SelfieTable = {
  photos: ${table.photos},
  faceLight: ${JSON.stringify(table.faceLight)},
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
  console.log(`${table.photos}장`, `얼굴 밝기 ${JSON.stringify(table.faceLight)}`);
  for (const spot of table.spots) console.log(spot.id, `${spot.count}장`, `크기 ${spot.faceHeight}`, `가로 ${spot.faceX}`, `세로 ${spot.faceY}`, `기울기 ${spot.roll}`, `돌림 ${spot.yaw}`, `턱 ${spot.lower}`);
  if (process.argv.includes('--write')) writeFileSync(new URL('../src/domain/selfie-table.ts', import.meta.url), selfiesSource(table));
}
