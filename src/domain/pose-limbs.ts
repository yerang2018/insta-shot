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
 * raise/lower: 팔이나 손을 올리거나 내린다.
 * lean-left/lean-right: 몸이나 고개를 화면 왼쪽이나 오른쪽으로 기울인다.
 * match: 위아래로 말하기 애매한 차이(다리 모양, 팔을 옆으로 뻗은 정도 등). "레퍼런스처럼"이라고만 말한다.
 */
export type LimbAdjustment = 'raise' | 'lower' | 'lean-left' | 'lean-right' | 'match';

export type ScreenSide = 'left' | 'right';

export type LimbFocus = {
  /** 어느 부위인지. */
  limb: LimbName;
  /** 그 부위가 몇 도나 다른지(0~180). */
  differenceDegrees: number;
  /** 레퍼런스처럼 되려면 그 부위를 어떻게 해야 하는지. */
  adjustment: LimbAdjustment;
  /**
   * 지금 화면에서 그 팔다리가 사람의 왼쪽에 보이는지 오른쪽에 보이는지.
   * 찍는 사람은 화면을 보고 말하므로 "찍히는 사람의 왼팔"이 아니라 "화면 왼쪽 팔"로 알려 준다.
   * 몸통과 고개, 또는 옆모습이라 가릴 수 없을 때는 null.
   */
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

function adjustmentFor(limb: LimbName, referenceAngle: number, currentAngle: number): LimbAdjustment {
  if (limb === 'torso' || limb === 'head') {
    return rightward(referenceAngle) > rightward(currentAngle) ? 'lean-right' : 'lean-left';
  }
  // 다리는 "올려요/내려요"로 말하면 어색한 경우가 많아서(벌린 정도, 꼰 다리, 굽힌 무릎) 모양만 맞추라고 한다.
  if (!isArm(limb)) return 'match';
  const lift = upward(referenceAngle) - upward(currentAngle);
  if (Math.abs(lift) < CLEAR_LIFT) return 'match';
  return lift > 0 ? 'raise' : 'lower';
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

export function compareLimbs(
  reference: Landmarks,
  current: Landmarks,
  aspect: number,
  minConfidence = MIN_LANDMARK_CONFIDENCE,
): LimbComparison {
  const differences: LimbFocus[] = [];
  for (const limb of LIMB_NAMES) {
    const referenceSegment = segment(reference, limb, minConfidence);
    const currentSegment = segment(current, limb, minConfidence);
    if (!referenceSegment || !currentSegment) continue;
    const referenceAngle = direction(referenceSegment, aspect);
    const currentAngle = direction(currentSegment, aspect);
    if (referenceAngle == null || currentAngle == null) continue;
    differences.push({
      limb,
      differenceDegrees: angleBetween(referenceAngle, currentAngle),
      adjustment: adjustmentFor(limb, referenceAngle, currentAngle),
      screenSide: screenSideOf(current, limb, minConfidence),
    });
  }

  if (differences.length < MIN_COMPARABLE_LIMBS) {
    return { status: 'insufficient-data', comparedLimbs: differences.length };
  }

  const worst = differences.reduce((a, b) => (b.differenceDegrees > a.differenceDegrees ? b : a));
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
