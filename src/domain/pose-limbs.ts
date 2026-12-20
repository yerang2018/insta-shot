import type { NormalizedPoint, PoseJoint } from './pose-comparison.ts';
import { confidentPoint, MIN_LANDMARK_CONFIDENCE } from './recipe.ts';

/**
 * 포즈 비교: 관절의 "위치"가 아니라 팔다리가 뻗은 "방향(각도)"을 비교한다.
 * 위치로 비교하면 팔을 번쩍 든 자세와 내린 자세가 90점 넘게 닮았다고 나온다(점 13개 중 4개만 달라서).
 * 방향으로 비교하면 키나 체형, 사람 크기, 서 있는 자리가 달라도 자세만 본다.
 */

type Landmarks = Partial<Record<PoseJoint, NormalizedPoint>>;

const SEGMENTS = {
  leftUpperArm: ['leftShoulder', 'leftElbow'],
  leftForearm: ['leftElbow', 'leftWrist'],
  rightUpperArm: ['rightShoulder', 'rightElbow'],
  rightForearm: ['rightElbow', 'rightWrist'],
  leftThigh: ['leftHip', 'leftKnee'],
  leftShin: ['leftKnee', 'leftAnkle'],
  rightThigh: ['rightHip', 'rightKnee'],
  rightShin: ['rightKnee', 'rightAnkle'],
} as const satisfies Record<string, readonly [PoseJoint, PoseJoint]>;

/** 비교하는 부위. torso는 몸통이 기운 정도, head는 고개가 기운 정도다. */
export type LimbName = keyof typeof SEGMENTS | 'torso' | 'head';

export const LIMB_NAMES: LimbName[] = [...(Object.keys(SEGMENTS) as (keyof typeof SEGMENTS)[]), 'torso', 'head'];

/**
 * 레퍼런스처럼 되려면 그 부위를 어떻게 해야 하는지.
 * raise/lower: 팔다리를 올리거나 내린다.
 * out/in: 팔다리를 몸 바깥쪽으로 벌리거나 몸 쪽으로 모은다.
 * lean-left/lean-right: 몸이나 고개를 화면 왼쪽이나 오른쪽으로 기울인다.
 * turn-front/turn-back: 몸을 카메라 쪽으로, 또는 뒤로 돌린다.
 * match: 어느 쪽으로 움직일지 말하기 애매한 차이(옆모습 등).
 */
export type LimbAdjustment = 'raise' | 'lower' | 'out' | 'in' | 'lean-left' | 'lean-right' | 'turn-front' | 'turn-back' | 'match';

export type ScreenSide = 'left' | 'right';

export type LimbFocus = {
  /** 어느 부위인지. */
  limb: LimbName;
  /** 그 부위가 몇 도나 다른지(0~180). */
  differenceDegrees: number;
  /** 레퍼런스처럼 되려면 그 부위를 어떻게 해야 하는지. */
  adjustment: LimbAdjustment;
  /**
   * 찍히는 사람이 느끼는 자기 왼쪽과 오른쪽. 문장은 찍히는 사람에게 소리 내어 읽어 주므로 이 값으로 말한다.
   * 팔다리는 그 팔다리가 어느 쪽인지, 몸통과 고개는 어느 쪽으로 기울여야 하는지다. 옆모습이라 가릴 수 없으면 null.
   * 애플 Vision의 관절 이름표는 앞모습과 뒷모습 모두에서 찍히는 사람 기준이다(2026-12-20 실제 사진으로 확인).
   */
  side: ScreenSide | null;
  /** 지금 화면에서 그 팔다리가 사람의 왼쪽에 보이는지 오른쪽에 보이는지. 몸통과 고개, 옆모습은 null. */
  screenSide: ScreenSide | null;
};

export type LimbComparison =
  | { status: 'insufficient-data'; comparedLimbs: number }
  | {
    status: 'compared';
    /** 포즈가 닮은 정도(0~100). */
    score: number;
    comparedLimbs: number;
    meanDegrees: number;
    /** 가장 많이 다른 부위. */
    worst: LimbFocus;
    /** 비교한 모든 부위. 안내 중인 부위가 아직 덜 맞았는지 확인할 때 쓴다. */
    limbs: LimbFocus[];
  };

const MIN_COMPARABLE_LIMBS = 3;
/**
 * 부위가 화면에서 이보다 짧게 보이면(사진 높이의 2%) 비교하지 않는다.
 * 팔이 카메라 쪽을 향하면 아주 짧게 찍히는데, 그때는 방향이 조금만 떨려도 크게 달라 보이기 때문이다.
 */
const MIN_SEGMENT_LENGTH = 0.02;
/** 이 각도 이상 다르면 "완전히 다르다"로 치고 더 깎지 않는다. */
const FULL_MISMATCH_DEGREES = 90;
/**
 * 팔의 위아래 차이가 이보다 작으면(방향의 세로 성분, 0~2) "올려요/내려요"라고 말하지 않는다.
 * 위아래는 비슷한데 옆으로만 다른 팔에 "올려요"라고 하면 틀린 안내가 되기 때문이다.
 */
const CLEAR_LIFT = 0.25;
/** 다리는 원근 때문에 위아래가 덜 정확해서, 팔보다 크게 달라야 "들어요/내려요"라고 말한다. */
const CLEAR_LEG_LIFT = 0.35;
/** 위아래 차이가 옆 차이의 이 비율보다 작으면 "벌려요/모아요"라고 말한다. */
const LIFT_OVER_SIDE = 0.6;
/** 고개는 코 하나로 재서, 기울이지 않고 얼굴만 돌려도 각도가 크게 바뀐다. 그래서 차이를 줄여서 본다. */
const HEAD_WEIGHT = 0.7;
/** 옆모습에서는 뒤쪽 팔다리가 몸에 가려 자리가 흔들린다. 그래서 이때도 차이를 줄여서 본다. */
const PROFILE_WEIGHT = 0.7;
/** 양쪽 어깨의 가로 간격이 이보다 넓어야(사진 높이 대비) 앞모습인지 뒷모습인지 말한다. */
const CLEAR_FACING_GAP = 0.07;
/** 앞뒤가 반대일 때 매기는 차이(도). */
const TURN_DEGREES = 90;
/** 양쪽 어깨(또는 골반)의 가로 간격이 이보다 좁으면 옆모습으로 보고 왼쪽 오른쪽을 말하지 않는다. */
const MIN_SIDE_GAP = 0.01;

/** 왼쪽 오른쪽을 가릴 때 견줄 관절. 앞에 있는 것부터 쓴다. 팔은 어깨, 다리는 골반이 가장 덜 움직인다. */
const SIDE_ANCHORS = {
  arm: [['leftShoulder', 'rightShoulder'], ['leftElbow', 'rightElbow'], ['leftWrist', 'rightWrist']],
  leg: [['leftHip', 'rightHip'], ['leftKnee', 'rightKnee'], ['leftAnkle', 'rightAnkle']],
} as const satisfies Record<string, readonly (readonly [PoseJoint, PoseJoint])[]>;

type Vector = { x: number; y: number };

function midpoint(a: NormalizedPoint, b: NormalizedPoint): Vector {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function segment(landmarks: Landmarks, limb: LimbName, minConfidence: number): [Vector, Vector] | null {
  const get = (joint: PoseJoint) => {
    const point = landmarks[joint];
    return confidentPoint(point, minConfidence) ? point : null;
  };
  if (limb === 'torso' || limb === 'head') {
    const leftShoulder = get('leftShoulder');
    const rightShoulder = get('rightShoulder');
    if (!leftShoulder || !rightShoulder) return null;
    const shoulders = midpoint(leftShoulder, rightShoulder);
    if (limb === 'head') {
      const nose = get('nose');
      return nose ? [shoulders, nose] : null;
    }
    const leftHip = get('leftHip');
    const rightHip = get('rightHip');
    return leftHip && rightHip ? [midpoint(leftHip, rightHip), shoulders] : null;
  }
  const [startName, endName] = SEGMENTS[limb];
  const start = get(startName);
  const end = get(endName);
  return start && end ? [start, end] : null;
}

/** 화면에서 그 부위를 선으로 강조할 때 쓰는 시작점과 끝점. 또렷하게 안 보이면 null. */
export function limbLine(landmarks: Landmarks, limb: LimbName): [Vector, Vector] | null {
  return segment(landmarks, limb, MIN_LANDMARK_CONFIDENCE);
}

/** 부위가 뻗은 방향(도). 가로 좌표에 사진 비율을 곱해 세로와 같은 단위로 맞춘다. */
function direction(points: [Vector, Vector], aspect: number): number | null {
  const dx = (points[1].x - points[0].x) * aspect;
  const dy = points[1].y - points[0].y;
  if (Math.hypot(dx, dy) < MIN_SEGMENT_LENGTH) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function angleBetween(a: number, b: number): number {
  const difference = Math.abs(a - b) % 360;
  return difference > 180 ? 360 - difference : difference;
}

/** 화면에서 위쪽을 향할수록 큰 값(-1~1). 화면 좌표는 아래로 갈수록 y가 커져서 부호를 뒤집는다. */
function upward(angleDegrees: number): number {
  return -Math.sin((angleDegrees * Math.PI) / 180);
}

/** 화면에서 오른쪽을 향할수록 큰 값(-1~1). */
function rightward(angleDegrees: number): number {
  return Math.cos((angleDegrees * Math.PI) / 180);
}

function isArm(limb: LimbName): boolean {
  return limb.endsWith('UpperArm') || limb.endsWith('Forearm');
}

/** 양수면 앞모습, 음수면 뒷모습. 앞을 보면 찍히는 사람의 왼쪽 어깨가 화면 오른쪽에 있다. 어깨가 안 보이면 null. */
function facingGap(landmarks: Landmarks, aspect: number, minConfidence: number): number | null {
  const { leftShoulder, rightShoulder } = landmarks;
  if (!confidentPoint(leftShoulder, minConfidence) || !confidentPoint(rightShoulder, minConfidence)) return null;
  return (leftShoulder.x - rightShoulder.x) * aspect;
}

function adjustmentFor(limb: LimbName, referenceAngle: number, currentAngle: number, screenSide: ScreenSide | null): LimbAdjustment {
  if (limb === 'torso' || limb === 'head') {
    return rightward(referenceAngle) > rightward(currentAngle) ? 'lean-right' : 'lean-left';
  }
  const lift = upward(referenceAngle) - upward(currentAngle);
  const toRight = rightward(referenceAngle) - rightward(currentAngle);
  if (Math.abs(lift) >= (isArm(limb) ? CLEAR_LIFT : CLEAR_LEG_LIFT) && Math.abs(lift) >= Math.abs(toRight) * LIFT_OVER_SIDE) {
    return lift > 0 ? 'raise' : 'lower';
  }
  if (screenSide == null || Math.abs(toRight) < CLEAR_LIFT) return 'match';
  return (toRight > 0) === (screenSide === 'right') ? 'out' : 'in';
}

/** 지금 화면에서 그 팔다리가 사람의 어느 쪽에 보이는지. 관절 이름표(왼쪽/오른쪽)가 아니라 실제 위치로 정한다. */
function screenSideOf(current: Landmarks, limb: LimbName, minConfidence: number): ScreenSide | null {
  if (limb === 'torso' || limb === 'head') return null;
  const ownIsLeft = limb.startsWith('left');
  for (const [left, right] of SIDE_ANCHORS[isArm(limb) ? 'arm' : 'leg']) {
    const leftPoint = current[left];
    const rightPoint = current[right];
    if (!confidentPoint(leftPoint, minConfidence) || !confidentPoint(rightPoint, minConfidence)) continue;
    const gap = ownIsLeft ? leftPoint.x - rightPoint.x : rightPoint.x - leftPoint.x;
    if (Math.abs(gap) < MIN_SIDE_GAP) return null;
    return gap < 0 ? 'left' : 'right';
  }
  return null;
}

/** 가장 먼저 고칠 부위. 앞뒤가 반대면 팔다리보다 돌아서는 것이 먼저다. */
export function worstLimb(limbs: readonly LimbFocus[]): LimbFocus | null {
  const turn = limbs.find((item) => item.adjustment === 'turn-front' || item.adjustment === 'turn-back');
  return turn ?? limbs.reduce<LimbFocus | null>((worst, item) => (worst && worst.differenceDegrees >= item.differenceDegrees ? worst : item), null);
}

export function compareLimbs(
  reference: Landmarks,
  current: Landmarks,
  aspect: number,
  minConfidence = MIN_LANDMARK_CONFIDENCE,
): LimbComparison {
  const differences: LimbFocus[] = [];
  const facing = facingGap(current, aspect, minConfidence);
  const referenceFacing = facingGap(reference, aspect, minConfidence);
  const profile = [facing, referenceFacing].some((gap) => gap != null && Math.abs(gap) < CLEAR_FACING_GAP);
  for (const limb of LIMB_NAMES) {
    const referenceSegment = segment(reference, limb, minConfidence);
    const currentSegment = segment(current, limb, minConfidence);
    if (!referenceSegment || !currentSegment) continue;
    const referenceAngle = direction(referenceSegment, aspect);
    const currentAngle = direction(currentSegment, aspect);
    if (referenceAngle == null || currentAngle == null) continue;
    const screenSide = screenSideOf(current, limb, minConfidence);
    const adjustment = adjustmentFor(limb, referenceAngle, currentAngle, screenSide);
    let side: ScreenSide | null = null;
    if (limb !== 'torso' && limb !== 'head') side = screenSide == null ? null : limb.startsWith('left') ? 'left' : 'right';
    // 마주 본 사람의 왼쪽은 화면 오른쪽이다.
    else if (facing != null && Math.abs(facing) >= CLEAR_FACING_GAP) side = (adjustment === 'lean-right') === (facing > 0) ? 'left' : 'right';
    const weight = limb === 'head' ? HEAD_WEIGHT : profile && limb !== 'torso' ? PROFILE_WEIGHT : 1;
    differences.push({
      limb,
      differenceDegrees: angleBetween(referenceAngle, currentAngle) * weight,
      adjustment,
      side,
      screenSide,
    });
  }

  if (facing != null && referenceFacing != null && facing * referenceFacing < 0
    && Math.min(Math.abs(facing), Math.abs(referenceFacing)) >= CLEAR_FACING_GAP) {
    const turn: LimbFocus = {
      limb: 'torso', differenceDegrees: TURN_DEGREES, adjustment: referenceFacing > 0 ? 'turn-front' : 'turn-back', side: null, screenSide: null,
    };
    const at = differences.findIndex((item) => item.limb === 'torso');
    if (at >= 0) differences[at] = turn; else differences.push(turn);
  }

  if (differences.length < MIN_COMPARABLE_LIMBS) {
    return { status: 'insufficient-data', comparedLimbs: differences.length };
  }

  const worst = worstLimb(differences)!;
  const meanDegrees = differences.reduce((sum, item) => sum + item.differenceDegrees, 0) / differences.length;
  // 평균만 보면 팔 하나만 완전히 다른 경우가 묻힌다. 그래서 가장 많이 다른 부위를 절반 비중으로 함께 본다.
  const cap = (degrees: number) => Math.min(degrees, FULL_MISMATCH_DEGREES);
  const penalty = (cap(meanDegrees) + cap(worst.differenceDegrees)) / 2 / FULL_MISMATCH_DEGREES;
  return {
    status: 'compared',
    score: Math.max(0, Math.min(100, Math.round(100 * (1 - penalty)))),
    comparedLimbs: differences.length,
    meanDegrees,
    worst,
    limbs: differences,
  };
}
