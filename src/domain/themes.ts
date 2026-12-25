import type { Observation } from './observation.ts';
import type { PoseJoint } from './pose-comparison.ts';
import { RECIPE_VERSION, type Recipe } from './recipe.ts';
import { COMPOSITION_ASPECT, COMPOSITION_CONFIG, nearest, readFraming, type CompositionPick, type FramingId, type FramingReading, type Range, type Side } from './compositions.ts';
import type { GuidanceConfig } from './guidance.ts';
import { COMPOSITION_TABLE } from './composition-table.ts';

/**
 * 테마별 추천 구도(길거리, 계단, 카페 …).
 * 기준은 예랑님이 테마마다 고른 사진에서만 나온다. scripts/learn-themes.ts가 사진마다 카드를 한 장씩 만들고,
 * 구도(전신·잘린 모습·앉은 모습)와 사람 자리(왼쪽·가운데·오른쪽)가 같은 카드끼리 묶어 대표 구도 3~5장을 만든다(theme-table.ts).
 * 촬영 중에는 지금 장면에서 가장 덜 움직여도 되는 카드를 먼저 권하고, 사용자가 넘겨서 바꿀 수 있다.
 * 포즈는 보여 주기만 하고 초록불은 구도로만 판단한다.
 */

export type ThemeCard = {
  /** 테마 안에서 고유. 예: 'street-1' */
  id: string;
  framing: FramingId;
  side: Side;
  /** 이 대표 구도로 묶인 사진 수. */
  count: number;
  /** 묶인 사진들의 [작은 쪽, 가운데, 큰 쪽]. 1~2장 묶음도 폭이 0이 되지 않게 최소 폭을 둔다. */
  torso: Range; noseY: Range;
  /** 몸통 가운데의 가로 자리(가운데 값). */
  centerX: number;
  /** Framing과 같은 뜻: 코에서 위로, 아래로(null이면 화면 아래에서 잘림), 몸통 가운데에서 양옆으로, 몸통 길이의 배수. */
  above: number; below: number | null; halfWidth: number;
  /** 이보다 더 내려다보면 폰을 낮추라고 한다(도). */
  maxPitchDown: number;
  /** 제안 포즈. 묶음 한가운데 사진 한 장의 관절을 코 기준, 몸통 길이의 배수 [가로, 세로]로. 화면에 보이는 그대로(뒤집지 않음).
   * 가로는 몸통 가운데, 세로는 코 기준이고 둘 다 몸통 길이의 배수다(코 자신도 들어 있고 가로가 0이 아닐 수 있다). 소수 둘째 자리까지. */
  figure: Partial<Record<PoseJoint, [number, number]>>;
  /** 사람 밝기 - 배경 밝기(0~1 밝기 차이)의 가운데 값. 음수면 역광 쪽. 못 쟀으면 null. 첫 버전은 안내에 안 쓴다. */
  light: number | null;
};

export type Theme = { id: string; photos: number; cards: ThemeCard[] };
export type ThemePick = CompositionPick & { themeId: string; cardId: string };

/** 테마 표를 따라갈 때의 합격선. 추천 구도와 같다(포즈는 안 봄). */
export const THEME_CONFIG: GuidanceConfig = { ...COMPOSITION_CONFIG };

/** 발밑에 남기는 여백(compositions.ts와 같다). */
const FOOT_ROOM = 0.03;

/** 앉고 서는 것이 다른 카드는 이만큼 멀다고 본다. 서 있는 사람에게 앉으라는 카드를 먼저 권하지 않는다. */
const POSTURE_GAP = 2;
/** 전신과 잘린 모습 사이. 크기 차이로 대부분 갈리니 작게 둔다. */
const FRAMING_GAP = 0.3;
/** 가로 자리 차이(사진 너비)를 크기 차이(로그 배율)와 견주는 무게. 화면 너비의 25%를 옮기는 것을 크기 1.5배 바꾸는 것과 비슷하게 본다. */
const SIDE_WEIGHT = 1.6;

/** 지금 장면에서 그 카드까지 얼마나 움직여야 하는지. 작을수록 가깝다. */
function cardGap(now: FramingReading, card: ThemeCard): number {
  const posture = (now.framing === 'sitting') !== (card.framing === 'sitting') ? POSTURE_GAP : 0;
  const framing = posture === 0 && now.framing != null && now.framing !== card.framing ? FRAMING_GAP : 0;
  return Math.abs(Math.log(now.torso / card.torso[1])) + SIDE_WEIGHT * Math.abs(now.centerX - card.centerX) + posture + framing;
}

/** 지금 장면에서 덜 움직여도 되는 순서. 사람을 못 재면 표 순서 그대로. */
export function rankCards(observation: Observation, theme: Theme): ThemeCard[] {
  const now = readFraming(observation);
  if (!now) return [...theme.cards];
  return theme.cards.map((card, index) => ({ card, index, gap: cardGap(now, card) }))
    .sort((a, b) => a.gap - b.gap || a.index - b.index).map((item) => item.card);
}

/** 카드 범위 안에서 지금과 가장 가까운 크기와 자리. 발까지 나오는 카드는 발이 들어가는 크기까지만 키운다. */
function pickOn(card: ThemeCard, theme: Theme, now: FramingReading | null): ThemePick {
  const noseY = now?.noseY == null ? card.noseY[1] : nearest(now.noseY, card.noseY);
  const below = card.below == null ? null : now?.below ?? card.below;
  const fits = below == null ? Infinity : (1 - FOOT_ROOM - noseY) / below;
  const torso = Math.min(fits, now ? nearest(now.torso, card.torso) : card.torso[1]);
  return { framing: card.framing, side: card.side, torso, noseY, centerX: card.centerX, themeId: theme.id, cardId: card.id };
}

const SAME_TIME = { first: 500, posture: 1500, switch: 3000, gone: 3000 };
/** 다른 카드로 갈아타려면 이만큼은 더 가까워야 한다. 경계에서 왔다 갔다 하지 않게 한다. */
const SWITCH_MARGIN = 0.15;

/**
 * 카드를 고르는 추천기. createRecommender와 같은 완충: 처음 0.5초 보고 정하고, 다른 카드가 3초(앉고 서는 것이 바뀌면 1.5초) 넘게 확실히 더 가까울 때만 바꾼다.
 * 사람이 3초 넘게 사라졌다 돌아오면 다시 고른다. wish.cardId가 있으면 그 카드로 고정한다.
 */
export function createThemeRecommender(theme: Theme, wish: { cardId: string | null }): { update(observation: Observation, at: number): ThemePick | null } {
  const fixed = wish.cardId == null ? null : theme.cards.find((card) => card.id === wish.cardId) ?? null;
  let current: ThemeCard | null = null, pick: ThemePick | null = null;
  let waiting: { card: ThemeCard; since: number } | null = null;
  let lastSeen: number | null = null;
  /** 이 사람의 다리 길이로 크기를 맞췄는지. 처음 고를 때는 너무 가까워서 발이 안 보이는 일이 많다. */
  let fitted = false;
  const choose = (card: ThemeCard, now: FramingReading) => { current = card; waiting = null; pick = pickOn(card, theme, now); fitted = now.below != null; };
  /** 고를 때 발이 안 보였다가 이제 보이면, 이 사람의 다리 길이에 맞게 크기를 한 번만 줄인다. 안 그러면 "발이 잘려요"와 "카메라를 위로"가 번갈아 나온다. */
  const fitFeet = (now: FramingReading) => {
    if (fitted || !pick || !current || current.below == null || now.below == null) return;
    fitted = true;
    const torso = Math.min(pick.torso, (1 - FOOT_ROOM - pick.noseY) / now.below);
    if (torso < pick.torso * 0.97) pick = { ...pick, torso };
  };
  return {
    update(observation, at) {
      const now = readFraming(observation);
      if (!now) return pick;
      if (current && lastSeen != null && at - lastSeen > SAME_TIME.gone) { current = null; pick = null; waiting = null; }
      lastSeen = at;
      if (fixed) {
        if (!current) {
          if (!waiting) waiting = { card: fixed, since: at };
          if (at - waiting.since < SAME_TIME.first) return pick;
          choose(fixed, now);
        } else fitFeet(now);
        return pick;
      }
      const best = rankCards(observation, theme)[0];
      if (!best) return pick;
      if (current && (best === current || cardGap(now, current) - cardGap(now, best) < SWITCH_MARGIN)) { waiting = null; fitFeet(now); return pick; }
      if (!waiting || waiting.card !== best) waiting = { card: best, since: at };
      const needed = current == null ? SAME_TIME.first : (best.framing === 'sitting') !== (current.framing === 'sitting') ? SAME_TIME.posture : SAME_TIME.switch;
      if (at - waiting.since >= needed) choose(best, now);
      else fitFeet(now);
      return pick;
    },
  };
}

/** 고른 카드를 레퍼런스 사진에서 만든 것과 같은 모양의 레시피로 바꾼다. 관절은 제안 포즈를 그 자리에 놓은 것이고 판정에는 안 쓴다. */
export function themeRecipe(pick: ThemePick, theme: Theme): Recipe | null {
  if (pick.themeId !== theme.id) return null;
  const card = theme.cards.find((item) => item.id === pick.cardId);
  if (!card) return null;
  const { torso, noseY, centerX } = pick;
  const place = (x: number, y: number) => ({ x: centerX + x * torso / COMPOSITION_ASPECT, y: noseY + y * torso, confidence: 1 });
  // 크기를 재는 관절은 제안 포즈가 아니라 추천 구도 표의 평균 몸(좌우 대칭)이다. 몸을 돌린 포즈는 어깨가 좁아 보여서 어깨너비 자가 틀어진다.
  // 제안 포즈 그림은 화면이 card.figure와 pick으로 따로 그린다.
  const landmarks: Recipe['landmarks'] = { nose: place(0, 0) };
  for (const [part, at] of Object.entries(COMPOSITION_TABLE.framings[card.framing]?.joints ?? {}) as ['shoulder' | 'hip' | 'knee' | 'ankle', [number, number]][]) {
    const name = `${part[0]!.toUpperCase()}${part.slice(1)}` as 'Shoulder' | 'Hip' | 'Knee' | 'Ankle';
    const left = place(at[0], at[1]), right = place(-at[0], at[1]);
    if (left.y <= 1) { landmarks[`left${name}` as PoseJoint] = left; landmarks[`right${name}` as PoseJoint] = right; }
  }
  const top = Math.max(0, noseY - card.above * torso);
  const bottom = card.below == null ? 1 : Math.min(1, noseY + card.below * torso);
  const half = card.halfWidth * torso / COMPOSITION_ASPECT;
  const left = Math.max(0, centerX - half), right = Math.min(1, centerX + half);
  return {
    version: RECIPE_VERSION, source: 'curated', aspect: COMPOSITION_ASPECT,
    subject: { x: left, y: top, width: right - left, height: bottom - top },
    crop: card.framing === 'full' ? 'full-body' : card.framing === 'cut' ? 'knee-up' : 'unknown',
    torsoLength: torso, torsoCenterX: centerX, noseY, landmarks, rollDegrees: 0, lens: null,
    maxPitchDownDegrees: card.maxPitchDown, avoidUltraWide: true, label: null, place: null,
  };
}
