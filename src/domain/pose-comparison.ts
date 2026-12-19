export const POSE_JOINTS = [
  'nose',
  'leftShoulder',
  'rightShoulder',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'leftHip',
  'rightHip',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
] as const;

export type PoseJoint = (typeof POSE_JOINTS)[number];
export type NormalizedPoint = { x: number; y: number; confidence: number };
export type NormalizedBox = { x: number; y: number; width: number; height: number };
export type PoseSnapshot = {
  bounds: NormalizedBox;
  landmarks: Partial<Record<PoseJoint, NormalizedPoint>>;
};

export type PoseAction =
  | 'move-closer'
  | 'move-back'
  | 'pan-camera-left'
  | 'pan-camera-right'
  | 'tilt-camera-up'
  | 'tilt-camera-down'
  | 'adjust-pose'
  | 'hold';

export type PoseComparison =
  | {
    status: 'insufficient-data';
    reason: 'pose-missing' | 'invalid-bounds' | 'too-few-landmarks';
    score: null;
    comparedLandmarks: number;
  }
  | {
    status: 'compared';
    score: number;
    comparedLandmarks: number;
    horizontalOffset: number;
    verticalOffset: number;
    subjectSizeRatio: number;
    nextAction: PoseAction;
  };

const MIN_CONFIDENCE = 0.4;
const MIN_COMPARABLE_LANDMARKS = 4;
const MIN_ACTION_SCORE = 70;
const OFFSET_TOLERANCE = 0.08;
const SIZE_TOLERANCE = 0.12;
const MAX_POINT_DISTANCE = Math.sqrt(2);

function isValidBounds(bounds: NormalizedBox | null | undefined): bounds is NormalizedBox {
  return bounds != null
    && Number.isFinite(bounds.x)
    && Number.isFinite(bounds.y)
    && Number.isFinite(bounds.width)
    && Number.isFinite(bounds.height)
    && bounds.x >= 0
    && bounds.y >= 0
    && bounds.width > 0
    && bounds.height > 0
    && bounds.x + bounds.width <= 1
    && bounds.y + bounds.height <= 1;
}

function isValidPoint(point: NormalizedPoint | null | undefined): point is NormalizedPoint {
  return point != null
    && Number.isFinite(point.x)
    && Number.isFinite(point.y)
    && Number.isFinite(point.confidence)
    && point.x >= 0
    && point.x <= 1
    && point.y >= 0
    && point.y <= 1
    && point.confidence >= MIN_CONFIDENCE
    && point.confidence <= 1;
}

function insufficient(
  reason: Extract<PoseComparison, { status: 'insufficient-data' }>['reason'],
  comparedLandmarks = 0,
): PoseComparison {
  return { status: 'insufficient-data', reason, score: null, comparedLandmarks };
}

function getNextAction(
  score: number,
  horizontalOffset: number,
  verticalOffset: number,
  subjectSizeRatio: number,
): PoseAction {
  if (subjectSizeRatio < 1 - SIZE_TOLERANCE) return 'move-closer';
  if (subjectSizeRatio > 1 + SIZE_TOLERANCE) return 'move-back';
  if (horizontalOffset > OFFSET_TOLERANCE) return 'pan-camera-right';
  if (horizontalOffset < -OFFSET_TOLERANCE) return 'pan-camera-left';
  if (verticalOffset > OFFSET_TOLERANCE) return 'tilt-camera-down';
  if (verticalOffset < -OFFSET_TOLERANCE) return 'tilt-camera-up';
  if (score < MIN_ACTION_SCORE) return 'adjust-pose';
  return 'hold';
}

export function comparePoses(
  reference: PoseSnapshot | null,
  current: PoseSnapshot | null,
): PoseComparison {
  if (!reference || !current) return insufficient('pose-missing');
  if (!isValidBounds(reference.bounds) || !isValidBounds(current.bounds)) {
    return insufficient('invalid-bounds');
  }

  let weightedDistance = 0;
  let totalWeight = 0;
  let comparedLandmarks = 0;

  for (const joint of POSE_JOINTS) {
    const referencePoint = reference.landmarks[joint];
    const currentPoint = current.landmarks[joint];
    if (!isValidPoint(referencePoint) || !isValidPoint(currentPoint)) continue;

    const referenceX = (referencePoint.x - reference.bounds.x) / reference.bounds.width;
    const referenceY = (referencePoint.y - reference.bounds.y) / reference.bounds.height;
    const currentX = (currentPoint.x - current.bounds.x) / current.bounds.width;
    const currentY = (currentPoint.y - current.bounds.y) / current.bounds.height;
    const distance = Math.hypot(referenceX - currentX, referenceY - currentY) / MAX_POINT_DISTANCE;
    const weight = Math.min(referencePoint.confidence, currentPoint.confidence);

    weightedDistance += distance * weight;
    totalWeight += weight;
    comparedLandmarks += 1;
  }

  if (comparedLandmarks < MIN_COMPARABLE_LANDMARKS || totalWeight === 0) {
    return insufficient('too-few-landmarks', comparedLandmarks);
  }

  const score = Math.max(0, Math.min(100, Math.round(100 * (1 - weightedDistance / totalWeight))));
  const horizontalOffset = (current.bounds.x + current.bounds.width / 2)
    - (reference.bounds.x + reference.bounds.width / 2);
  const verticalOffset = (current.bounds.y + current.bounds.height / 2)
    - (reference.bounds.y + reference.bounds.height / 2);
  const subjectSizeRatio = current.bounds.height / reference.bounds.height;

  return {
    status: 'compared',
    score,
    comparedLandmarks,
    horizontalOffset,
    verticalOffset,
    subjectSizeRatio,
    nextAction: getNextAction(score, horizontalOffset, verticalOffset, subjectSizeRatio),
  };
}
