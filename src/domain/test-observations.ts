import type { NormalizedBox, PoseJoint } from './pose-comparison.ts';
import { fitGuideFrame, type Observation } from './observation.ts';

/** 시험에서만 쓰는 가짜 관측값 만들기. 실제 사진 없이 "이런 자리에 이런 크기로 선 사람"을 숫자로 흉내 낸다. */

export const ALL_JOINTS: PoseJoint[] = [
  'nose',
  'leftShoulder', 'rightShoulder',
  'leftElbow', 'rightElbow',
  'leftWrist', 'rightWrist',
  'leftHip', 'rightHip',
  'leftKnee', 'rightKnee',
  'leftAnkle', 'rightAnkle',
];

/** 차렷 자세로 선 사람의 관절 위치(사람 틀 안에서의 비율). */
export const STANDING: Record<PoseJoint, { x: number; y: number }> = {
  nose: { x: 0.5, y: 0.08 },
  leftShoulder: { x: 0.3, y: 0.2 },
  rightShoulder: { x: 0.7, y: 0.2 },
  leftElbow: { x: 0.22, y: 0.36 },
  rightElbow: { x: 0.78, y: 0.36 },
  leftWrist: { x: 0.2, y: 0.5 },
  rightWrist: { x: 0.8, y: 0.5 },
  leftHip: { x: 0.38, y: 0.52 },
  rightHip: { x: 0.62, y: 0.52 },
  leftKnee: { x: 0.38, y: 0.75 },
  rightKnee: { x: 0.62, y: 0.75 },
  leftAnkle: { x: 0.38, y: 0.95 },
  rightAnkle: { x: 0.62, y: 0.95 },
};

/** 두 팔을 머리 위로 든 자세. 포즈가 다른 경우를 흉내 낼 때 쓴다. */
export const ARMS_UP: Record<PoseJoint, { x: number; y: number }> = {
  ...STANDING,
  leftElbow: { x: 0.12, y: 0.12 },
  rightElbow: { x: 0.88, y: 0.12 },
  leftWrist: { x: 0.05, y: 0.01 },
  rightWrist: { x: 0.95, y: 0.01 },
};

export type FakePerson = {
  /** 사람 전체 틀(발끝까지). 화면 밖으로 나가도 된다. */
  box: NormalizedBox;
  frameAspect?: number;
  pose?: Record<PoseJoint, { x: number; y: number }>;
  confidence?: number;
  /** 못 찾은 것으로 칠 관절. */
  hidden?: PoseJoint[];
  rollDegrees?: number;
};

export function fakeObservation(person: FakePerson): Observation {
  const pose = person.pose ?? STANDING;
  const hidden = new Set(person.hidden ?? []);
  const landmarks: Observation['landmarks'] = {};
  for (const joint of ALL_JOINTS) {
    if (hidden.has(joint)) continue;
    const x = person.box.x + pose[joint].x * person.box.width;
    const y = person.box.y + pose[joint].y * person.box.height;
    // 진짜 눈처럼, 화면 밖으로 나간 관절은 찾지 못한다.
    if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    landmarks[joint] = { x, y, confidence: person.confidence ?? 0.9 };
  }
  const observation: Observation = {
    frameAspect: person.frameAspect ?? 0.8,
    person: { ...person.box },
    landmarks,
  };
  if (person.rollDegrees != null) observation.rollDegrees = person.rollDegrees;
  return observation;
}

/** 레퍼런스 비율로 만든 관측값을, 비율이 다른 카메라 장면 안의 좌표로 옮긴다. */
export function placeInFrame(observation: Observation, frameAspect: number): Observation {
  const guide = fitGuideFrame(frameAspect, observation.frameAspect);
  const toFrameX = (x: number) => guide.x + x * guide.width;
  const toFrameY = (y: number) => guide.y + y * guide.height;
  const landmarks: Observation['landmarks'] = {};
  for (const joint of ALL_JOINTS) {
    const point = observation.landmarks[joint];
    if (point) landmarks[joint] = { x: toFrameX(point.x), y: toFrameY(point.y), confidence: point.confidence };
  }
  const moved: Observation = {
    frameAspect,
    person: observation.person && {
      x: toFrameX(observation.person.x),
      y: toFrameY(observation.person.y),
      width: observation.person.width * guide.width,
      height: observation.person.height * guide.height,
    },
    landmarks,
  };
  if (observation.rollDegrees != null) moved.rollDegrees = observation.rollDegrees;
  return moved;
}

/** 매번 같은 순서로 나오는 가짜 난수(0 이상 1 미만). 시험 결과가 돌릴 때마다 달라지지 않게 한다. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** 종 모양으로 퍼진 난수(평균 0, 퍼짐 1). 실제 눈의 떨림이 이런 모양이다. */
function bell(random: () => number): number {
  const u = Math.max(random(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

export type Shake = {
  /** 관절 점 하나하나가 떨리는 정도(화면 대비 비율). 0.006이면 화면의 0.6%. */
  joints: number;
  /** 사람 틀이 떨리는 정도. */
  box: number;
  /** 폰을 든 손이 천천히 흔들리는 폭. 사람 전체가 함께 움직인다. */
  hand: number;
};

/** 실제 눈처럼 관측값을 떨리게 만든다. nowMs에 따라 손 흔들림이 천천히 바뀐다. */
export function shaken(observation: Observation, shake: Shake, random: () => number, nowMs: number): Observation {
  if (!observation.person) return observation;
  const swayX = shake.hand * Math.sin((nowMs / 1000) * Math.PI);
  const swayY = shake.hand * Math.cos((nowMs / 1300) * Math.PI);
  const landmarks: Observation['landmarks'] = {};
  for (const joint of ALL_JOINTS) {
    const point = observation.landmarks[joint];
    if (!point) continue;
    landmarks[joint] = {
      x: point.x + swayX + bell(random) * shake.joints,
      y: point.y + swayY + bell(random) * shake.joints,
      confidence: point.confidence,
    };
  }
  return {
    ...observation,
    person: {
      x: observation.person.x + swayX + bell(random) * shake.box,
      y: observation.person.y + swayY + bell(random) * shake.box,
      width: observation.person.width + bell(random) * shake.box,
      height: observation.person.height + bell(random) * shake.box,
    },
    landmarks,
  };
}
