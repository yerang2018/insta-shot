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
