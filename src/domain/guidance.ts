import type { NormalizedBox, NormalizedPoint, PoseAction, PoseJoint } from './pose-comparison.ts';
import { projectIntoGuide, type Observation } from './observation.ts';
import { compareLimbs, type LimbFocus } from './pose-limbs.ts';
import { classifyCrop, confidentPoint, type CropKind, type Recipe } from './recipe.ts';

/** 화면에 띄울 수 있는 안내의 종류. 문장은 phrases.ts에 있다. */
export type InstructionId = PoseAction | 'no-person' | 'level-tilted-left' | 'level-tilted-right';

/** 차이가 조금인지 많이인지. 문장을 "살짝"과 "많이"로 나눠 고를 때 쓴다. */
export type Strength = 'small' | 'large';

/**
 * 합격선 모음. 여기 숫자만 고치면 앱이 얼마나 깐깐하게 볼지가 바뀐다.
 * 지금 값은 임시이고, 정답 시험지 점수를 보면서 예랑님 눈에 맞게 맞춘다.
 */
export type GuidanceConfig = {
  /** 사람 크기 허용 오차. 0.1이면 레퍼런스보다 10% 넘게 크거나 작을 때 거리 안내를 한다. */
  scaleTolerance: number;
  /** 가로 위치 허용 오차(틀 너비 대비). */
  offsetToleranceX: number;
  /** 세로 위치 허용 오차(틀 높이 대비). */
  offsetToleranceY: number;
  /** 좌우 기울기 허용 오차(도). */
  rollToleranceDegrees: number;
  /** 포즈 점수가 이보다 낮으면 포즈 안내를 한다(0~100). */
  minPoseScore: number;
  /** 포즈 안내를 끄려면 합격선보다 이만큼 더 높아야 한다. */
  poseReleaseMargin: number;
  /**
   * 완충: 이미 안내 중인 항목은 허용 오차의 이 비율 안으로 들어와야 꺼진다.
   * 폰을 든 손이 화면의 2%쯤 천천히 흔들려도 켜졌다 꺼졌다 하지 않으려면 0.5가 필요했다(떨림 시험으로 확인).
   */
  releaseFactor: number;
  /** 차이가 허용 오차의 이 배수를 넘으면 "많이"로 본다. */
  largeFactor: number;
  /** 관절 점을 믿는 최소 자신감 점수. */
  minLandmarkConfidence: number;
};

export const DEFAULT_GUIDANCE_CONFIG: GuidanceConfig = {
  scaleTolerance: 0.1,
  offsetToleranceX: 0.06,
  offsetToleranceY: 0.06,
  rollToleranceDegrees: 3,
  minPoseScore: 75,
  poseReleaseMargin: 5,
  releaseFactor: 0.5,
  largeFactor: 2.5,
  minLandmarkConfidence: 0.4,
};

export type Measurement =
  | { status: 'no-person' }
  | {
    status: 'measured';
    /** 지금 사람 크기 ÷ 레퍼런스 사람 크기. 1보다 작으면 멀리서 찍고 있다는 뜻. */
    scaleRatio: number;
    /**
     * 크기를 잴 때 쓴 잣대들. 사람 틀 높이, 몸통 길이, 어깨 너비, 머리에서 어깨까지의 거리 중
     * 레퍼런스와 지금 화면 양쪽에서 잴 수 있는 것을 모두 재서 가운데 값을 쓴다.
     * 빈 목록이면 관절로는 못 재서 잘린 사람 틀 높이로 대신 쟀다는 뜻이다.
     */
    scaleCues: SizeCue[];
    /** 양수면 사람이 레퍼런스보다 오른쪽에 있다. */
    horizontalOffset: number;
    /** 양수면 사람이 레퍼런스보다 아래에 있다. */
    verticalOffset: number;
    /** 위치를 무엇으로 쟀는지. 머리와 어깨, 어깨, 코, 골반, 사람 틀 순으로 양쪽 모두에서 잴 수 있는 첫 번째를 쓴다. */
    positionBasis: PositionBasis;
    /** 양수면 폰이 오른쪽으로 기울었다. 센서 값이 없으면 null. */
    rollOffset: number | null;
    /** 포즈가 닮은 정도(0~100). 믿을 만큼 잴 수 없으면 null. */
    poseScore: number | null;
    /** 포즈에서 가장 많이 다른 부위. 포즈 안내 문장을 고를 때 쓴다. */
    poseFocus: LimbFocus | null;
    /** 비교한 모든 부위의 차이. 포즈를 못 쟀으면 빈 목록. */
    poseLimbs: LimbFocus[];
    /** 지금 화면에서 사람이 어디까지 나왔는지. */
    crop: CropKind;
  };

export type Choice = { instruction: InstructionId; strength: Strength };

export type Evaluation = Choice & { measurement: Measurement; matchPercent: number | null };

/** 크기를 재는 잣대. 'width'(사람 틀 너비)는 다른 잣대가 하나도 없을 때만 쓴다. */
export type SizeCue = 'box' | 'torso' | 'shoulders' | 'head' | 'width';

/** 위치를 재는 기준점. */
export type PositionBasis = 'head-shoulders' | 'shoulders' | 'nose' | 'hips' | 'box';

type Landmarks = Observation['landmarks'];
type Point = { x: number; y: number };

/** 이보다 짧게 보이는 잣대(사진 높이의 3%)는 조금만 떨려도 비율이 크게 흔들려서 쓰지 않는다. */
const MIN_CUE_LENGTH = 0.03;
/** 레퍼런스의 사람 틀이 사진 가장자리에 이만큼 가까우면 거기서 잘린 것으로 본다. */
const CLIP_MARGIN = 0.01;

function centerX(box: NormalizedBox): number {
  return box.x + box.width / 2;
}

function joint(landmarks: Landmarks, name: PoseJoint, confidence: number): NormalizedPoint | null {
  const point = landmarks[name];
  return confidentPoint(point, confidence) ? point : null;
}

function middle(a: Point | null, b: Point | null): Point | null {
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
}

/** 두 점 사이의 거리. 가로 좌표에 사진 비율을 곱해 세로와 같은 단위로 맞춘다. */
function distance(a: Point | null, b: Point | null, aspect: number): number | null {
  return a && b ? Math.hypot((a.x - b.x) * aspect, a.y - b.y) : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/**
 * 사람이 얼마나 크게 찍혔는지를 여러 잣대로 잰다.
 * 잣대 하나만 믿으면 그 잣대가 틀릴 때(골반이 화면 밖이라 눈이 짐작으로 찍은 경우, 사람 틀이 화면에서 잘린 경우,
 * 옆모습이라 어깨가 겹친 경우) 거리 안내가 통째로 틀린다. 실제 사진 308장으로 재 보니 잣대 하나로는
 * 열 장에 한 장꼴로 10% 넘게 틀렸고, 여러 잣대의 가운데 값은 스무 장에 한 장꼴이었다.
 */
function sizeCues(
  landmarks: Landmarks,
  aspect: number,
  confidence: number,
  unclippedBoxHeight: number | null,
): Partial<Record<SizeCue, number>> {
  const leftShoulder = joint(landmarks, 'leftShoulder', confidence);
  const rightShoulder = joint(landmarks, 'rightShoulder', confidence);
  const leftHip = joint(landmarks, 'leftHip', confidence);
  const rightHip = joint(landmarks, 'rightHip', confidence);
  const nose = joint(landmarks, 'nose', confidence);

  const sides = [distance(leftShoulder, leftHip, aspect), distance(rightShoulder, rightHip, aspect)]
    .filter((value): value is number => value != null);
  const measured: Partial<Record<SizeCue, number | null>> = {
    box: unclippedBoxHeight,
    torso: sides.length === 0 ? null : sides.reduce((sum, value) => sum + value, 0) / sides.length,
    shoulders: distance(leftShoulder, rightShoulder, aspect),
    head: distance(nose, middle(leftShoulder, rightShoulder), aspect),
  };
  const cues: Partial<Record<SizeCue, number>> = {};
  for (const [name, value] of Object.entries(measured) as [SizeCue, number | null][]) {
    if (value != null && Number.isFinite(value) && value >= MIN_CUE_LENGTH) cues[name] = value;
  }
  return cues;
}

/**
 * 사람이 화면의 어디에 있는지를 나타내는 기준점. 레퍼런스와 지금 화면 양쪽에서 똑같이 잴 수 있는 것을 고른다.
 * 실제 사진으로 재 보니 얼굴(코)과 어깨가 가장 정확하게 잡히고 골반은 자주 틀려서, 머리와 어깨를 먼저 쓴다.
 * 코 하나만 쓰면 고개만 숙여도 흔들리므로 코와 어깨 가운데의 중간을 쓴다.
 */
function positionOffset(
  reference: Landmarks,
  live: Landmarks,
  confidence: number,
): { x: number; y: number; basis: PositionBasis } | null {
  const points = (landmarks: Landmarks) => {
    const shoulders = middle(joint(landmarks, 'leftShoulder', confidence), joint(landmarks, 'rightShoulder', confidence));
    const nose = joint(landmarks, 'nose', confidence);
    return {
      'head-shoulders': middle(nose, shoulders),
      shoulders,
      nose,
      hips: middle(joint(landmarks, 'leftHip', confidence), joint(landmarks, 'rightHip', confidence)),
    };
  };
  const referencePoints = points(reference);
  const livePoints = points(live);
  for (const basis of ['head-shoulders', 'shoulders', 'nose', 'hips'] as const) {
    const from = referencePoints[basis];
    const to = livePoints[basis];
    if (from && to) return { x: to.x - from.x, y: to.y - from.y, basis };
  }
  return null;
}

/** 레시피와 지금 화면의 차이를 항목별로 잰다. AI가 아니라 단순 계산이다. */
export function measure(
  recipe: Recipe,
  observation: Observation,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): Measurement {
  const live = projectIntoGuide(observation, recipe.aspect);
  if (!live.person) return { status: 'no-person' };

  const confidence = config.minLandmarkConfidence;
  const liveCrop = classifyCrop(live.landmarks, confidence);

  // 크기: 잴 수 있는 잣대를 모두 재서 가운데 값을 쓴다. 사람 틀 높이는 위아래가 잘리지 않았을 때만 잣대로 친다.
  const referenceClipped = recipe.subject.y <= CLIP_MARGIN || recipe.subject.y + recipe.subject.height >= 1 - CLIP_MARGIN;
  const referenceCues = sizeCues(recipe.landmarks, recipe.aspect, confidence, referenceClipped ? null : recipe.subject.height);
  const liveCues = sizeCues(live.allLandmarks, recipe.aspect, confidence, live.clippedVertically ? null : live.fullPersonHeight);
  let scaleCues = (Object.keys(referenceCues) as SizeCue[]).filter((name) => liveCues[name] != null);
  let scaleRatio: number;
  if (scaleCues.length > 0) {
    scaleRatio = median(scaleCues.map((name) => liveCues[name]! / referenceCues[name]!));
  } else {
    // 관절도 없고 사람이 위아래로 잘려 있을 때. 잘린 높이는 카메라를 위아래로만 움직여도 변해서 거리로 착각한다.
    // 너비는 위아래로 잘려도 그대로라서, 양옆이 잘리지 않았으면 너비로 잰다. 팔 모양에 따라 달라지므로 마지막 수단이다.
    const referenceClippedSideways = recipe.subject.x <= CLIP_MARGIN || recipe.subject.x + recipe.subject.width >= 1 - CLIP_MARGIN;
    const widthRatio = !referenceClippedSideways && live.fullPersonWidth != null
      && recipe.subject.width >= MIN_CUE_LENGTH && live.fullPersonWidth >= MIN_CUE_LENGTH
      ? live.fullPersonWidth / recipe.subject.width
      : null;
    // 지금 화면에서 양옆까지 잘렸으면 보이는 너비는 실제보다 좁다. 그래도 레퍼런스보다 넓다면 "더 가깝다"는 것은 확실하다.
    if (widthRatio != null && (!live.clippedHorizontally || widthRatio > 1)) {
      scaleCues = ['width'];
      scaleRatio = widthRatio;
    } else {
      scaleRatio = live.person.height / recipe.subject.height;
    }
  }

  // 위치: 머리와 어깨의 가운데끼리 비교한다. 관절로 못 재면 사람 틀의 가운데(가로)와 윗변(세로)으로 잰다.
  // 비교 틀에 맞춰 잘라 낸 틀이 아니라 카메라가 본 그대로의 틀을 쓴다. 잘라 낸 틀은 머리가 틀 위로 나가도 0에서 멈춰서
  // "카메라를 위로"를 못 낸다.
  const liveBox = live.fullPerson ?? live.person;
  const position = positionOffset(recipe.landmarks, live.allLandmarks, confidence) ?? {
    x: centerX(liveBox) - centerX(recipe.subject),
    y: liveBox.y - recipe.subject.y,
    basis: 'box' as const,
  };

  const rollOffset = typeof live.rollDegrees === 'number' ? live.rollDegrees - recipe.rollDegrees : null;

  // 포즈: 팔다리가 뻗은 방향을 비교한다. 양쪽 모두에서 또렷하게 보이는 부위만 본다.
  const limbs = compareLimbs(recipe.landmarks, live.allLandmarks, recipe.aspect, confidence);
  const poseScore = limbs.status === 'compared' ? limbs.score : null;
  const poseFocus = limbs.status === 'compared' ? limbs.worst : null;
  const poseLimbs = limbs.status === 'compared' ? limbs.limbs : [];

  return {
    status: 'measured',
    scaleRatio,
    scaleCues,
    horizontalOffset: position.x,
    verticalOffset: position.y,
    positionBasis: position.basis,
    rollOffset,
    poseScore,
    poseFocus,
    poseLimbs,
    crop: liveCrop,
  };
}

/**
 * 차이 중에서 지금 말할 한 가지를 고른다.
 * 순서는 거리, 좌우, 위아래, 기울기, 포즈다. 큰 것부터 맞춰야 뒤의 안내가 의미가 있다.
 * active는 지금 화면에 떠 있는 안내다. 떠 있는 안내는 조금 더 깐깐한 선을 넘어야 꺼진다(완충).
 */
export function chooseInstruction(
  measurement: Measurement,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
  active: InstructionId | null = null,
): Choice {
  if (measurement.status === 'no-person') return { instruction: 'no-person', strength: 'small' };

  const limit = (base: number, id: InstructionId) => (active === id ? base * config.releaseFactor : base);
  const strength = (deviation: number, base: number): Strength => (
    Math.abs(deviation) > base * config.largeFactor ? 'large' : 'small'
  );
  const pick = (instruction: InstructionId, deviation: number, base: number): Choice => (
    { instruction, strength: strength(deviation, base) }
  );

  const scale = measurement.scaleRatio - 1;
  if (scale < -limit(config.scaleTolerance, 'move-closer')) return pick('move-closer', scale, config.scaleTolerance);
  if (scale > limit(config.scaleTolerance, 'move-back')) return pick('move-back', scale, config.scaleTolerance);

  const horizontal = measurement.horizontalOffset;
  if (horizontal > limit(config.offsetToleranceX, 'pan-camera-right')) {
    return pick('pan-camera-right', horizontal, config.offsetToleranceX);
  }
  if (horizontal < -limit(config.offsetToleranceX, 'pan-camera-left')) {
    return pick('pan-camera-left', horizontal, config.offsetToleranceX);
  }

  const vertical = measurement.verticalOffset;
  if (vertical > limit(config.offsetToleranceY, 'tilt-camera-down')) {
    return pick('tilt-camera-down', vertical, config.offsetToleranceY);
  }
  if (vertical < -limit(config.offsetToleranceY, 'tilt-camera-up')) {
    return pick('tilt-camera-up', vertical, config.offsetToleranceY);
  }

  const roll = measurement.rollOffset;
  if (roll != null) {
    if (roll > limit(config.rollToleranceDegrees, 'level-tilted-right')) {
      return pick('level-tilted-right', roll, config.rollToleranceDegrees);
    }
    if (roll < -limit(config.rollToleranceDegrees, 'level-tilted-left')) {
      return pick('level-tilted-left', roll, config.rollToleranceDegrees);
    }
  }

  // 포즈 점수를 못 쟀으면 틀린 말을 하는 대신 조용히 넘어간다.
  if (measurement.poseScore != null) {
    const passLine = config.minPoseScore + (active === 'adjust-pose' ? config.poseReleaseMargin : 0);
    if (measurement.poseScore < passLine) return { instruction: 'adjust-pose', strength: 'small' };
  }

  return { instruction: 'hold', strength: 'small' };
}

/** 화면에 보여 줄 일치도(0~100). 합격 판정에는 쓰지 않고 보여 주기만 한다. */
export function matchPercent(
  measurement: Measurement,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): number | null {
  if (measurement.status === 'no-person') return null;
  const error = (deviation: number, tolerance: number) => Math.min(1, Math.abs(deviation) / (tolerance * 4));
  const errors = [
    error(measurement.scaleRatio - 1, config.scaleTolerance),
    error(measurement.horizontalOffset, config.offsetToleranceX),
    error(measurement.verticalOffset, config.offsetToleranceY),
  ];
  if (measurement.rollOffset != null) errors.push(error(measurement.rollOffset, config.rollToleranceDegrees));

  const worst = Math.max(...errors);
  const mean = errors.reduce((sum, value) => sum + value, 0) / errors.length;
  const composition = 100 * (1 - (worst + mean) / 2);
  const combined = measurement.poseScore == null
    ? composition
    : composition * 0.7 + measurement.poseScore * 0.3;
  return Math.max(0, Math.min(100, Math.round(combined)));
}

/** 한 장면만 놓고 판정한다. 완충 없이 바로 답이 나와서 정답 시험지 채점에 쓴다. */
export function evaluateOnce(
  recipe: Recipe,
  observation: Observation,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): Evaluation {
  const measurement = measure(recipe, observation, config);
  return { ...chooseInstruction(measurement, config), measurement, matchPercent: matchPercent(measurement, config) };
}
