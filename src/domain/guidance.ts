import type { NormalizedBox, PoseAction } from './pose-comparison.ts';
import { projectIntoGuide, type Observation } from './observation.ts';
import { compareLimbs, type LimbFocus } from './pose-limbs.ts';
import {
  classifyCrop,
  noseY,
  shoulderY,
  torsoCenterX,
  torsoCenterY,
  torsoLength,
  type CropKind,
  type Recipe,
} from './recipe.ts';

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
    /** 크기를 무엇으로 쟀는지. 둘 다 전신이면 사람 틀 높이, 아니면 몸통 길이. */
    scaleBasis: 'box' | 'torso';
    /** 양수면 사람이 레퍼런스보다 오른쪽에 있다. */
    horizontalOffset: number;
    /** 양수면 사람이 레퍼런스보다 아래에 있다. */
    verticalOffset: number;
    /** 세로 위치를 무엇으로 쟀는지. 몸통 가운데, 어깨 높이, 코, 사람 틀 윗변 순으로 양쪽 모두에서 잴 수 있는 첫 번째를 쓴다. */
    verticalBasis: 'torso' | 'shoulders' | 'nose' | 'box';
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

function centerX(box: NormalizedBox): number {
  return box.x + box.width / 2;
}

type VerticalDifference = { offset: number; basis: 'torso' | 'shoulders' | 'nose' };

/** 레퍼런스와 지금 화면 양쪽에서 모두 잴 수 있는 기준을 골라 세로 위치 차이를 잰다. */
function verticalDifference(
  recipe: Recipe,
  live: Observation['landmarks'],
  confidence: number,
): VerticalDifference | null {
  const referenceTorso = torsoCenterY(recipe.landmarks, confidence);
  const liveTorso = torsoCenterY(live, confidence);
  if (referenceTorso != null && liveTorso != null) return { offset: liveTorso - referenceTorso, basis: 'torso' };

  const referenceShoulders = shoulderY(recipe.landmarks, confidence);
  const liveShoulders = shoulderY(live, confidence);
  if (referenceShoulders != null && liveShoulders != null) {
    return { offset: liveShoulders - referenceShoulders, basis: 'shoulders' };
  }

  const liveNose = noseY(live, confidence);
  if (recipe.noseY != null && liveNose != null) return { offset: liveNose - recipe.noseY, basis: 'nose' };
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

  // 크기: 둘 다 발목까지 보이면 사람 틀 높이로, 한쪽이라도 잘려 있으면 몸통 길이로 잰다.
  // 잘린 사진끼리는 틀 높이가 비슷해 보여도 실제 거리는 다를 수 있기 때문이다.
  const liveTorso = torsoLength(live.landmarks, recipe.aspect, confidence);
  const bothFullBody = recipe.crop === 'full-body' && liveCrop === 'full-body';
  const useTorso = !bothFullBody && recipe.torsoLength != null && liveTorso != null;
  const scaleRatio = useTorso
    ? liveTorso! / recipe.torsoLength!
    : live.person.height / recipe.subject.height;

  // 가로 위치: 몸통 가운데끼리 비교한다. 팔을 뻗어도 흔들리지 않는다. 못 재면 사람 틀 가운데.
  const liveCenter = torsoCenterX(live.landmarks, confidence);
  const horizontalOffset = recipe.torsoCenterX != null && liveCenter != null
    ? liveCenter - recipe.torsoCenterX
    : centerX(live.person) - centerX(recipe.subject);

  // 세로 위치: 몸통 가운데끼리 비교한다. 관절 네 개의 평균이라 덜 떨리고, 고개를 숙여도 흔들리지 않는다.
  // 골반이 안 보이면 어깨 높이, 어깨도 안 보이면 코, 그것도 없으면 사람 틀 윗변으로 잰다.
  const vertical = verticalDifference(recipe, live.landmarks, confidence)
    ?? { offset: live.person.y - recipe.subject.y, basis: 'box' as const };

  const rollOffset = typeof live.rollDegrees === 'number' ? live.rollDegrees - recipe.rollDegrees : null;

  // 포즈: 팔다리가 뻗은 방향을 비교한다. 양쪽 모두에서 또렷하게 보이는 부위만 본다.
  const limbs = compareLimbs(recipe.landmarks, live.landmarks, recipe.aspect, confidence);
  const poseScore = limbs.status === 'compared' ? limbs.score : null;
  const poseFocus = limbs.status === 'compared' ? limbs.worst : null;
  const poseLimbs = limbs.status === 'compared' ? limbs.limbs : [];

  return {
    status: 'measured',
    scaleRatio,
    scaleBasis: useTorso ? 'torso' : 'box',
    horizontalOffset,
    verticalOffset: vertical.offset,
    verticalBasis: vertical.basis,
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
