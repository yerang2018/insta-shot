/**
 * 테마별 사진을 읽은 값에서 테마 표(src/domain/theme-table.ts)를 만든다.
 *
 *   node --experimental-strip-types scripts/learn-themes.ts 읽은값.json [--write]
 *
 * 읽은값.json: { "사진 이름": { "theme": "street", "a": 가로÷세로, "p": [x, y, 너비, 높이], "j": { "nose": [x, y, 자신감], ... },
 *               "sitting": true(사람이 보고 앉았다고 적은 사진), "skip": true(뺄 사진), "light": 사람 밝기 - 배경 밝기 }, ... }
 * light는 scripts/measure-scene이 잰 personLuma - backLuma다.
 * 이 파일과 사진은 local-notes/에만 두고 저장소에 올리지 않는다. 저장소에는 여러 장을 합친 표만 올린다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMPOSITION_CONFIDENCE, MAX_PITCH_DOWN, readFraming, type FramingId, type FramingReading, type Range, type Side } from '../src/domain/compositions.ts';
import type { Observation } from '../src/domain/observation.ts';
import type { PoseJoint } from '../src/domain/pose-comparison.ts';
import type { Theme, ThemeCard } from '../src/domain/themes.ts';
import { expand, quantile } from './learn-compositions.ts';

type Compact = Parameters<typeof expand>[0] & { theme: string; light?: number };

/** 테마를 표에 넣는 최소 사진 수. 이보다 적으면 한두 사람의 사진을 그대로 옮긴 것이 된다. */
export const MIN_THEME_PHOTOS = 5;
/** 테마마다 보여 줄 대표 구도 수. */
export const MAX_CARDS = 5, MIN_CARDS = 3;
/** 묶음이 1~2장이어도 범위가 너무 좁지 않게: 몸통은 가운데 값의 ±12%, 코 높이는 ±0.04. */
const MIN_TORSO_SPREAD = 0.12, MIN_NOSE_SPREAD = 0.04;
/** 몸통 가운데가 이보다 왼쪽이면 왼쪽, 오른쪽이면 오른쪽에 세운 사진. */
const SIDE_EDGE = 0.1;

const round = (value: number) => Math.round(value * 1000) / 1000;
/** 제안 포즈는 사진 한 장의 관절이라 소수 둘째 자리까지만 적는다(DESIGN.md 12-2). */
const round2 = (value: number) => Math.round(value * 100) / 100;
const median = (values: readonly number[]) => quantile(values, 0.5);
function spread(values: readonly number[], minimum: (middle: number) => number): Range {
  const middle = median(values), low = quantile(values, 0.25), high = quantile(values, 0.75), half = minimum(middle);
  return [round(Math.min(low, middle - half)), round(middle), round(Math.max(high, middle + half))];
}

/** 사진 한 장의 카드 재료. */
export type PhotoCard = { photo: Observation; now: FramingReading & { framing: FramingId; noseY: number }; side: Side; light: number | null };

export function readCard(photo: Observation, sitting: boolean, light: number | null): PhotoCard | null {
  const read = readFraming(photo);
  if (!read || read.noseY == null || !photo.person) return null;
  const framing: FramingId | null = sitting ? 'sitting' : read.framing;
  if (!framing) return null;
  const away = read.centerX - 0.5;
  return { photo, now: { ...read, framing, noseY: read.noseY }, side: Math.abs(away) < SIDE_EDGE ? 'center' : away < 0 ? 'left' : 'right', light };
}

/** 구도와 자리가 같은 사진끼리 묶는다. 묶음이 모자라면 큰 묶음을 크기로 둘로 나누고, 넘치면 사진 많은 묶음만 남긴다. */
export function groupCards(cards: readonly PhotoCard[]): PhotoCard[][] {
  const groups = new Map<string, PhotoCard[]>();
  for (const card of cards) {
    const key = `${card.now.framing}/${card.side}`;
    groups.set(key, [...(groups.get(key) ?? []), card]);
  }
  let list = [...groups.values()].sort((a, b) => b.length - a.length);
  while (list.length < MIN_CARDS && list[0] && list[0].length >= 3) {
    const [biggest, ...rest] = list;
    const sorted = [...biggest].sort((a, b) => a.now.torso - b.now.torso), half = Math.ceil(sorted.length / 2);
    list = [sorted.slice(0, half), sorted.slice(half), ...rest].sort((a, b) => b.length - a.length);
  }
  return list.slice(0, MAX_CARDS);
}

const JOINTS: PoseJoint[] = ['nose', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'];

export function learnCard(id: string, group: readonly PhotoCard[]): ThemeCard {
  const framing = group[0]!.now.framing;
  const torsoMiddle = median(group.map((card) => card.now.torso));
  // 제안 포즈는 묶음에서 크기가 가운데에 가장 가까운 사진 한 장의 관절이다. 평균 포즈는 사람 같지 않게 된다.
  const center = [...group].sort((a, b) => Math.abs(a.now.torso - torsoMiddle) - Math.abs(b.now.torso - torsoMiddle))[0]!;
  const figure: ThemeCard['figure'] = {};
  for (const joint of JOINTS) {
    const point = center.photo.landmarks[joint];
    if (!point || point.confidence < COMPOSITION_CONFIDENCE) continue;
    figure[joint] = [round2((point.x - center.now.centerX) * center.photo.frameAspect / center.now.torso), round2((point.y - center.now.noseY) / center.now.torso)];
  }
  const boxes = group.map((card) => ({ box: card.photo.person!, card }));
  const cut = boxes.filter(({ box }) => box.y + box.height >= 0.985).length > group.length / 2;
  const lights = group.flatMap((card) => card.light == null ? [] : [card.light]);
  return {
    id, framing, side: group[0]!.side, count: group.length,
    torso: spread(group.map((card) => card.now.torso), (middle) => middle * MIN_TORSO_SPREAD),
    noseY: spread(group.map((card) => card.now.noseY), () => MIN_NOSE_SPREAD),
    centerX: round(median(group.map((card) => card.now.centerX))),
    above: round(median(boxes.map(({ box, card }) => (card.now.noseY - box.y) / card.now.torso))),
    below: framing !== 'full' && cut ? null : round(median(boxes.map(({ box, card }) => (box.y + box.height - card.now.noseY) / card.now.torso))),
    halfWidth: round(median(boxes.map(({ box, card }) => box.width / 2 * card.photo.frameAspect / card.now.torso))),
    maxPitchDown: MAX_PITCH_DOWN[framing], figure,
    light: lights.length ? round(median(lights)) : null,
  };
}

/** 테마 하나. 사진이 모자라거나 카드를 못 만들면 null. */
export function learnTheme(id: string, photos: readonly { read: Observation; sitting: boolean; light: number | null }[]): Theme | null {
  // 세로 사진만 쓴다(추천 구도 표와 같다).
  const cards = photos.filter(({ read }) => read.frameAspect >= 0.7 && read.frameAspect <= 0.85)
    .flatMap(({ read, sitting, light }) => readCard(read, sitting, light) ?? []);
  if (cards.length < MIN_THEME_PHOTOS) return null;
  const groups = groupCards(cards);
  return { id, photos: cards.length, cards: groups.map((group, index) => learnCard(`${id}-${index + 1}`, group)) };
}

export function themesSource(themes: readonly Theme[]): string {
  const total = themes.reduce((sum, theme) => sum + theme.photos, 0);
  return `import type { Theme } from './themes.ts';

/**
 * 테마 표. 손으로 고치지 않는다. scripts/learn-themes.ts가 예랑님이 테마별로 고른 사진 ${total}장을 잰 값에서 만들었다.
 * 대표 구도마다 여러 장의 가운데 값과, 제안 포즈로 쓸 한 장의 관절 자리(코 기준 비율)만 있다. 사진이나 계정 이름은 없다.
 */
export const THEMES: Theme[] = ${JSON.stringify(themes, null, 2)};
`;
}

/** 보여 줄 순서. 길거리가 맨 앞이다. */
export const THEME_ORDER = ['street', 'stairs', 'cafe'];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('읽은 값 파일을 적어 주세요.'); process.exit(1); }
  const all = Object.values(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Compact>).filter((photo) => !photo.skip);
  const ids = [...new Set(all.map((photo) => photo.theme))].sort((a, b) => (THEME_ORDER.indexOf(a) + 1 || 99) - (THEME_ORDER.indexOf(b) + 1 || 99));
  const themes = ids.flatMap((id) => learnTheme(id, all.filter((photo) => photo.theme === id).map((photo) => ({ read: expand(photo), sitting: photo.sitting === true, light: photo.light ?? null }))) ?? []);
  for (const theme of themes) console.log(theme.id, `${theme.photos}장`, theme.cards.map((card) => `${card.id} ${card.framing}/${card.side} ${card.count}장 몸통 ${card.torso[1]}`).join(' · '));
  if (process.argv.includes('--write')) writeFileSync(new URL('../src/domain/theme-table.ts', import.meta.url), themesSource(themes));
}
