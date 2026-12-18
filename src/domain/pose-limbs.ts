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

export type LimbFocus = {
  /** 가장 많이 다른 부위. */
  limb: LimbName;
  /** 그 부위가 몇 도나 다른지(0~180). */
  differenceDegrees: number;
  /** 레퍼런스처럼 되려면 그 부위를 올려야 하는지 내려야 하는지. */
  adjustment: 'raise' | 'lower';
};

export type LimbComparison =
  | { status: 'insufficient-data'; comparedLimbs: number }
  | {
    status: 'compared';
    /** 포즈가 닮은 정도(0~100). */
    score: number;
    comparedLimbs: number;
    meanDegrees: number;
    worst: LimbFocus;
  };

const MIN_COMPARABLE_LIMBS = 3;
/**
 * 부위가 화면에서 이보다 짧게 보이면(사진 높이의 2%) 비교하지 않는다.
 * 팔이 카메라 쪽을 향하면 아주 짧게 찍히는데, 그때는 방향이 조금만 떨려도 크게 달라 보이기 때문이다.
 */
const MIN_SEGMENT_LENGTH = 0.02;
/** 이 각도 이상 다르면 "완전히 다르다"로 치고 더 깎지 않는다. */
const FULL_MISMATCH_DEGREES = 90;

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
      adjustment: upward(referenceAngle) > upward(currentAngle) ? 'raise' : 'lower',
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
  };
}
