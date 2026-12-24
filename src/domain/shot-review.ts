import { DEFAULT_GUIDANCE_CONFIG, evaluateOnce, poseIsOff, type GuidanceConfig, type InstructionId, type Strength } from './guidance.ts';
import type { Observation } from './observation.ts';
import type { LimbFocus } from './pose-limbs.ts';
import type { CropKind, Recipe } from './recipe.ts';
import type { Photo } from './session.ts';

/**
 * 찍은 사진 한 장을 레퍼런스와 비교해서 "무엇이 얼마나 달랐는지"를 정리한다.
 * 촬영 중 안내와 똑같은 규칙(guidance.ts)을 쓰되, 한 가지만 고르지 않고 어긋난 것을 전부 모은다.
 * 결과 화면의 한 줄 평가와, 여러 장 중 잘 나온 사진 고르기에 쓴다. AI가 아니라 단순 계산이다.
 */

/** 어긋난 항목. 사진에 보이는 그대로 적는다(사람이 작다, 왼쪽에 있다). */
export type ReviewPoint = 'person-small' | 'person-large' | 'person-left' | 'person-right' | 'person-high' | 'person-low' | 'feet-cut' | 'head-cut' | 'shot-from-above' | 'tilted' | 'pose-differs';

export type ReviewFinding = {
  point: ReviewPoint;
  /** 합격선의 몇 배나 어긋났는지. 1을 넘으면 어긋난 것이고, 클수록 심하다. */
  severity: number;
  /** 화면에 보여 줄 숫자. 크기는 "몇 % 작다", 위치는 "화면의 몇 %", 포즈는 포즈 점수, 기울기는 도. */
  amount: number;
};

/** match: 합격선 안. close: 조금 벗어남. different: 많이 벗어남. */
export type ReviewLevel = 'match' | 'close' | 'different';

export type ShotReview =
  | { status: 'no-person' }
  | {
    status: 'reviewed';
    level: ReviewLevel;
    /** 0~100. 촬영 화면의 일치도와 같은 계산. */
    matchPercent: number;
    /** 어긋난 항목. 심한 것부터. 다 맞으면 빈 목록. */
    findings: ReviewFinding[];
    /** 다시 찍는다면 먼저 고칠 것. 다 맞으면 'hold'. */
    nextInstruction: InstructionId;
    nextStrength: Strength;
    /** 포즈가 어긋났을 때 가장 다른 부위. */
    poseFocus: LimbFocus | null;
    /** 잘린 곳이 다를 때 레퍼런스에서는 어디까지 나왔는지. */
    cropGoal: { wider: boolean; crop: CropKind } | null;
  };

export function reviewShot(
  recipe: Recipe,
  observation: Observation,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): ShotReview {
  const evaluation = evaluateOnce(recipe, observation, config);
  const measurement = evaluation.measurement;
  if (measurement.status === 'no-person' || evaluation.matchPercent == null) return { status: 'no-person' };

  const findings: ReviewFinding[] = [];
  const add = (point: ReviewPoint, deviation: number, tolerance: number) => {
    const severity = Math.abs(deviation) / tolerance;
    if (severity > 1) findings.push({ point, severity, amount: Math.round(Math.abs(deviation) * 100) });
  };
  const scale = measurement.scaleRatio - 1;
  add(scale < 0 ? 'person-small' : 'person-large', scale, config.scaleTolerance);
  add(measurement.horizontalOffset < 0 ? 'person-left' : 'person-right', measurement.horizontalOffset, config.offsetToleranceX);
  add(measurement.verticalOffset < 0 ? 'person-high' : 'person-low', measurement.verticalOffset, config.offsetToleranceY);
  if (evaluation.instruction === 'feet-cut' || evaluation.instruction === 'head-cut') {
    findings.push({ point: evaluation.instruction, severity: 1.5, amount: 0 });
  }
  // 기울기와 내려다본 각도는 사진에서 읽을 수 없어서, 셔터를 누를 때 적어 둔 센서 값이 있을 때만 말한다.
  if (measurement.pitchExcess != null && measurement.pitchExcess > 0) {
    findings.push({ point: 'shot-from-above', severity: 1 + measurement.pitchExcess / 5, amount: Math.round(measurement.pitchExcess) });
  }
  const roll = Math.abs(measurement.rollOffset ?? 0);
  if (roll > config.rollToleranceDegrees) findings.push({ point: 'tilted', severity: roll / config.rollToleranceDegrees, amount: Math.round(roll) });
  if (measurement.poseScore != null && poseIsOff(measurement, config)) {
    // 포즈 점수는 100점 만점이라 다른 항목과 단위가 다르다. 합격선에서 0점까지를 "합격선의 1배에서 largeFactor배"로 편다.
    // 점수는 괜찮은데 팔다리 하나만 많이 다른 경우는 0으로 본다.
    const shortfall = Math.max(0, config.minPoseScore - measurement.poseScore) / config.minPoseScore;
    findings.push({ point: 'pose-differs', severity: 1 + shortfall * (config.largeFactor - 1), amount: Math.round(measurement.poseScore) });
  }
  findings.sort((a, b) => b.severity - a.severity);

  const worst = findings[0]?.severity ?? 0;
  const level: ReviewLevel = findings.length === 0 ? 'match' : worst <= config.largeFactor && findings.length <= 2 ? 'close' : 'different';
  return {
    status: 'reviewed',
    level,
    matchPercent: evaluation.matchPercent,
    findings,
    nextInstruction: evaluation.instruction,
    nextStrength: evaluation.strength,
    poseFocus: evaluation.instruction === 'adjust-pose' ? measurement.poseFocus : null,
    cropGoal: measurement.cropGoal,
  };
}

/**
 * 눈은 단색 띠가 있는 사진을 띠를 빼고 읽는다(레퍼런스 화면 캡처용). 찍은 사진에서는 새까만 밤하늘이나 흰 벽도 띠로 보일 수 있는데,
 * 찍은 사진은 전체가 구도이므로 사진 전체를 기준으로 한 좌표로 되돌린다.
 */
export function wholeFrame(observation: Observation): Observation {
  const { content, ...rest } = observation;
  if (!content) return observation;
  const landmarks: Observation['landmarks'] = {};
  for (const [joint, point] of Object.entries(observation.landmarks)) {
    landmarks[joint as keyof typeof landmarks] = { ...point, x: content.x + point.x * content.width, y: content.y + point.y * content.height };
  }
  const { person } = observation;
  return {
    ...rest,
    frameAspect: observation.frameAspect * content.height / content.width,
    person: person && { x: content.x + person.x * content.width, y: content.y + person.y * content.height, width: person.width * content.width, height: person.height * content.height },
    landmarks,
  };
}

/** 셔터를 누를 때 적어 둔 기울기 센서 값을 사진에서 읽은 값에 더한다. */
export function withTilt(observation: Observation, tilt: Photo['tilt']): Observation {
  return {
    ...observation,
    ...(tilt?.rollDegrees != null ? { rollDegrees: tilt.rollDegrees } : {}),
    ...(tilt?.pitchDownDegrees != null ? { pitchDownDegrees: tilt.pitchDownDegrees } : {}),
  };
}

export type RankedShot = { index: number; review: ShotReview };

/**
 * 여러 장을 레퍼런스와 가까운 순서로 줄 세운다. 사람을 못 찾은 사진은 맨 뒤로 간다.
 * 점수가 같으면 먼저 찍은 사진이 앞이다.
 */
export function rankShots(
  recipe: Recipe,
  observations: Observation[],
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
): RankedShot[] {
  const score = (review: ShotReview) => (review.status === 'reviewed' ? review.matchPercent : -1);
  return observations
    .map((observation, index) => ({ index, review: reviewShot(recipe, observation, config) }))
    .sort((a, b) => score(b.review) - score(a.review) || a.index - b.index);
}
