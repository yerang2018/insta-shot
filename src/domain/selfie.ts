import { COMPOSITION_ASPECT, nearest, type Range } from './compositions.ts';
import { DEFAULT_SESSION_TIMING, type SessionTiming } from './guidance-session.ts';
import type { Observation } from './observation.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { lookIndex, usablePitch, type LookScale, type LookShape } from './selfie-look.ts';

/**
 * 셀카 안내(앞 카메라, DESIGN.md 12-3번).
 * 기준은 예랑님이 준 잘 찍은 셀카에서만 나온다. scripts/learn-selfies.ts가 사진마다 얼굴 크기, 자리, 기울기, 돌린 정도를 재서
 * 찍은 방법이 같은 사진끼리 "자리"로 묶는다(selfie-table.ts).
 * 사용자는 종류를 고르지 않는다. 앱이 지금 든 자세와 가장 가까운 자리를 고르고, 사진이 많이 몰린 자리일수록 더 멀리서도 끌어당긴다.
 * 몸 관절은 셀카에서 잘 안 읽혀서 쓰지 않는다(앞 카메라 셀카 16장 가운데 관절이 읽힌 사진은 3장). 얼굴 틀과 폰 기울기만 본다.
 * 크기와 위아래 자리는 모두 3:4 화면 기준으로 적는다. 4:5로 올린 사진은 위아래가 잘린 것으로 보고 3:4로 되돌려 잰다.
 */

/** 찍은 방법. 앱 안에서만 쓰는 묶음이고 사용자가 고르지 않는다. */
export type SelfieKind = 'eye' | 'high' | 'low' | 'tilted' | 'turn';

/**
 * 폰이 얼굴보다 얼마나 위에 있는지(도, 아래면 음수)의 [작은 쪽, 가운데, 큰 쪽].
 * 눈높이가 0이다. 사진에서는 잴 수 없어서 레퍼런스에 붙은 설명("눈높이보다 살짝 위", "폰을 머리 위로", "폰을 아래에")과 사진을 눈으로 본 것을 옮겼다.
 * 아이폰으로 직접 찍은 원본을 받으면 사진에 적힌 센서 값으로 바꾼다. 폰을 눕히듯 기울여 찍는 자리는 높이를 따지지 않는다(null).
 */
export const KIND_LIFT: Record<SelfieKind, Range | null> = {
  eye: [4, 8, 15], high: [20, 30, 45], low: [-45, -30, -18], tilted: null, turn: [0, 8, 15],
};

/** 잘 찍은 셀카가 몰려 있는 자리 하나. 값은 모두 묶인 사진들의 [작은 쪽, 가운데, 큰 쪽]. */
export type SelfieSpot = {
  id: string;
  kind: SelfieKind;
  /** 이 자리로 묶인 사진 수. */
  count: number;
  /** 얼굴 틀 높이 ÷ 화면 높이. 폰과 얼굴 사이 거리를 정한다. */
  faceHeight: Range;
  /** 얼굴 틀 가운데(0~1). 가로는 얼굴을 돌리거나 기울인 쪽이 +가 되게 맞춰 적었다. 찍을 때는 좌우 어느 쪽이든 같은 자리로 본다. */
  faceX: Range; faceY: Range;
  /** 화면에 보이는 얼굴의 기울기와 좌우로 돌린 정도(도). ObservedFace와 같은 부호. */
  roll: Range; yaw: Range;
  /**
   * 화면에 보이는 턱 쪽 길이: (입~턱 끝) ÷ (두 눈 사이~입). 위에서 찍거나 턱을 당기면 작아지고, 아래에서 찍거나 턱을 들면 커진다.
   * 얼굴 생김새에 따라 같은 각도에서도 값이 다르므로, 이 범위에 맞추면 사람마다 다른 각도가 나온다(예랑님이 고른 "B" 방식, 2026-12-26).
   * 윤곽 점을 못 잰 자리는 null.
   */
  lower: Range | null;
  /** 세로 인상(selfie-look.ts)의 범위. 얼굴 점을 잰 사진이 없는 자리는 null이거나 없다. */
  look?: Range | null;
  /** 얼굴의 위아래 각도(도, 카메라가 얼굴을 위에서 보면 +)의 범위. 세로 인상에 이미 들어 있고, 여기 값은 무엇을 배웠는지 보여 주는 데 쓴다. */
  pitch?: Range | null;
  /** 이 자리의 사진 가운데 예랑님이 "기준이 될 셀카"로 고른 사진 수. */
  standard?: number;
};

/** faceLight는 쓴 사진 전체에서 얼굴 밝기(0~1)의 [가장 어두운 값, 가운데, 가장 밝은 값]. 못 쟀으면 null. */
export type SelfieTable = {
  photos: number; faceLight: Range | null; spots: SelfieSpot[];
  /** 그 가운데 예랑님이 "기준이 될 셀카"로 고른 사진 수. 찍힌 비율의 기준은 이 사진들에서 낸다. */
  standard?: number;
  /** 세로 인상을 맞추는 눈금. 없으면 세로 인상을 쓰지 않는다. */
  look?: LookScale | null;
};

/** 지금 장면에서 읽은 값. */
export type SelfieReading = {
  /** 3:4 화면 기준 얼굴 크기와 자리. faceWidth만 화면 가로 대비다. */
  faceHeight: number; faceWidth: number; faceX: number; faceY: number;
  roll: number; yaw: number;
  /** 3:4 기준 값을 실제 화면 값으로 되돌릴 때 나누는 수. 3:4 화면이면 1. */
  scale: number;
  /** 얼굴 밝기(0~1). 못 쟀으면 null. */
  light: number | null;
  /** 화면에 보이는 턱 쪽 길이 비율(SelfieSpot.lower와 같은 값). 윤곽 점을 못 찾으면 null. */
  lower: number | null;
  /** 세로 인상(selfie-look.ts). 눈금을 주지 않았거나 얼굴 점을 믿기 어려우면(많이 돌리거나 기울인 얼굴) null. */
  look: number | null;
  /** 얼굴의 위아래 각도(도, 카메라가 얼굴을 위에서 보면 +). 못 쟀으면 null이거나 없다. */
  pitch?: number | null;
  /** 폰이 얼굴보다 몇 도 위에 있는지. 폰을 크게 기울였거나 눕혀 들었으면 알 수 없어 null. */
  lift: number | null;
  /** 폰이 옆으로 기운 정도(도, 부호 없음). 센서 값이 없으면 null. */
  phoneRoll: number | null;
};

/**
 * 앞 카메라에서 긴 변의 절반이 보는 각도의 탄젠트. 뒤 1배(26mm, 0.692)와 앞 카메라(약 23mm)의 초점거리 비로 어림한 값이다.
 * 아이폰에서 실제 화각을 읽어 확인해야 한다.
 */
export const FRONT_HALF_LONG_SIDE = 0.78;
/** 얼굴 틀에서 눈이 놓이는 높이(위에서부터의 비율). Apple Vision 얼굴 틀은 이마 가운데쯤에서 턱까지라 눈이 가운데보다 조금 위다. 어림값이다. */
const EYE_LINE = 0.4;
/** 폰이 이보다 옆으로 기울었거나 이보다 위아래로 누웠으면 높이를 재지 않는다(도). 화면의 위아래가 실제 위아래와 달라지기 때문이다. */
const MAX_ROLL_FOR_LIFT = 30, MAX_LOOK_FOR_LIFT = 60;
/** 고개를 이보다 많이 돌리거나 기울이면 얼굴 점이 어긋나서 세로 인상을 재지 않는다(도). 표를 만들 때와 같은 선이다. */
const MAX_ANGLE_FOR_LOOK = 45;

/** scale은 세로 인상을 맞추는 눈금(표의 look). 주지 않으면 세로 인상은 재지 않는다. */
export function readSelfie(observation: Observation, scale: LookScale | null = null): SelfieReading | null {
  const face = observation.face;
  if (!face || !(face.box.width > 0) || !(face.box.height > 0) || !Number.isFinite(face.roll) || !Number.isFinite(face.yaw)) return null;
  const faceX = face.box.x + face.box.width / 2, faceY = face.box.y + face.box.height / 2;
  const { pitchDownDegrees: pitch, rollDegrees: roll, frameAspect } = observation;
  let lift: number | null = null;
  if (pitch != null && Number.isFinite(pitch) && Math.abs(pitch) <= MAX_LOOK_FOR_LIFT && (roll == null || Math.abs(roll) <= MAX_ROLL_FOR_LIFT)) {
    // 앞 카메라가 내려다보는 각도는 뒤 카메라의 반대다. 눈이 화면 아래쪽에 있으면 그만큼 더 아래에 있는 것이다.
    const half = FRONT_HALF_LONG_SIDE / Math.max(1, frameAspect);
    lift = -pitch + Math.atan((face.box.y + face.box.height * EYE_LINE - 0.5) * 2 * half) * 180 / Math.PI;
  }
  const fit = frameAspect > 0 && frameAspect < 1 ? COMPOSITION_ASPECT / frameAspect : 1;
  const light = face.light && Number.isFinite(face.light.face) && face.light.face >= 0 ? face.light.face : null;
  const lower = face.shape && Number.isFinite(face.shape.lower) && face.shape.lower > 0 ? face.shape.lower : null;
  const look = scale && lower != null && Math.abs(face.yaw) < MAX_ANGLE_FOR_LOOK && Math.abs(face.roll) < MAX_ANGLE_FOR_LOOK ? lookIndex({ ...(face.shape as LookShape), pitch: face.pitch }, scale) : null;
  return {
    faceHeight: face.box.height * fit, faceWidth: face.box.width, faceX, faceY: 0.5 + (faceY - 0.5) * fit, roll: face.roll, yaw: face.yaw, scale: fit, light, lower, look,
    pitch: usablePitch(face.pitch) ? face.pitch : null, lift, phoneRoll: roll != null && Number.isFinite(roll) ? Math.abs(roll) : null,
  };
}

/** 폰을 가로로 눕혀 들었는지. 화면이 세로로 고정돼 있어 얼굴이 옆으로 누워 보이고, 그런 셀카는 아직 기준이 없다. */
export const heldSideways = ({ rollDegrees }: Observation) => rollDegrees != null && Math.abs(rollDegrees) > 65;

/** 범위 밖으로 얼마나 나갔는지. 안에 있으면 0, 작은 쪽으로 나가면 음수. */
export const outside = (value: number, [small, , large]: Range) => value < small ? value - small : value > large ? value - large : 0;

const flipRange = ([small, middle, large]: Range): Range => [-large, -middle, -small];
/** 같은 자리를 좌우로 뒤집은 것. 얼굴을 반대쪽으로 돌리거나 기울여도 같은 자리로 본다. */
export function flipSpot(spot: SelfieSpot): SelfieSpot {
  const [small, middle, large] = spot.faceX;
  return { ...spot, faceX: [1 - large, 1 - middle, 1 - small], roll: flipRange(spot.roll), yaw: flipRange(spot.yaw) };
}

/** 거리를 견주는 단위. 이만큼 움직이는 것을 서로 비슷한 수고로 본다: 폰 높이 12도, 얼굴 크기 1.3배, 자리 화면의 20%, 기울기 25도, 돌리기 30도. */
const LIFT_STEP = 12, SIZE_STEP = 1.3, PLACE_STEP = 0.2, ROLL_STEP = 25, YAW_STEP = 30;
/**
 * 얼굴 자리는 폰을 살짝만 돌려도 바뀌니 가볍게 본다.
 * 얼굴 각도는 다른 것과 같은 무게로 본다: 기준 셀카 43장을 네 번씩 다시 재 보니 기울기와 돌림은 2~4도밖에 흔들리지 않았다(2026-12-26).
 * 가볍게 봤을 때는 폰을 기울여 찍은 기준 셀카처럼 들어도 눈높이 자리로 끌려갔다.
 */
const PLACE_WEIGHT = 0.5, ANGLE_WEIGHT = 1;
/**
 * 사진이 많은 자리가 끌어당기는 힘. 거리에서 PULL × ln(사진 수)를 빼 준다.
 * 13장 자리와 3장 자리 사이에서는 13장 쪽이 한 단위(폰 높이 12도)쯤 더 멀어도 그쪽으로 이끈다.
 * 그래서 폰을 눈보다 조금 낮게 든 사람은 "눈높이 살짝 위"로 올리게 하고, 훨씬 낮게 든 사람만 아래에서 찍는 셀카로 본다(예랑님 2026-12-26).
 */
const PULL = 0.7;

/**
 * 자리마다 따로 쓰는 폰 높이 범위(자리 id → 범위). 내 얼굴을 알려 준 사람은 그 얼굴에 맞게 구한 높이를 쓴다(selfie-setup.ts).
 * 없는 자리는 종류별 기본 높이(KIND_LIFT)를 쓴다.
 */
export type SelfieHeights = Record<string, Range>;
export const heightOf = (spot: SelfieSpot, heights: SelfieHeights | null = null): Range | null => KIND_LIFT[spot.kind] ? heights?.[spot.id] ?? KIND_LIFT[spot.kind] : null;

/** 지금 자세에서 그 자리까지 얼마나 움직여야 하는지. 작을수록 가깝다. height는 그 자리의 폰 높이 범위. */
export function spotGap(now: SelfieReading, spot: SelfieSpot, height: Range | null = KIND_LIFT[spot.kind]): number {
  const lift = height && now.lift != null ? Math.abs(outside(now.lift, height)) / LIFT_STEP : 0;
  const size = Math.abs(Math.log(now.faceHeight / nearest(now.faceHeight, spot.faceHeight))) / Math.log(SIZE_STEP);
  const place = Math.hypot(outside(now.faceX, spot.faceX), outside(now.faceY, spot.faceY)) / PLACE_STEP;
  return lift + size + PLACE_WEIGHT * place + ANGLE_WEIGHT * (Math.abs(outside(now.roll, spot.roll)) / ROLL_STEP + Math.abs(outside(now.yaw, spot.yaw)) / YAW_STEP);
}

/**
 * 이미 그 자리의 사진들처럼 들고 있다고 보는 거리. 그런 자리가 있으면 사진이 더 많은 다른 자리로 끌고 가지 않는다(일부러 그렇게 찍는 것으로 본다).
 * 지금 이끌고 있는 자리는 조금 벗어나도(KEEP) 그대로 둬서, 경계에서 자리가 왔다 갔다 하지 않게 한다.
 */
const INSIDE = 0.3, INSIDE_KEEP = 0.6;

/** gaps는 [그대로, 좌우로 뒤집었을 때]의 거리. flipped는 뒤집은 쪽이 더 가까운지. inside는 이미 그 자리처럼 들고 있는지. */
export type SpotChoice = { spot: SelfieSpot; flipped: boolean; inside: boolean; score: number; gaps: [number, number] };

/**
 * 고를 순서. 이미 그 자리처럼 들고 있는 자리가 먼저고(그런 자리가 여럿이면 지금 이끌고 있는 자리가 먼저), 그다음은 score(거리 - 사진 수가 끌어당기는 힘)가 작은 순서다.
 * 좌우를 뒤집은 쪽이 더 가까우면 그쪽을 쓴다. keepId는 지금 이끌고 있는 자리.
 */
export function rankSpots(now: SelfieReading, table: SelfieTable, keepId: string | null = null, heights: SelfieHeights | null = null): SpotChoice[] {
  return table.spots.map((spot, index) => {
    const height = heightOf(spot, heights);
    const straight = spotGap(now, spot, height), mirrored = spotGap(now, flipSpot(spot), height), gap = Math.min(straight, mirrored);
    return {
      spot, flipped: mirrored < straight, inside: gap <= (spot.id === keepId ? INSIDE_KEEP : INSIDE),
      score: gap - PULL * Math.log(Math.max(1, spot.count)), gaps: [straight, mirrored] as [number, number], index,
    };
  }).sort((a, b) => Number(b.inside) - Number(a.inside) || Number(b.inside && b.spot.id === keepId) - Number(a.inside && a.spot.id === keepId)
    || a.score - b.score || b.spot.count - a.spot.count || a.index - b.index)
    .map(({ index: _index, ...choice }) => choice);
}

export type SelfieInstruction = 'no-face' | 'sideways' | 'picking'
  | 'raise-phone' | 'lower-phone' | 'phone-closer' | 'phone-farther'
  | 'face-left' | 'face-right' | 'face-up' | 'face-down'
  | 'tilt-phone-more' | 'tilt-phone-less' | 'tilt-head-more' | 'tilt-head-less'
  | 'angle-up' | 'angle-down' | 'chin-down' | 'chin-up'
  | 'turn-more' | 'turn-less' | 'face-dark' | 'face-bright' | 'hold';
export type SelfieStrength = 'small' | 'large';
export type SelfieChoice = { instruction: SelfieInstruction; strength: SelfieStrength };

/** 무엇을 고치는 안내인지. 같은 것을 고치는 동안에는 느슨한 쪽 합격선을 쓴다. */
type Axis = 'lift' | 'size' | 'place' | 'lower' | 'roll' | 'yaw' | 'light';
const AXES: Partial<Record<SelfieInstruction, Axis>> = {
  'raise-phone': 'lift', 'lower-phone': 'lift', 'phone-closer': 'size', 'phone-farther': 'size',
  'face-left': 'place', 'face-right': 'place', 'face-up': 'place', 'face-down': 'place',
  'tilt-phone-more': 'roll', 'tilt-phone-less': 'roll', 'tilt-head-more': 'roll', 'tilt-head-less': 'roll',
  'angle-up': 'lower', 'angle-down': 'lower', 'chin-down': 'lower', 'chin-up': 'lower',
  'turn-more': 'yaw', 'turn-less': 'yaw', 'face-dark': 'light', 'face-bright': 'light',
};
/** 맞추기 어렵거나 값이 흔들리는 것. 한동안 말해도 그대로면 그만 말한다. */
const SOFT: Axis[] = ['lower', 'roll', 'yaw', 'light'];
export const selfieAxis = (instruction: SelfieInstruction): Axis | null => AXES[instruction] ?? null;

/**
 * 합격선. 말을 꺼내는 선(start)과 거두는 선(stop)을 따로 둬서 문장이 깜빡이지 않게 한다.
 * 얼굴 각도와 세로 인상은 기준 셀카의 각도와 비율을 정확히 따르게 하려고 조였다(예랑님 2026-12-26 "비율, 각도를 최대한 정확하게").
 * 같은 사진을 네 번 다시 재면 기울기·돌림은 2~4도, 세로 인상은 0.1쯤 흔들린다. 선은 그 세 배쯤이다. 움직이는 화면에서는 더 흔들릴 수 있어 폰에서 확인해야 한다.
 */
export type SelfieConfig = {
  /** 폰 높이(도). */
  liftStart: number; liftStop: number; liftLarge: number;
  /** 얼굴 크기(배). 1.15면 15% 넘게 크거나 작을 때 말한다. */
  sizeStart: number; sizeStop: number; sizeLarge: number;
  /** 얼굴 자리(화면 대비). */
  placeStart: number; placeStop: number;
  /** 얼굴 기울기와 돌린 정도(도). */
  rollStart: number; rollStop: number; yawStart: number; yawStop: number;
  /** 맞춰 갈 기울기가 이보다 크면 고개가 아니라 폰을 기울이라고 한다(도). 고개만으로는 그만큼 기울이기 어렵다. */
  phoneTilt: number;
  /** 폰이 이보다 옆으로 기울어 있으면 세우라는 말을 고개가 아니라 폰에 한다(도). 센서 값이 없으면 얼굴 기울기가 phoneTilt를 넘는지로 본다. */
  phoneTilted: number;
  /** 보이는 턱 쪽 길이 비율이 자리의 범위를 이만큼 넘게 벗어나야 말한다. 같은 사진을 뒤집어 재도 0.07까지 흔들린다. */
  lowerStart: number; lowerStop: number;
  /** 폰 높이 범위에 이만큼(도) 넘게 여유가 있으면 턱 대신 폰을 움직이라고 한다. */
  lowerRoom: number;
  /** 얼굴 밝기가 사진들의 범위를 이만큼 넘게 벗어나야 말한다(0~1). */
  lightStart: number; lightStop: number;
  /** 세로 인상이 자리의 범위를 이만큼 넘게 벗어나야 말한다(기준 사진들의 퍼진 정도가 단위). 내 얼굴을 알려 준 뒤에만 쓴다. */
  lookStart: number; lookStop: number;
  /**
   * 얼굴의 위아래 각도가 자리의 범위를 이만큼 넘게 벗어나야 말한다(도). 내 얼굴을 알려 주지 않은 사람에게 턱 쪽 비율 대신 쓴다.
   * 같은 사진을 좌우로 뒤집어 읽으면 얼굴마다 4도쯤(크게는 10도) 달라져서 넉넉히 둔다. 없으면 각도를 보지 않고 턱 쪽 비율을 본다.
   */
  pitchStart?: number; pitchStop?: number;
};

export const DEFAULT_SELFIE_CONFIG: SelfieConfig = {
  // 폰 높이는 범위 안으로 거의 들어올 때까지 이끈다. 딱 눈높이로 들면 "살짝 위"로 올리게 하려는 것이다(예랑님 2026-12-26).
  liftStart: 3, liftStop: 0.5, liftLarge: 18,
  sizeStart: 1.15, sizeStop: 1.08, sizeLarge: 1.5,
  placeStart: 0.06, placeStop: 0.035,
  rollStart: 10, rollStop: 5, yawStart: 12, yawStop: 6,
  phoneTilt: 40, phoneTilted: 20,
  lowerStart: 0.1, lowerStop: 0.05, lowerRoom: 3,
  lightStart: 0.08, lightStop: 0.04,
  lookStart: 0.45, lookStop: 0.25,
  pitchStart: 7, pitchStop: 4,
};

/**
 * 고른 자리에 맞추려면 지금 무엇을 고쳐야 하는지 하나만 고른다.
 * 순서: 폰 높이 → 거리 → 얼굴 자리 → 턱 쪽 비율 → 기울기 → 돌리기 → 밝기. 큰 것부터 맞춰야 작은 것이 따라온다.
 * saying은 지금 화면에 떠 있는 안내. soft가 false면 턱 쪽 비율, 얼굴 각도, 밝기는 보지 않는다. faceLight는 표에 적힌 얼굴 밝기 범위.
 * height는 이 자리의 폰 높이 범위다. personal이면 그 높이가 이 사람 얼굴에 맞춰 구한 것이라, 세로 인상으로 턱만 다듬는다
 * (폰 높이는 이미 그 얼굴이 기준처럼 찍히는 곳이므로 폰을 더 움직이라고 하지 않는다).
 * personal이 아니면 얼굴의 위아래 각도를 자리의 범위와 견주고(폰을 더 움직일 여유가 있으면 폰을, 없으면 턱을), 각도를 못 쟀을 때만 턱 쪽 비율을 본다.
 */
/**
 * 내 얼굴을 알려 준 사람의 위아래 각도가 자리의 범위에서 얼마나 벗어났는지(도). 볼 수 없거나 보지 않을 때는 null.
 * lookOff는 세로 인상이 범위에서 벗어난 정도다. 턱을 당기면 각도와 세로 인상이 함께 커지므로,
 * 세로 인상을 범위 밖으로 더 밀어내는 쪽으로는 보지 않는다(둘이 반대로 말하면 끝이 나지 않는다).
 */
function personalPitchOff(now: SelfieReading, spot: SelfieSpot, lookOff: number): number | null {
  if (!spot.pitch || now.pitch == null) return null;
  const off = outside(now.pitch, spot.pitch);
  return off === 0 || (off < 0 ? lookOff <= 0 : lookOff >= 0) ? off : null;
}

export function chooseSelfieInstruction(
  now: SelfieReading, spot: SelfieSpot, saying: SelfieInstruction | null = null,
  config: SelfieConfig = DEFAULT_SELFIE_CONFIG, soft = true, faceLight: Range | null = null,
  height: Range | null = KIND_LIFT[spot.kind], personal = false,
): SelfieChoice {
  const said = saying ? selfieAxis(saying) : null;
  const line = (axis: Axis, start: number, stop: number) => said === axis ? stop : start;

  if (height && now.lift != null) {
    const off = outside(now.lift, height);
    if (Math.abs(off) > line('lift', config.liftStart, config.liftStop)) {
      return { instruction: off < 0 ? 'raise-phone' : 'lower-phone', strength: Math.abs(off) > config.liftLarge ? 'large' : 'small' };
    }
  }

  const ratio = now.faceHeight / nearest(now.faceHeight, spot.faceHeight);
  const stretch = Math.max(ratio, 1 / ratio);
  if (stretch > line('size', config.sizeStart, config.sizeStop)) {
    return { instruction: ratio > 1 ? 'phone-farther' : 'phone-closer', strength: stretch > config.sizeLarge ? 'large' : 'small' };
  }

  const dx = outside(now.faceX, spot.faceX), dy = outside(now.faceY, spot.faceY);
  if (Math.max(Math.abs(dx), Math.abs(dy)) > line('place', config.placeStart, config.placeStop)) {
    // 얼굴이 범위보다 오른쪽에 있으면(dx > 0) 왼쪽으로 옮기라고 한다.
    if (Math.abs(dx) >= Math.abs(dy)) return { instruction: dx > 0 ? 'face-left' : 'face-right', strength: 'small' };
    return { instruction: dy > 0 ? 'face-up' : 'face-down', strength: 'small' };
  }

  if (soft) {
    if (personal && spot.look && now.look != null) {
      const off = outside(now.look, spot.look);
      // 세로 인상이 범위보다 작으면 아래에서 찍힌 모습(턱이 길고 넓게)이다. 턱을 당기면 위에서 찍힌 모습에 가까워진다.
      if (Math.abs(off) > line('lower', config.lookStart, config.lookStop)) return { instruction: off < 0 ? 'chin-down' : 'chin-up', strength: 'small' };
      // 내 얼굴에 맞춘 높이에서도 얼굴의 위아래 각도가 기준 사진들과 크게 다르면 턱으로 맞춘다(폰은 이미 내 높이에 있다).
      const tilt = config.pitchStart != null ? personalPitchOff(now, spot, off) : null;
      if (tilt != null && Math.abs(tilt) > line('lower', config.pitchStart!, config.pitchStop ?? config.pitchStart! / 2)) return { instruction: tilt < 0 ? 'chin-down' : 'chin-up', strength: 'small' };
    } else if (spot.pitch && now.pitch != null && config.pitchStart != null) {
      // 기준 사진들과 같은 각도로 얼굴이 찍히는지를 바로 견준다. 각도가 범위보다 작으면 카메라가 얼굴을 기준보다 아래에서 보는 것이다.
      const off = outside(now.pitch, spot.pitch);
      if (Math.abs(off) > line('lower', config.pitchStart, config.pitchStop ?? config.pitchStart / 2)) {
        const room = height && now.lift != null ? (off < 0 ? height[2] - now.lift : now.lift - height[0]) : 0;
        const byPhone = room > config.lowerRoom;
        return { instruction: off < 0 ? (byPhone ? 'angle-up' : 'chin-down') : (byPhone ? 'angle-down' : 'chin-up'), strength: 'small' };
      }
    } else if (spot.lower && now.lower != null) {
      const off = outside(now.lower, spot.lower);
      if (Math.abs(off) > line('lower', config.lowerStart, config.lowerStop)) {
        // 턱이 길어 보이면 폰이 얼굴보다 낮게 보는 것이다. 폰을 더 올릴 여유가 있으면 폰을, 없으면 턱을 움직이게 한다.
        const room = height && now.lift != null ? (off > 0 ? height[2] - now.lift : now.lift - height[0]) : 0;
        const byPhone = room > config.lowerRoom;
        return { instruction: off > 0 ? (byPhone ? 'angle-up' : 'chin-down') : (byPhone ? 'angle-down' : 'chin-up'), strength: 'small' };
      }
    }
    const roll = outside(now.roll, spot.roll);
    if (Math.abs(roll) > line('roll', config.rollStart, config.rollStop)) {
      // 범위 쪽이 지금보다 더 기운 쪽이면 "더", 덜 기운 쪽이면 "덜".
      const more = Math.abs(now.roll - roll) > Math.abs(now.roll);
      const byPhone = more ? Math.abs(now.roll - roll) >= config.phoneTilt
        : now.phoneRoll != null ? now.phoneRoll >= config.phoneTilted : Math.abs(now.roll) >= config.phoneTilt;
      return { instruction: byPhone ? (more ? 'tilt-phone-more' : 'tilt-phone-less') : (more ? 'tilt-head-more' : 'tilt-head-less'), strength: 'small' };
    }
    const yaw = outside(now.yaw, spot.yaw);
    if (Math.abs(yaw) > line('yaw', config.yawStart, config.yawStop)) {
      return { instruction: Math.abs(now.yaw - yaw) > Math.abs(now.yaw) ? 'turn-more' : 'turn-less', strength: 'small' };
    }
    if (faceLight && now.light != null) {
      const light = now.light < faceLight[0] ? now.light - faceLight[0] : now.light > faceLight[2] ? now.light - faceLight[2] : 0;
      if (Math.abs(light) > line('light', config.lightStart, config.lightStop)) return { instruction: light < 0 ? 'face-dark' : 'face-bright', strength: 'small' };
    }
  }
  return { instruction: 'hold', strength: 'small' };
}

/** 이 점수부터 OK(초록불)다. 예랑님이 든 예(95% 이상 부합)를 그대로 쓴다. 폰에서 써 보고 다시 맞춘다. */
export const SCORE_OK = 95;
/** 가장 많이 벗어난 것 하나가 말을 꺼내는 선에 딱 걸렸을 때 깎이는 점수. 그래서 그때 점수가 SCORE_OK가 된다. */
const SCORE_STEP = 100 - SCORE_OK;
/** 밝기는 바꿀 수 없는 곳도 있어서 절반만 본다. */
const LIGHT_SCORE_WEIGHT = 0.5;

/**
 * 점수를 깎는 몫. 고칠 것마다 그 자리 사진들의 한가운데에서 얼마나 떨어졌는지를 잰다.
 * 한가운데면 0, 사진들의 범위 끝을 지나 "말을 꺼내는 선"에 닿으면 1이다. 그래서 모두 1 이하면 고칠 것이 없는 것이다.
 */
export type SelfieScoreParts = { lift: number; size: number; place: number; chin: number; roll: number; yaw: number; light: number };

/** 한가운데에서 떨어진 거리 ÷ (그쪽 범위 끝까지의 거리 + 말을 꺼내는 선). */
const away = (value: number, [small, middle, large]: Range, start: number) => Math.abs(value - middle) / ((value < middle ? middle - small : large - middle) + start);

/** 인자는 chooseSelfieInstruction과 같다. soft가 false면 턱(세로 인상), 기울기, 돌림, 밝기는 0이다. */
export function selfieScoreParts(
  now: SelfieReading, spot: SelfieSpot, config: SelfieConfig = DEFAULT_SELFIE_CONFIG, soft = true, faceLight: Range | null = null,
  height: Range | null = KIND_LIFT[spot.kind], personal = false,
): SelfieScoreParts {
  // 크기는 배수로 견준다(로그).
  const logs = (range: Range): Range => [Math.log(range[0]), Math.log(range[1]), Math.log(range[2])];
  return {
    lift: height && now.lift != null ? away(now.lift, height, config.liftStart) : 0,
    size: away(Math.log(now.faceHeight), logs(spot.faceHeight), Math.log(config.sizeStart)),
    place: Math.max(away(now.faceX, spot.faceX, config.placeStart), away(now.faceY, spot.faceY, config.placeStart)),
    chin: !soft ? 0 : personal && spot.look && now.look != null
      ? Math.max(away(now.look, spot.look, config.lookStart), config.pitchStart != null && personalPitchOff(now, spot, outside(now.look, spot.look)) != null ? away(now.pitch!, spot.pitch!, config.pitchStart) : 0)
      : spot.pitch && now.pitch != null && config.pitchStart != null ? away(now.pitch, spot.pitch, config.pitchStart)
      : spot.lower && now.lower != null ? away(now.lower, spot.lower, config.lowerStart) : 0,
    roll: soft ? away(now.roll, spot.roll, config.rollStart) : 0,
    yaw: soft ? away(now.yaw, spot.yaw, config.yawStart) : 0,
    light: soft && faceLight && now.light != null ? away(now.light, faceLight, config.lightStart) : 0,
  };
}

/**
 * 기준에 얼마나 가까운지(0~100). 얼굴 점수가 아니라 "이 자리의 기준 셀카들처럼 찍히고 있는가"다.
 * 가장 많이 벗어난 것 하나로 정한다: 모두 사진들의 한가운데면 100, 가장 벗어난 것이 말을 꺼내는 선에 닿으면 SCORE_OK(95), 그 두 배면 90이다.
 * 그래서 SCORE_OK 이상이면 고칠 것이 하나도 없는 것이고, 그 위에서는 기준 셀카들의 한가운데에 가까울수록 오른다.
 */
export function selfieScore(
  now: SelfieReading, spot: SelfieSpot, config: SelfieConfig = DEFAULT_SELFIE_CONFIG, soft = true, faceLight: Range | null = null,
  height: Range | null = KIND_LIFT[spot.kind], personal = false,
): number {
  const { lift, size, place, chin, roll, yaw, light } = selfieScoreParts(now, spot, config, soft, faceLight, height, personal);
  const worst = Math.max(lift, size, place, chin, roll, yaw, LIGHT_SCORE_WEIGHT * light), score = Math.round(100 - SCORE_STEP * worst);
  // 선을 조금이라도 넘었으면 반올림으로 OK 선에 올라가지 않게 한다: OK 선 이상이면 말을 꺼낼 것이 하나도 없다는 뜻이어야 한다.
  return Math.max(0, Math.min(100, worst > 1 ? Math.min(score, SCORE_OK - 1) : score));
}

/** 화면에 그릴 목표 얼굴 틀(실제 화면 기준 0~1). 자리의 범위 안에서 지금과 가장 가까운 크기와 위치다. */
export function selfieTarget(now: SelfieReading, spot: SelfieSpot): NormalizedBox {
  const height = nearest(now.faceHeight, spot.faceHeight), width = height * now.faceWidth / now.faceHeight;
  const x = nearest(now.faceX, spot.faceX), y = nearest(now.faceY, spot.faceY);
  return { x: x - width / 2, y: 0.5 + (y - height / 2 - 0.5) / now.scale, width, height: height / now.scale };
}

export type SelfieOutput = SelfieChoice & {
  /** 초록불. */
  ready: boolean;
  /** 지금 이끄는 자리. 아직 못 골랐으면 null. 좌우를 뒤집어 쓰고 있으면 뒤집은 값이 들어 있다. */
  spot: SelfieSpot | null;
  /** 목표 얼굴 틀(0~1). 얼굴이 안 보이거나 자리를 못 골랐으면 null. */
  target: NormalizedBox | null;
  /** 떨림을 고르게 편 뒤의 값. 개발용 화면에서 본다. */
  reading: SelfieReading | null;
  /** 기준에 얼마나 가까운지(0~100). 초록불이면 SCORE_OK 이상, 아니면 그 아래다. 자리를 못 골랐으면 null. */
  score: number | null;
  /** 지금 자리의 폰 높이가 이 사람 얼굴에 맞춰 구한 것인지. */
  personal: boolean;
};

export type SelfieSession = {
  update(observation: Observation, nowMs: number): SelfieOutput; reset(): void;
  /** 내 얼굴에 맞춘 폰 높이를 넣거나(null이면 뺀다) 바꾼다. 고른 자리는 처음부터 다시 고른다. */
  setHeights(heights: SelfieHeights | null): void;
};

/** 처음 고르기 전에 지켜보는 시간, 다른 자리로 갈아타기 전에 지켜보는 시간, 얼굴이 사라진 뒤 처음부터 다시 고르기까지의 시간. */
const FIRST_PICK_MS = 500, SWITCH_MS = 1500, GONE_RESET_MS = 3000;
/** 이미 다른 자리의 사진들처럼 들고 있으면 더 빨리 갈아탄다. 자세를 확 바꿨는데 옛 자리의 안내가 오래 남지 않게 한다. */
const SWITCH_INSIDE_MS = 600;
/** 다른 자리가 이만큼 뚜렷이 더 가까울 때만 갈아탄다. 안내를 따라 움직이는 도중에 목표가 바뀌지 않게 한다. */
const SWITCH_MARGIN = 0.3;
/** 같은 자리의 좌우도 반대쪽이 이만큼 더 가까워야 바꾼다. 얼굴이 한가운데 있을 때 왼쪽·오른쪽 안내가 번갈아 뜨지 않게 한다. */
const FLIP_MARGIN = 0.15;
/**
 * 밝기 안내를 이어서 이만큼 말해도 그대로면 그만 말한다. 빛은 바꿀 수 없는 곳도 있다.
 * 얼굴 각도(위아래, 기울기, 돌림)는 그만두지 않는다: 기준 셀카와 각도가 다른데 초록불을 주면 OK가 뜻이 없어진다.
 */
const LIGHT_GIVE_UP_MS = 8000;
/** 장면이 이만큼 끊기면 이어진 촬영으로 보지 않는다. */
const FRAME_GAP_MS = 1500;

const KEYS = ['faceHeight', 'faceWidth', 'faceX', 'faceY', 'roll', 'yaw'] as const;
const blend = (before: number | null, now: number | null, weight: number) => now == null ? null : before == null ? now : before + (now - before) * weight;

/** 촬영 한 번 동안 이어지는 셀카 안내. */
export function createSelfieSession(
  table: SelfieTable, config: SelfieConfig = DEFAULT_SELFIE_CONFIG, timing: SessionTiming = DEFAULT_SESSION_TIMING,
  initialHeights: SelfieHeights | null = null,
): SelfieSession {
  let heights = initialHeights;
  let smoothed: SelfieReading | null = null;
  let lastUpdateMs: number | null = null, lastSeenMs: number | null = null, seenSinceMs: number | null = null;
  let pick: { id: string; flipped: boolean } | null = null;
  let rival: { id: string; sinceMs: number } | null = null;
  let displayed: SelfieChoice | null = null;
  let candidate: string | null = null, candidateSinceMs = 0;
  let holdSinceMs: number | null = null;
  let lightSinceMs: number | null = null, lightWaived = false;

  function reset() {
    smoothed = null; lastUpdateMs = null; lastSeenMs = null; seenSinceMs = null; pick = null; rival = null;
    displayed = null; candidate = null; holdSinceMs = null; lightSinceMs = null; lightWaived = false;
  }

  function smooth(now: SelfieReading, elapsedMs: number): SelfieReading {
    if (!smoothed) return now;
    // 각도는 더 많이 흔들려서 두 배 길게 편다.
    const weight = 1 - Math.exp(-elapsedMs / Math.max(1, timing.smoothingMs)), slow = 1 - Math.exp(-elapsedMs / Math.max(1, timing.smoothingMs * 2));
    const next = { ...now };
    for (const key of KEYS) next[key] = smoothed[key] + (now[key] - smoothed[key]) * (key === 'roll' || key === 'yaw' ? slow : weight);
    next.lift = blend(smoothed.lift, now.lift, weight); next.phoneRoll = blend(smoothed.phoneRoll, now.phoneRoll, weight); next.light = blend(smoothed.light, now.light, slow); next.lower = blend(smoothed.lower, now.lower, slow);
    next.look = blend(smoothed.look, now.look, slow); next.pitch = blend(smoothed.pitch ?? null, now.pitch ?? null, slow);
    return next;
  }

  /** 지금 이끄는 자리. 좌우는 가까운 쪽을 따르고, 자세가 바뀌어 다른 자리가 계속 더 가까우면 갈아탄다. */
  function choose(now: SelfieReading, nowMs: number): SelfieSpot | null {
    const ranked = rankSpots(now, table, pick?.id ?? null, heights);
    const best = ranked[0];
    if (!best) return null;
    const take = (choice: SpotChoice) => {
      pick = { id: choice.spot.id, flipped: choice.flipped }; rival = null; lightSinceMs = null; lightWaived = false;
      return choice.flipped ? flipSpot(choice.spot) : choice.spot;
    };
    if (!pick) return seenSinceMs == null || nowMs - seenSinceMs < FIRST_PICK_MS ? null : take(best);
    const current = ranked.find((item) => item.spot.id === pick!.id);
    if (!current) return take(best);
    const better = best.inside !== current.inside ? best.inside : best.score + SWITCH_MARGIN < current.score;
    if (best.spot.id !== current.spot.id && better) {
      if (rival?.id !== best.spot.id) rival = { id: best.spot.id, sinceMs: nowMs };
      else if (nowMs - rival.sinceMs >= (best.inside ? SWITCH_INSIDE_MS : SWITCH_MS)) return take(best);
    } else rival = null;
    const [straight, mirrored] = current.gaps;
    if (pick.flipped ? straight + FLIP_MARGIN < mirrored : mirrored + FLIP_MARGIN < straight) pick.flipped = !pick.flipped;
    return pick.flipped ? flipSpot(current.spot) : current.spot;
  }

  function update(observation: Observation, nowMs: number): SelfieOutput {
    if (lastUpdateMs != null && (nowMs < lastUpdateMs || nowMs - lastUpdateMs > FRAME_GAP_MS)) reset();
    const elapsed = lastUpdateMs == null ? 0 : nowMs - lastUpdateMs;
    lastUpdateMs = nowMs;

    const raw = heldSideways(observation) ? null : readSelfie(observation, table.look ?? null);
    if (!raw) {
      const gone = lastSeenMs == null ? Infinity : nowMs - lastSeenMs;
      if (gone >= GONE_RESET_MS) { pick = null; rival = null; lightWaived = false; lightSinceMs = null; }
      seenSinceMs = null;
      // 얼굴을 잠깐 놓친 것이면 직전 안내를 그대로 둔다.
      if (gone < timing.lostGraceMs && displayed) return { ...displayed, ready: false, spot: null, target: null, reading: smoothed, score: null, personal: false };
      smoothed = null; displayed = { instruction: heldSideways(observation) ? 'sideways' : 'no-face', strength: 'small' }; candidate = null; holdSinceMs = null;
      return { ...displayed, ready: false, spot: null, target: null, reading: null, score: null, personal: false };
    }
    if (seenSinceMs == null) seenSinceMs = nowMs;
    lastSeenMs = nowMs;
    smoothed = smooth(raw, elapsed);

    const spot = choose(smoothed, nowMs);
    if (!spot) {
      displayed = { instruction: 'picking', strength: 'small' }; candidate = null; holdSinceMs = null;
      return { ...displayed, ready: false, spot: null, target: null, reading: smoothed, score: null, personal: false };
    }

    const height = heightOf(spot, heights), personal = heights?.[spot.id] != null;
    const saying = displayed && selfieAxis(displayed.instruction) ? displayed.instruction : null;
    let wanted = chooseSelfieInstruction(smoothed, spot, saying, config, true, lightWaived ? null : table.faceLight, height, personal);
    const axis = selfieAxis(wanted.instruction);
    if (axis === 'light') {
      if (lightSinceMs == null) lightSinceMs = nowMs;
      else if (nowMs - lightSinceMs >= LIGHT_GIVE_UP_MS) { lightWaived = true; wanted = chooseSelfieInstruction(smoothed, spot, saying, config, true, null, height, personal); }
    } else {
      lightSinceMs = null;
      // 폰을 옮기라는 말이 나왔으면 빛도 달라졌을 수 있으니 밝기를 다시 본다.
      if (axis != null && !SOFT.includes(axis)) lightWaived = false;
    }

    // 새 안내는 잠깐 이어져야 바꾼다. 다 맞아서 거두는 것은 더 빨리 한다.
    if (!displayed || selfieAxis(displayed.instruction) == null && displayed.instruction !== 'hold') { displayed = wanted; candidate = null; }
    else if (wanted.instruction === displayed.instruction && wanted.strength === displayed.strength) candidate = null;
    else {
      // "조금"과 "훨씬" 사이를 오가는 것도 문장이 바뀌는 것이라 똑같이 잠깐 기다린다.
      const key = `${wanted.instruction}:${wanted.strength}`;
      if (candidate !== key) { candidate = key; candidateSinceMs = nowMs; }
      const wait = wanted.instruction === 'hold' ? timing.releaseDelayMs : timing.switchDelayMs;
      if (nowMs - candidateSinceMs >= wait) { displayed = wanted; candidate = null; }
    }

    if (displayed.instruction === 'hold') { if (holdSinceMs == null) holdSinceMs = nowMs; } else holdSinceMs = null;
    const ready = holdSinceMs != null && nowMs - holdSinceMs >= timing.readyDelayMs;
    // 점수와 초록불이 서로 다른 말을 하지 않게 맞춘다: 초록불이면 OK 선 이상, 아니면 그 아래.
    const raw100 = selfieScore(smoothed, spot, config, true, lightWaived ? null : table.faceLight, height, personal);
    const score = ready ? Math.max(SCORE_OK, raw100) : Math.min(SCORE_OK - 1, raw100);
    return { ...displayed, ready, spot, target: selfieTarget(smoothed, spot), reading: smoothed, score, personal };
  }

  return { update, reset, setHeights(next) { heights = next; pick = null; rival = null; lightSinceMs = null; lightWaived = false; } };
}
