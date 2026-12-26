import type { CompositionPick, FramingId, Side } from './compositions.ts';
import type { ThemeCard } from './themes.ts';
import { SCORE_OK, type SelfieInstruction, type SelfieKind, type SelfieSpot, type SelfieStrength } from './selfie.ts';
import type { SelfieProfile, SetupOutput } from './selfie-setup.ts';
import type { ReferenceLens } from './lens.ts';
import type { CropKind } from './recipe.ts';
import { poseStrength, type InstructionId, type Strength } from './guidance.ts';
import type { LimbFocus, LimbName, ScreenSide } from './pose-limbs.ts';
import type { ReviewLevel, ReviewPoint, ShotReview } from './shot-review.ts';

/**
 * 안내 문장 모음.
 * 화면에 뜨는 말은 전부 여기 있다. AI가 지어내는 게 아니라 이 중에서 하나를 골라 띄운다.
 * 말투를 바꾸고 싶으면 따옴표 안의 글자만 고치면 된다. 왼쪽의 영어 이름은 건드리지 않는다.
 *
 * 방향 기준은 "찍는 사람이 보는 화면"이다.
 * 예: 사람이 화면 오른쪽에 치우쳐 있으면 카메라를 오른쪽으로 돌려야 사람이 가운데로 온다.
 */
export const PHRASES: Record<InstructionId, string> = {
  'no-person': '사람이 화면에 안 보여요',
  'move-closer': '한 걸음 앞으로',
  'move-back': '한 걸음 뒤로',
  'pan-camera-left': '카메라를 왼쪽으로 살짝',
  'pan-camera-right': '카메라를 오른쪽으로 살짝',
  'tilt-camera-up': '카메라를 위로 살짝',
  'tilt-camera-down': '카메라를 아래로 살짝',
  'level-tilted-left': '폰이 왼쪽으로 기울었어요',
  'level-tilted-right': '폰이 오른쪽으로 기울었어요',
  'adjust-pose': '포즈를 사진처럼 해 주세요',
  refocus: '초점이 흐려요, 사람을 톡 눌러요',
  'switch-lens': '배율을 바꿔요',
  'feet-cut': '발이 잘려요, 카메라를 아래로',
  'head-cut': '머리가 잘려요, 카메라를 위로',
  'sit-down': '사진처럼 앉아 주세요',
  'stand-up': '사진처럼 서 주세요',
  'lower-phone': '위에서 찍혀요, 폰을 낮춰요',
  hold: '좋아요, 지금 찍어요',
};

/** 차이가 많이 날 때 대신 쓰는 문장. 없는 항목은 위의 기본 문장을 쓴다. */
export const STRONG_PHRASES: Partial<Record<InstructionId, string>> = {
  'move-closer': '훨씬 가까이 가요',
  'move-back': '훨씬 뒤로 가요',
  'pan-camera-left': '카메라를 왼쪽으로 많이',
  'pan-camera-right': '카메라를 오른쪽으로 많이',
  'tilt-camera-up': '카메라를 위로 많이',
  'tilt-camera-down': '카메라를 아래로 많이',
};

export function phraseFor(instruction: InstructionId, strength: Strength = 'small'): string {
  return (strength === 'large' ? STRONG_PHRASES[instruction] : undefined) ?? PHRASES[instruction];
}

/** 추천 구도로 찍을 때만 다르게 말하는 문장. 따라 할 사진이 없으니 "사진처럼"이라고 하지 않고, 왜 움직이는지를 짧게 붙인다. */
export const RECOMMEND_PHRASES: Partial<Record<InstructionId, string>> = {
  'tilt-camera-up': '머리 위가 비게 카메라를 위로',
  'tilt-camera-down': '머리 위를 줄이게 카메라를 아래로',
};

/** 추천 구도의 이름. */
export const FRAMING_NAMES: Record<FramingId, string> = { full: '전신', cut: '무릎 위', sitting: '앉은 모습' };
export const SIDE_NAMES: Record<Side, string> = { left: '왼쪽', center: '가운데', right: '오른쪽' };
export const PICKING_PHRASE = '어울리는 구도를 고르고 있어요';
/** 직접 골랐는데 아직 사람을 못 봤을 때 고르는 판의 제목. */
export const CHOSEN_PHRASE = '고른 구도로 안내할게요';
/** 추천의 기준을 솔직하게 적는다. AI가 아름다움을 판단하는 것처럼 말하지 않는다. */
export const recommendBasis = (photos: number) => `인플루언서 사진 ${photos}장을 재서 정한 기준이에요`;
export const compositionName = (pick: CompositionPick) => `${FRAMING_NAMES[pick.framing]} · ${SIDE_NAMES[pick.side]}`;

/** 테마 이름. 표(theme-table.ts)에는 영문 이름표만 있고, 화면에 쓰는 이름은 여기에 둔다. */
export const THEME_NAMES: Record<string, string> = { street: '길거리·야외', stairs: '계단·옛 건물', cafe: '카페' };
export const themeName = (id: string) => THEME_NAMES[id] ?? id;
/** 테마도 기준을 솔직하게 적는다. 몇 장을 재서 만들었는지까지만 말한다. */
export const themeBasis = (id: string, photos: number) => `${themeName(id)} 사진 ${photos}장을 재서 만든 구도예요`;
/** 앱이 지금 장면을 보고 고르게 둘 때의 이름. */
export const AUTO_CARD_NAME = '자동';
/** 대표 구도를 아직 못 골랐을 때 구도 이름 자리에 쓰는 말. */
export const CARD_PICKING_NAME = '구도 고르는 중';
export const FIGURE_NOTE = '옅은 사람 그림은 제안 포즈예요. 따라 하지 않아도 초록불이 켜져요.';
const SIZE_WORDS = ['멀리서', '가까이서'];

/**
 * 테마 안 대표 구도들의 이름. "전신 · 가운데"처럼 부르고, 같은 이름이 둘이면 사람이 작게 나오는 쪽을 "멀리서", 크게 나오는 쪽을 "가까이서"라고 덧붙인다.
 * 셋 넘게 겹치면 작은 것부터 번호를 붙인다.
 */
export function cardNames(cards: readonly ThemeCard[]): Record<string, string> {
  const names: Record<string, string> = {};
  const groups = new Map<string, ThemeCard[]>();
  for (const card of cards) {
    const base = `${FRAMING_NAMES[card.framing]} · ${SIDE_NAMES[card.side]}`;
    groups.set(base, [...(groups.get(base) ?? []), card]);
  }
  for (const [base, same] of groups) {
    const bySize = [...same].sort((a, b) => a.torso[1] - b.torso[1]);
    bySize.forEach((card, index) => {
      names[card.id] = same.length === 1 ? base : same.length === 2 ? `${base} · ${SIZE_WORDS[index]}` : `${base} ${index + 1}`;
    });
  }
  return names;
}

/** 레퍼런스와 잘린 곳이 다를 때, 그냥 "뒤로" 대신 어디까지 나와야 하는지 말한다. 띄어쓰기를 빼고 16자 이하. */
export const CROP_GOAL_PHRASES: Record<'wider' | 'tighter', Partial<Record<CropKind, string>>> = {
  wider: {
    'full-body': '발끝까지 나오게 뒤로 가요',
    'knee-up': '무릎까지 나오게 뒤로 가요',
    'waist-up': '허리까지 나오게 뒤로 가요',
  },
  tighter: {
    'knee-up': '무릎 위만 나오게 앞으로 가요',
    'waist-up': '허리 위만 나오게 앞으로 가요',
    'chest-up': '가슴 위만 나오게 앞으로 가요',
  },
};

/** 레퍼런스와 다른 렌즈로 보고 있을 때. */
export const LENS_PHRASES: Record<ReferenceLens, string> = {
  0.5: '배율을 0.5배로 바꿔요',
  1: '배율을 1배로 바꿔요',
  2: '배율을 2배로 바꿔요',
};

/** 레퍼런스 확인 화면과 촬영 화면의 상태 문장. */
export const READING_PHRASES = {
  reading: '사진을 읽고 있어요',
  ready: '사람을 찾았어요. 테두리와 점이 맞는지 봐 주세요',
  'no-person': '사진에서 사람을 못 찾았어요. 사람이 크고 또렷하게 나온 사진으로 바꿔 주세요',
  'person-too-small': '사람이 너무 작게 나왔어요. 조금 더 크게 나온 사진으로 바꿔 주세요',
  'invalid-frame': '사진을 읽지 못했어요. 다른 사진으로 해 주세요',
  failed: '사진을 읽지 못했어요. 다른 사진으로 해 주세요',
  unsupported: '실시간 안내는 아직 아이폰에서만 돼요',
} as const;

/** 사람은 찾았지만 따라 찍기 어려울 수 있는 레퍼런스에 덧붙이는 주의. */
export const CAUTION_PHRASES = {
  screenshot: '화면 캡처 같아요. 한 사람만 나온 원본 사진으로 바꾸면 더 잘 맞아요',
  'no-joints': '팔다리가 잘 안 보여서 크기와 위치만 안내해요. 상반신이나 전신이 나온 사진이면 포즈도 안내해요',
} as const;

/** 촬영 화면의 레퍼런스 창에서, 사진을 제대로 읽었을 때. */
export const FOLLOWING_PHRASE = '이 사진에 맞춰 안내하고 있어요';

export const CROP_PHRASES = {
  'full-body': '전신',
  'knee-up': '무릎 위',
  'waist-up': '허리 위',
  'chest-up': '가슴 위',
  unknown: '관절이 잘 안 보임',
} as const;

/**
 * 포즈 안내 문장. 찍는 사람이 찍히는 사람에게 그대로 소리 내어 읽어 주는 말이다(예랑님이 고름, 2026-12-20).
 * 그래서 왼쪽과 오른쪽은 찍히는 사람 기준이다. {쪽}에는 "왼"이나 "오른", {쪽으로}에는 "왼쪽으로"나 "오른쪽으로"가 들어간다.
 * {조금}에는 차이가 작을 때만 "조금"이 들어간다.
 * 카메라 화면에 큰 글씨 한 줄로 들어가야 해서, 띄어쓰기를 뺀 글자 수를 16자 이하로 맞춘다.
 */
type LimbPart = 'arm' | 'hand' | 'leg' | 'foot';
export type PosePhraseKey =
  | `${LimbPart}-${'raise' | 'lower' | 'out' | 'in' | 'match'}`
  | 'body-lean' | 'head-lean' | 'body-match' | 'head-match' | 'body-turn-front' | 'body-turn-back';

export const POSE_PHRASES: Record<PosePhraseKey, string> = {
  'arm-raise': '{쪽}팔을 {조금} 더 올려 주세요',
  'arm-lower': '{쪽}팔을 {조금} 더 내려 주세요',
  'arm-out': '{쪽}팔을 {조금} 더 벌려 주세요',
  'arm-in': '{쪽}팔을 {조금} 더 몸에 붙여 주세요',
  'arm-match': '{쪽}팔을 사진처럼 해 주세요',
  'hand-raise': '{쪽}손을 {조금} 더 올려 주세요',
  'hand-lower': '{쪽}손을 {조금} 더 내려 주세요',
  'hand-out': '{쪽}손을 {조금} 더 바깥으로 빼 주세요',
  'hand-in': '{쪽}손을 {조금} 더 몸 쪽으로 해 주세요',
  'hand-match': '{쪽}손을 사진처럼 해 주세요',
  'leg-raise': '{쪽}다리를 {조금} 더 들어 주세요',
  'leg-lower': '{쪽}다리를 {조금} 더 내려 주세요',
  'leg-out': '{쪽}다리를 {조금} 더 벌려 주세요',
  'leg-in': '{쪽}다리를 {조금} 더 모아 주세요',
  'leg-match': '{쪽}다리를 사진처럼 해 주세요',
  'foot-raise': '{쪽}발을 {조금} 더 들어 주세요',
  'foot-lower': '{쪽}발을 {조금} 더 내려 주세요',
  'foot-out': '{쪽}발을 {조금} 더 벌려 주세요',
  'foot-in': '{쪽}발을 {조금} 더 모아 주세요',
  'foot-match': '{쪽}발을 사진처럼 해 주세요',
  'body-lean': '몸을 {쪽으로} {조금} 기울여 주세요',
  'head-lean': '고개를 {쪽으로} {조금} 기울여 주세요',
  'body-match': '몸 기울기를 사진처럼 해 주세요',
  'head-match': '고개를 사진처럼 해 주세요',
  'body-turn-front': '카메라 쪽으로 돌아서 주세요',
  'body-turn-back': '뒤로 돌아서 주세요',
};

const SIDE_WORDS: Record<ScreenSide, string> = { left: '왼', right: '오른' };

/** 부위 이름을 문장 이름표의 앞부분으로 바꾼다. 위팔은 "팔", 아래팔은 "손", 허벅지는 "다리", 정강이는 "발". */
function partOf(limb: LimbName): 'arm' | 'hand' | 'leg' | 'foot' | 'body' | 'head' {
  if (limb === 'torso') return 'body';
  if (limb === 'head') return 'head';
  if (limb.endsWith('UpperArm')) return 'arm';
  if (limb.endsWith('Forearm')) return 'hand';
  if (limb.endsWith('Thigh')) return 'leg';
  return 'foot';
}

/** 그 부위에 맞는 문장 이름표. 맞는 문장이 없는 조합이면 null. */
export function posePhraseKey(focus: LimbFocus): PosePhraseKey | null {
  const part = partOf(focus.limb);
  const leaning = focus.adjustment === 'lean-left' || focus.adjustment === 'lean-right';
  const key = leaning ? `${part}-${focus.side == null ? 'match' : 'lean'}` : `${part}-${focus.adjustment}`;
  return key in POSE_PHRASES && !(leaning && part !== 'body' && part !== 'head') ? (key as PosePhraseKey) : null;
}

/** 포즈 안내 한 줄. 어느 부위인지 모르면 기본 문장을 쓴다. */
export function posePhraseFor(focus: LimbFocus | null, strength: Strength = poseStrength(focus)): string {
  const key = focus == null ? null : posePhraseKey(focus);
  if (focus == null || key == null) return PHRASES['adjust-pose'];
  const side = focus.side == null ? '' : SIDE_WORDS[focus.side];
  return POSE_PHRASES[key]
    .replace('{쪽으로}', `${side}쪽으로`)
    .replace('{쪽}', side)
    .replace('{조금}', strength === 'small' ? '조금' : '')
    .replace(/\s+/g, ' ').trim();
}

export type PhraseDetail = { poseFocus?: LimbFocus | null; cropGoal?: { wider: boolean; crop: CropKind } | null; lens?: ReferenceLens | null; recommended?: boolean };

/** 화면에 띄울 한 줄. 포즈는 부위까지, 거리는 어디까지 나와야 하는지까지, 렌즈는 배율까지 넣어서 말한다. */
export function phraseForGuidance(
  instruction: InstructionId,
  strength: Strength = 'small',
  { poseFocus = null, cropGoal = null, lens = null, recommended = false }: PhraseDetail = {},
): string {
  const recommendPhrase = recommended ? RECOMMEND_PHRASES[instruction] : undefined;
  if (recommendPhrase) return recommendPhrase;
  if (instruction === 'adjust-pose') return posePhraseFor(poseFocus, strength);
  if (instruction === 'switch-lens' && lens != null) return LENS_PHRASES[lens];
  if (cropGoal != null && instruction === (cropGoal.wider ? 'move-back' : 'move-closer')) {
    return CROP_GOAL_PHRASES[cropGoal.wider ? 'wider' : 'tighter'][cropGoal.crop] ?? phraseFor(instruction, strength);
  }
  return phraseFor(instruction, strength);
}

/** 찍은 사진을 레퍼런스와 비교한 뒤 결과 화면에 띄우는 한 줄 평가. */
export const REVIEW_HEADLINES: Record<ReviewLevel | 'no-person', string> = {
  match: '레퍼런스와 구도가 잘 맞아요',
  close: '거의 비슷해요. 조금만 다듬으면 돼요',
  different: '레퍼런스와 구도가 꽤 달라요',
  'no-person': '이 사진에서는 사람을 못 찾았어요',
};

/** 무엇이 달랐는지. {n}에는 숫자가 들어간다. */
export const REVIEW_POINTS: Record<ReviewPoint, string> = {
  'person-small': '사람이 레퍼런스보다 {n}% 작게 나왔어요',
  'person-large': '사람이 레퍼런스보다 {n}% 크게 나왔어요',
  'person-left': '사람이 레퍼런스보다 왼쪽에 있어요',
  'person-right': '사람이 레퍼런스보다 오른쪽에 있어요',
  'person-high': '사람이 레퍼런스보다 위쪽에 있어요',
  'person-low': '사람이 레퍼런스보다 아래쪽에 있어요',
  'feet-cut': '발이 잘렸어요',
  'head-cut': '머리가 잘렸어요',
  'shot-from-above': '위에서 내려다보고 찍어 얼굴이 커 보여요',
  tilted: '사진이 {n}도 기울었어요',
  'pose-differs': '포즈가 레퍼런스와 달라요',
};

/** 다시 찍을 때의 한마디 앞에 붙는 말. */
export const REVIEW_NEXT_PREFIX = '다시 찍는다면: ';

export type ReviewText = { headline: string; points: string[]; next: string | null };

/** 결과 화면에 띄울 글. 어긋난 항목은 심한 것부터 최대 maxPoints개만 보여 준다. */
export function reviewTextFor(review: ShotReview, maxPoints = 2, recommended = false): ReviewText {
  const against = (text: string) => (recommended ? text.replace('레퍼런스와 구도가', '추천 구도와').replace('레퍼런스', '추천 구도') : text);
  if (review.status === 'no-person') return { headline: REVIEW_HEADLINES['no-person'], points: [], next: null };
  return {
    headline: against(REVIEW_HEADLINES[review.level]),
    points: review.findings.slice(0, maxPoints).map((finding) => against(REVIEW_POINTS[finding.point].replace('{n}', String(finding.amount)))),
    next: review.nextInstruction === 'hold'
      ? null
      : REVIEW_NEXT_PREFIX + phraseForGuidance(review.nextInstruction, review.nextStrength, { poseFocus: review.poseFocus, cropGoal: review.cropGoal, recommended }),
  };
}

/**
 * 셀카 안내(앞 카메라) 문장. 방향은 화면에 보이는 그대로다. 앞 카메라 화면은 거울처럼 보이므로 "화면 왼쪽"은 화면에서 본 왼쪽이다.
 * 폰을 든 사람이 곧 찍히는 사람이라, 뒤 카메라 안내와 달리 폰과 고개를 어떻게 움직일지 바로 말한다.
 */
export const SELFIE_PHRASES: Record<SelfieInstruction, string> = {
  'no-face': '얼굴이 화면에 들어오게 해요',
  sideways: '세로로 들면 안내가 나와요',
  picking: '어떤 셀카인지 보고 있어요',
  'raise-phone': '폰을 조금 더 올려요',
  'lower-phone': '폰을 조금 내려요',
  'phone-closer': '폰을 조금 가까이',
  'phone-farther': '폰을 조금 멀리',
  'face-left': '얼굴을 화면 왼쪽으로 조금',
  'face-right': '얼굴을 화면 오른쪽으로 조금',
  // 위아래는 자리가 아니라 동작으로 말한다. 폰 윗부분을 내 쪽으로 숙이면 카메라가 아래를 보아 얼굴이 화면 위로 올라간다(폰 높이는 그대로).
  'face-up': '폰 윗부분을 내 쪽으로 살짝',
  'face-down': '폰 윗부분을 뒤로 살짝 젖혀요',
  'tilt-phone-more': '폰을 옆으로 더 기울여요',
  'tilt-phone-less': '폰을 조금 더 세워요',
  'tilt-head-more': '고개를 살짝 기울여요',
  'tilt-head-less': '고개를 조금 더 세워요',
  'angle-up': '고개는 두고 폰만 더 올려요',
  'angle-down': '고개는 두고 폰만 내려요',
  'chin-down': '턱을 살짝 당겨요',
  'chin-up': '턱을 살짝 들어요',
  'turn-more': '고개를 조금 더 돌려요',
  'turn-less': '고개를 조금 더 정면으로',
  'face-dark': '얼굴이 어두워요, 빛을 봐요',
  'face-bright': '빛이 세요, 살짝 돌아서요',
  hold: '좋아요, 지금 찍어요',
};

export const SELFIE_STRONG_PHRASES: Partial<Record<SelfieInstruction, string>> = {
  'raise-phone': '폰을 훨씬 높이 들어요',
  'lower-phone': '폰을 훨씬 낮춰요',
  'phone-closer': '폰을 훨씬 가까이',
  'phone-farther': '팔을 뻗어 훨씬 멀리',
};

export function selfiePhrase(instruction: SelfieInstruction, strength: SelfieStrength = 'small'): string {
  return (strength === 'large' ? SELFIE_STRONG_PHRASES[instruction] : undefined) ?? SELFIE_PHRASES[instruction];
}

/** 앱이 스스로 고른 셀카 자리의 이름. 사용자가 고르는 것이 아니라 지금 무엇을 기준으로 이끄는지 알려 주는 글이다. */
export const SELFIE_KIND_NAMES: Record<SelfieKind, string> = {
  eye: '눈높이보다 살짝 위', high: '위에서 내려 찍기', low: '아래에서 올려 찍기', tilted: '폰을 기울여 가까이', turn: '고개 돌린 옆얼굴',
};
/** 기준 셀카(예랑님이 고른 사진)만으로 낸 자리는 그 사진 수를, 다른 사진이 섞인 자리는 사진 전부의 수를 적는다. */
export const selfieBasis = (spot: Pick<SelfieSpot, 'kind' | 'count' | 'standard'>) =>
  (spot.standard ?? 0) >= 3 ? `${SELFIE_KIND_NAMES[spot.kind]} · 기준 셀카 ${spot.standard}장` : `${SELFIE_KIND_NAMES[spot.kind]} · 셀카 ${spot.count}장 기준`;
/** 처음 화면과 점 6개 판에 쓰는 설명. AI가 판단한다고 말하지 않는다. standard는 그 가운데 기준 셀카로 고른 사진 수. */
export const selfieTableBasis = (photos: number, standard = 0) =>
  standard > 0 ? `기준 셀카 ${standard}장을 포함해 잘 찍은 셀카 ${photos}장을 재서 만든 기준이에요` : `잘 찍은 셀카 ${photos}장을 재서 만든 기준이에요`;

/**
 * 내 얼굴 알려 주기(DESIGN.md 12-3번 9, Face ID 설정처럼 고개를 돌려 원을 채우는 방식)의 문장.
 * 동그란 창 아래에 한 줄로 띄운다. 사진을 찍지 않는다는 말은 그 아래에 따로 띄운다.
 * 왼쪽·오른쪽은 화면에 보이는 대로다. 앞 카메라는 거울처럼 보여서 내 왼쪽이 화면 왼쪽이다.
 */
export const SETUP_PHRASES = {
  center: '얼굴을 원 안에 맞춰요',
  far: '폰을 조금 더 가까이',
  near: '폰을 조금 더 멀리',
  turned: '정면을 봐 주세요',
  circle: '고개를 천천히 돌려 원을 채워요',
  up: '고개를 위로 조금 더',
  down: '고개를 아래로 조금 더',
  left: '고개를 왼쪽으로 조금 더',
  right: '고개를 오른쪽으로 조금 더',
  done: '다 됐어요, 안내를 시작해요',
} as const;
/** 창 아래에 작게 띄우는 글. */
export const SETUP_NOTE = '사진은 안 찍어요';

export function setupPhrase({ step, hint, toward }: Pick<SetupOutput, 'step' | 'hint' | 'toward'>): string {
  if (hint === 'no-face' || hint === 'sideways') return SELFIE_PHRASES[hint];
  if (step === 'done') return SETUP_PHRASES.done;
  if (step === 'center') return SETUP_PHRASES[hint === 'far' || hint === 'near' || hint === 'turned' ? hint : 'center'];
  return SETUP_PHRASES[toward ?? 'circle'];
}
/** 알려 주는 동안 화면 아래 막대에 띄우는 글. filled는 원이 찬 정도(0~1). 사진을 안 찍는다는 말은 창 아래에 따로 있다. */
export const setupProgressLabel = (filled: number) => `얼굴 알려 주기 ${Math.round(Math.max(0, Math.min(1, filled)) * 100)}%`;

/** 다 알려 준 뒤 한 번 띄우는 글. 얼굴이 어떻다고 말하지 않고, 어떻게 들 때 기준에 가까운지만 말한다. */
export const SETUP_SUMMARIES = {
  higher: '폰을 조금 더 높이 들거나 턱을 당길 때 기준에 가까워요',
  lower: '폰을 조금 낮추거나 턱을 살짝 들 때 기준에 가까워요',
  usual: '기준 셀카와 비슷한 각도일 때 기준에 가까워요',
  unfit: '움직임이 적어서 기준 셀카의 각도로 안내할게요',
} as const;

/** 점 6개 판과 처음 화면에 쓰는 설명. */
export function selfieProfileNote(profile: Pick<SelfieProfile, 'fitted'> | null): string {
  if (!profile) return '내 얼굴을 알려 주면 그 얼굴에 맞는 각도로 안내해요. 고개를 천천히 한 바퀴 돌리면 되고(10초쯤) 사진은 안 찍어요.';
  return profile.fitted ? '알려 준 얼굴에 맞춘 각도로 안내하고 있어요.' : '알려 준 움직임이 적어서 기준 셀카의 각도로 안내하고 있어요.';
}

/** 기준에 얼마나 가까운지. 얼굴 점수가 아니라 잘 찍은 셀카들처럼 찍히고 있는 정도다. */
export const selfieScoreLabel = (score: number) => score >= SCORE_OK ? `OK ${score}%` : `${score}%`;
export const selfieScoreSpoken = (score: number) => `기준에 ${score}% 가까워요`;
