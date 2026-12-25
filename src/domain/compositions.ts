import { faceBelowHorizon, projectIntoGuide, type Observation } from './observation.ts';
import type { NormalizedPoint, PoseJoint } from './pose-comparison.ts';
import { looksSeatedFacing, postureOf } from './pose-limbs.ts';
import { DEFAULT_GUIDANCE_CONFIG, type GuidanceConfig } from './guidance.ts';
import { confidentPoint, RECIPE_VERSION, torsoLength, type Recipe } from './recipe.ts';

/**
 * 레퍼런스가 없을 때의 추천 구도.
 * "좋은 구도"의 기준은 우리가 정하지 않는다. 예랑님이 고른 인플루언서 사진들에서 사람의 크기와 자리를 재고(scripts/learn-compositions.ts),
 * 그 가운데 값을 표(composition-table.ts)로 만들어 둔다. 촬영 중에는 지금 화면에서 가장 조금만 움직이면 되는 구도를 표에서 고른다.
 * 여기에는 사진도, 계정 이름도, 한 장 한 장의 값도 없다. 여러 장을 합친 숫자만 있다.
 */

/** 표를 만들고 비교할 때 쓰는 세로 사진 비율(3:4, 아이폰 기본). */
export const COMPOSITION_ASPECT = 0.75;

/** full 서 있는 전신, cut 허벅지나 무릎쯤에서 자른 모습, sitting 앉거나 쪼그린 모습. */
export type FramingId = 'full' | 'cut' | 'sitting';
export const FRAMING_IDS: FramingId[] = ['full', 'cut', 'sitting'];
export type Side = 'left' | 'center' | 'right';
/** 고른 구도. 몸통 길이, 코 높이, 몸통 가운데 자리는 사진들이 쓴 범위 안에서 지금 화면과 가장 가까운 값이다. */
export type CompositionPick = { framing: FramingId; side: Side; torso: number; noseY: number; centerX: number };
/** 찍는 사람이 직접 정한 것. null인 쪽은 앱이 지금 화면을 보고 고른다. */
export type CompositionWish = { framing: FramingId | null; side: Side | null };
export const ANY_COMPOSITION: CompositionWish = { framing: null, side: null };

/** 사진들이 쓴 범위 [작은 쪽, 가운데, 큰 쪽]. 작은 쪽과 큰 쪽 사이에 사진의 절반이 든다. */
export type Range = [number, number, number];

/** 구도 하나의 숫자. 길이는 모두 사진 높이를 1로 본 값이고, 관절과 틀은 코와 몸통 가운데에서 몸통 길이의 몇 배 떨어졌는지로 적는다. */
export type Framing = {
  /** 이 구도로 본 사진 수. */
  count: number;
  /** 몸통 길이(어깨 가운데~골반 가운데). 사람 크기를 정한다. */
  torso: Range;
  /** 코의 세로 위치. 머리 위를 얼마나 비울지를 정한다. */
  noseY: Range;
  /** 사람 틀: 코에서 위로, 아래로, 몸통 가운데에서 양옆으로. 아래가 null이면 화면 아래에서 잘린다. */
  above: number; below: number | null; halfWidth: number;
  /** 평균 몸의 관절 자리 [가로, 세로]. 가로는 한쪽만 적고 반대쪽은 뒤집어 쓴다. */
  joints: Partial<Record<'shoulder' | 'hip' | 'knee' | 'ankle', [number, number]>>;
};

export type CompositionTable = {
  /** 표를 만드는 데 쓴 사진 수. */
  photos: number;
  framings: Partial<Record<FramingId, Framing>>;
  /** 사람을 옆으로 비켜 세운 사진들에서, 가운데로부터 얼마나 비켜 있었는지(사진 너비 대비). 그런 사진이 모자라면 null. */
  sideShift: Range | null;
  /** 가운데에 세운 사진들의 몸통 가운데 자리. */
  centerX: number;
};

/** 사진 한 장이나 카메라 한 장면에서 구도를 정하는 숫자만 뽑은 것. */
export type FramingReading = {
  /** 어떤 구도인지. 다리가 가려져 앉았는지 섰는지 모르면 null. */
  framing: FramingId | null;
  torso: number; noseY: number | null; centerX: number;
  /** 발까지 다 보일 때, 코에서 발끝까지가 몸통의 몇 배인지. 사람마다 다리 길이가 달라서 직접 잰다. 안 보이면 null. */
  below: number | null;
};

/**
 * 관절을 믿는 자신감. 코트나 치마에 가린 골반은 아이폰 눈이 0.2~0.35로 적지만 자리는 거의 맞았다(인플루언서 사진 26장에서 확인).
 * 여기서는 포즈를 따지지 않고 크기와 자리만 재므로 레퍼런스 비교(0.4)보다 낮게 잡는다.
 */
export const COMPOSITION_CONFIDENCE = 0.2;
const middle = (points: (NormalizedPoint | null | undefined)[]) => {
  const seen = points.filter((point): point is NormalizedPoint => confidentPoint(point, COMPOSITION_CONFIDENCE));
  return seen.length === 0 ? null : { x: seen.reduce((sum, point) => sum + point.x, 0) / seen.length, y: seen.reduce((sum, point) => sum + point.y, 0) / seen.length };
};
/** 머리와 발이 다 보이면 사람 키는 몸통의 약 4배다. 관절이 안 보일 때 사람 틀로 몸통 길이를 어림한다. */
const BODY_PER_TORSO = 4;
/** 골반이 안 보일 때 어깨와 코로 어림하는 자: 어깨너비와 코에서 어깨까지의 높이가 몸통의 몇 배인지(표를 만든 사진들의 가운데 값). */
const SHOULDERS_PER_TORSO = 0.6, NECK_PER_TORSO = 0.38;

/** 몸을 돌리면 어깨너비가, 고개를 숙이면 코 높이가 짧아 보인다. 그래서 둘 중 큰 쪽을 믿는다. */
function torsoFromShoulders(landmarks: Observation['landmarks'], aspect: number): number | null {
  const { leftShoulder: left, rightShoulder: right, nose } = landmarks;
  if (!confidentPoint(left, COMPOSITION_CONFIDENCE) || !confidentPoint(right, COMPOSITION_CONFIDENCE)) return null;
  const width = Math.hypot((left.x - right.x) * aspect, left.y - right.y);
  const neck = confidentPoint(nose, COMPOSITION_CONFIDENCE) ? (left.y + right.y) / 2 - nose.y : 0;
  return Math.max(width / SHOULDERS_PER_TORSO, neck / NECK_PER_TORSO);
}

/** 서서 찍을 때 얼굴이 수평선보다 이만큼(도) 넘게 아래에 있으면 앉거나 쪼그린 사람이다. */
const SEATED_VIEW_DEGREES = 12;

/** 지금 보이는 사람이 어떤 구도에 드는지 잰다. 사람이 없거나 잴 자가 없으면 null. */
export function readFraming(observation: Observation): FramingReading | null {
  const view = projectIntoGuide(observation, observation.frameAspect >= 1 ? COMPOSITION_ASPECT : Math.min(observation.frameAspect, 0.85));
  const { person, landmarks } = view;
  if (!person) return null;
  const shoulders = middle([landmarks.leftShoulder, landmarks.rightShoulder]);
  const hips = middle([landmarks.leftHip, landmarks.rightHip]);
  const ankles = middle([landmarks.leftAnkle, landmarks.rightAnkle]);
  const cutBelow = person.y + person.height >= 0.99;
  const torso = torsoLength(landmarks, view.frameAspect, COMPOSITION_CONFIDENCE)
    ?? torsoFromShoulders(landmarks, view.frameAspect)
    ?? (cutBelow || person.y <= 0.01 ? null : person.height / BODY_PER_TORSO);
  if (torso == null || torso <= 0.02) return null;
  // 의자에 앉아 카메라를 보는 사람은 다리만 보면 선 것 같다. 허벅지가 짧아 보이거나, 폰이 얼굴보다 한참 높으면 앉은 것으로 본다.
  const posture = looksSeatedFacing(landmarks) || (faceBelowHorizon(observation) ?? 0) > SEATED_VIEW_DEGREES ? 'sitting' : postureOf(landmarks, view.frameAspect);
  const framing = posture === 'sitting' ? 'sitting' : ankles ? 'full' : cutBelow ? 'cut' : posture === 'standing' ? 'full' : null;
  const nose = confidentPoint(landmarks.nose, COMPOSITION_CONFIDENCE) ? landmarks.nose : null;
  return {
    framing, torso, noseY: nose?.y ?? null, below: nose && ankles && !cutBelow ? (person.y + person.height - nose.y) / torso : null,
    centerX: shoulders && hips ? (shoulders.x + hips.x) / 2 : shoulders?.x ?? person.x + person.width / 2,
  };
}

/** 발밑에 남기는 여백. 이보다 좁으면 발이 잘린 것처럼 보인다. */
const FOOT_ROOM = 0.03;

/** 범위 안에서 지금과 가장 가까운 값. 이미 사진들과 닮은 자리에 있으면 괜히 움직이게 하지 않는다. */
export const nearest = (value: number, [small, , large]: Range) => Math.min(large, Math.max(small, value));

/** 발까지 나오는 구도는 발이 들어가는 크기까지만 키운다. */
function nearestSize(torso: number, framing: Framing, noseY: number, below: number | null): number {
  const length = framing.below == null ? null : below ?? framing.below;
  return Math.min(length == null ? Infinity : (1 - FOOT_ROOM - noseY) / length, nearest(torso, framing.torso));
}

/** 지금 크기에서 그 구도의 가운데 크기까지 얼마나 먼지. 두 배와 절반을 똑같이 멀다고 본다. 표에 없는 구도는 끝없이 멀다. */
function sizeGap(torso: number, table: CompositionTable, id: FramingId): number {
  const framing = table.framings[id];
  return framing ? Math.abs(Math.log(torso / framing.torso[1])) : Infinity;
}

/**
 * 지금 화면에서 가장 조금만 움직이면 되는 구도. 앉았으면 앉은 구도, 섰으면 크기가 더 가까운 쪽을 고른다.
 * 사람이 이미 옆으로 비켜 있으면 그쪽에 둔 구도를 고른다.
 */
export function pickComposition(observation: Observation, table: CompositionTable, wish: CompositionWish = ANY_COMPOSITION): CompositionPick | null {
  const now = readFraming(observation);
  if (!now) return null;
  // 앉은 구도의 표가 없으면 선 사람의 구도를 권하지 않는다. "일어서 주세요"가 되어 버린다.
  const framing = wish.framing ?? (now.framing === 'sitting' ? 'sitting' : sizeGap(now.torso, table, 'full') <= sizeGap(now.torso, table, 'cut') ? 'full' : 'cut');
  const chosen = table.framings[framing];
  if (!chosen) return null;
  const away = now.centerX - 0.5;
  const nearestSide = table.sideShift == null || Math.abs(away) < table.sideShift[1] * 0.6 ? 'center' : away < 0 ? 'left' : 'right';
  const side: Side = wish.side ?? nearestSide;
  const shift = side === 'center' || table.sideShift == null ? null : nearest(Math.abs(away), table.sideShift);
  const noseY = now.noseY == null ? chosen.noseY[1] : nearest(now.noseY, chosen.noseY);
  return { framing, side, torso: nearestSize(now.torso, chosen, noseY, now.below), noseY, centerX: shift == null ? table.centerX : 0.5 + (side === 'left' ? -shift : shift) };
}

/** 고른 구도를 레퍼런스 사진에서 만든 것과 똑같은 모양의 레시피로 바꾼다. 그래서 안내 규칙을 그대로 쓴다. */
export function compositionRecipe(pick: CompositionPick, table: CompositionTable): Recipe | null {
  const framing = table.framings[pick.framing];
  if (!framing) return null;
  const { torso, noseY, centerX } = pick;
  const place = (x: number, y: number) => ({ x: centerX + x * torso / COMPOSITION_ASPECT, y: noseY + y * torso, confidence: 1 });
  const landmarks: Recipe['landmarks'] = { nose: place(0, 0) };
  for (const [part, at] of Object.entries(framing.joints) as ['shoulder' | 'hip' | 'knee' | 'ankle', [number, number]][]) {
    const name = `${part[0]!.toUpperCase()}${part.slice(1)}` as 'Shoulder' | 'Hip' | 'Knee' | 'Ankle';
    // 마주 보고 선 사람은 왼쪽 관절이 화면 오른쪽에 있다.
    const left = place(at[0], at[1]), right = place(-at[0], at[1]);
    if (left.y <= 1) { landmarks[`left${name}` as PoseJoint] = left; landmarks[`right${name}` as PoseJoint] = right; }
  }
  const top = Math.max(0, noseY - framing.above * torso);
  const bottom = framing.below == null ? 1 : Math.min(1, noseY + framing.below * torso);
  const half = framing.halfWidth * torso / COMPOSITION_ASPECT;
  const left = Math.max(0, centerX - half), right = Math.min(1, centerX + half);
  return {
    version: RECIPE_VERSION, source: 'curated', aspect: COMPOSITION_ASPECT,
    subject: { x: left, y: top, width: right - left, height: bottom - top },
    crop: pick.framing === 'full' ? 'full-body' : pick.framing === 'cut' ? 'knee-up' : 'unknown',
    torsoLength: torso, torsoCenterX: centerX, noseY, landmarks, rollDegrees: 0, lens: null,
    maxPitchDownDegrees: MAX_PITCH_DOWN[pick.framing], avoidUltraWide: true, label: null, place: null,
  };
}

/**
 * 카메라가 이보다 더 내려다보면 폰을 낮추라고 한다(도). 인플루언서 사진의 건물 세로선으로 어림한 각도는 선 사진이 모두 10도 아래, 앉은 사진이 20도 아래였고,
 * 예랑님이 별로라고 한 사진은 33장 중 20장이 13도 위였다(아이폰이 사진에 적어 둔 센서 값). 그 사이에 선을 그었다.
 */
export const MAX_PITCH_DOWN: Record<FramingId, number> = { full: 11, cut: 11, sitting: 20 };

/**
 * 추천 구도를 따라갈 때의 합격선. 크기와 가로 자리는 레퍼런스를 따라 찍을 때와 같고, 포즈는 보지 않는다.
 * 세로 자리는 조금 더 깐깐하다. 별로인 사진 중에는 사람이 인플루언서 사진보다 살짝 아래(얼굴이 화면 높이의 5%쯤 낮게)에 서서 위가 텅 비고 몸이 짧아 보이는 것이 있었다.
 */
export const COMPOSITION_CONFIG: GuidanceConfig = { ...DEFAULT_GUIDANCE_CONFIG, offsetToleranceY: 0.045, checkPose: false, checkPosture: false, minLandmarkConfidence: COMPOSITION_CONFIDENCE };

const SAME_TIME = { first: 500, posture: 1500, size: 3000, gone: 3000 };
/** 다른 크기의 구도로 갈아타려면 이만큼(10%)은 더 가까워야 한다. 경계에서 왔다 갔다 하지 않게 한다. */
const SIZE_MARGIN = 0.1;

export type Recommender = {
  /** 한 장면을 넣고 지금 따라갈 구도를 받는다. 아직 못 정했으면 null. at은 밀리초. */
  update(observation: Observation, at: number): CompositionPick | null;
};

/** 구도를 아직 못 고른 동안 할 말. 몸이 화면에서 잘려 크기를 못 재면, 기다리게 하지 않고 뒤로 가라고 한다. */
export function whilePicking(observation: Observation): 'no-person' | 'move-back' | 'picking' {
  if (!observation.person) return 'no-person';
  return readFraming(observation) ? 'picking' : 'move-back';
}

/**
 * 추천이 촬영 중에 자꾸 바뀌면 따라갈 수 없다. 그래서 처음에 0.5초 지켜보고 정한 뒤에는,
 * 앉고 서는 것이 바뀌거나, 크기가 다른 구도 쪽으로 3초 넘게 가 있거나, 사람이 3초 넘게 사라졌다 돌아올 때만 다시 고른다.
 */
export function createRecommender(table: CompositionTable, wish: CompositionWish = ANY_COMPOSITION): Recommender {
  let current: CompositionPick | null = null, fitted = false;
  let waiting: { pick: CompositionPick; since: number } | null = null;
  let lastSeen: number | null = null;
  return {
    update(observation, at) {
      const pick = pickComposition(observation, table, wish);
      if (!pick) return current;
      if (current && lastSeen != null && at - lastSeen > SAME_TIME.gone) { current = null; waiting = null; }
      lastSeen = at;
      if (current && pick.framing === current.framing) {
        waiting = null;
        // 처음 고를 때 발이 안 보였다가 이제 보이면, 이 사람의 다리 길이에 맞게 크기를 한 번만 줄인다. 안 그러면 발이 잘린다.
        if (!fitted && readFraming(observation)?.below != null) {
          fitted = true;
          const torso = nearestSize(current.torso, table.framings[current.framing]!, current.noseY, readFraming(observation)!.below);
          if (torso < current.torso * 0.97) current = { ...current, torso };
        }
        return current;
      }
      if (current && pick.framing !== 'sitting' && current.framing !== 'sitting') {
        const { torso } = readFraming(observation)!;
        if (sizeGap(torso, table, current.framing) - sizeGap(torso, table, pick.framing) < SIZE_MARGIN) { waiting = null; return current; }
      }
      if (!waiting || waiting.pick.framing !== pick.framing) waiting = { pick, since: at };
      const needed = current == null ? SAME_TIME.first : pick.framing === 'sitting' || current.framing === 'sitting' ? SAME_TIME.posture : SAME_TIME.size;
      if (at - waiting.since >= needed) { current = pick; waiting = null; fitted = readFraming(observation)?.below != null; }
      return current;
    },
  };
}
