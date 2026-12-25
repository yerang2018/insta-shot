import type { NormalizedBox, NormalizedPoint, PoseJoint } from './pose-comparison.ts';

/**
 * 관측값: "눈"(폰 안 AI)이 사진 한 장 또는 카메라 한 장면에서 읽어 낸 값.
 * 좌표는 모두 0~1이고 왼쪽 위가 (0, 0)이다. 레퍼런스 사진과 실시간 카메라가 같은 형식을 쓴다.
 */
export type Observation = {
  /** 장면의 가로 ÷ 세로 (세로 사진 3:4는 0.75). */
  frameAspect: number;
  /** 사람 전체를 감싼 틀. 사람을 못 찾았으면 null. */
  person: NormalizedBox | null;
  /** 관절 점. 못 찾은 관절은 빠져 있다. */
  landmarks: Partial<Record<PoseJoint, NormalizedPoint>>;
  /**
   * 폰이 좌우로 기울어진 각도(도). 기울기 센서 값이라 사진에서는 알 수 없다.
   * 양수는 폰 윗부분이 오른쪽으로(시계 방향) 기운 상태.
   */
  rollDegrees?: number;
  /** 뒤 카메라가 수평보다 아래를 내려다보는 각도(도). 기울기 센서 값이라 사진에서는 알 수 없다. */
  pitchDownDegrees?: number;
  /** 사람 자리가 얼마나 흐린지(0 또렷함 ~ 1 아주 흐림). 잴 수 없으면 없다. */
  blur?: number;
  /** 사람 틀 안과 밖의 평균 밝기(0~1). 역광 판단용. 못 쟀으면 없다. 아직 안내에는 쓰지 않는다. */
  light?: { person: number; back: number };
  /** 사진에서 실제로 읽은 부분(0~1). 화면 캡처의 위아래 띠를 잘라 냈을 때만 있다. 다른 좌표는 모두 이 안을 기준으로 한다. */
  content?: NormalizedBox;
  /** 지금 카메라 배율(화면에 보이는 값, 1배가 1). 사진에는 없다. */
  shownZoom?: number;
  /** 이 폰에서 가장 넓게 찍는 배율(화면에 보이는 값). */
  minShownZoom?: number;
};

/** 아이폰 1배 렌즈로 찍은 사진에서, 긴 변의 절반이 보는 각도의 탄젠트(세로 사진이면 위아래로 약 69도). */
const HALF_LONG_SIDE = 0.692;

/**
 * 얼굴이 폰 높이의 수평선보다 몇 도 아래에 있는지. 크면 폰을 얼굴보다 훨씬 높이 들고 있다는 뜻이다.
 * 서 있는 사람을 서서 찍으면 거의 0이고, 앉은 사람을 서서 찍으면 10도를 쉽게 넘는다. 기울기 센서 값이나 코가 없으면 null.
 */
export function faceBelowHorizon({ frameAspect, landmarks, pitchDownDegrees, shownZoom }: Observation): number | null {
  const nose = landmarks.nose;
  if (pitchDownDegrees == null || !Number.isFinite(pitchDownDegrees) || !nose || !isUsableAspect(frameAspect)) return null;
  const half = HALF_LONG_SIDE / Math.max(1, frameAspect) / (shownZoom != null && shownZoom > 0 ? shownZoom : 1);
  return pitchDownDegrees + Math.atan((nose.y - 0.5) * 2 * half) * 180 / Math.PI;
}

/** 사람 틀이 비교 틀의 어느 가장자리에 닿았는지(= 그쪽으로 몸이 잘렸는지). */
export type EdgeContact = { top: boolean; bottom: boolean; left: boolean; right: boolean };

export type ProjectedObservation = Observation & {
  edges: EdgeContact;
  /**
   * 비교 틀 밖으로 나간 관절까지 포함한 관절 점(비교 틀 기준 좌표라서 0보다 작거나 1보다 클 수 있다).
   * 사람이 틀 밖으로 조금 벗어났을 때도 크기와 위치를 끊김 없이 재려고 둔다.
   */
  allLandmarks: Observation['landmarks'];
  /** 사람 틀이 카메라 장면의 위나 아래 가장자리에서 잘렸는지. 잘렸으면 틀 높이로 크기를 잴 수 없다. */
  clippedVertically: boolean;
  /** 잘라 내기 전 사람 틀의 높이(비교 틀 높이를 1로 본 값). 사람을 못 찾았으면 null. */
  fullPersonHeight: number | null;
  /**
   * 비교 틀에 맞춰 잘라 내기 전의 사람 틀(비교 틀 기준 좌표라서 0보다 작거나 1보다 클 수 있다).
   * 카메라 장면이 비교 틀보다 넓어서, 틀 밖으로 조금 나간 머리나 발도 여기에는 들어 있다.
   */
  fullPerson: NormalizedBox | null;
  /** 사람 틀이 카메라 장면의 왼쪽이나 오른쪽 가장자리에서 잘렸는지. */
  clippedHorizontally: boolean;
  /** 잘라 내기 전 사람 틀의 너비(비교 틀 너비를 1로 본 값). 사람을 못 찾았으면 null. */
  fullPersonWidth: number | null;
};

const EDGE_MARGIN = 0.01;
const MIN_BOX_SIZE = 0.01;

export function isUsableAspect(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function isUsableBox(box: NormalizedBox | null | undefined): box is NormalizedBox {
  return box != null
    && [box.x, box.y, box.width, box.height].every(Number.isFinite)
    && box.width > 0
    && box.height > 0;
}

/**
 * 장면 안에서 목표 비율(레퍼런스 비율)을 가진 가장 큰 가운데 틀을 구한다.
 * 레퍼런스가 4:5인데 카메라가 3:4면, 위아래를 조금 잘라 낸 틀 안에서만 비교한다.
 */
export function fitGuideFrame(frameAspect: number, targetAspect: number): NormalizedBox {
  if (!isUsableAspect(frameAspect) || !isUsableAspect(targetAspect)) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  if (targetAspect < frameAspect) {
    const width = targetAspect / frameAspect;
    return { x: (1 - width) / 2, y: 0, width, height: 1 };
  }
  const height = frameAspect / targetAspect;
  return { x: 0, y: (1 - height) / 2, width: 1, height };
}

/** 관측값을 비교 틀 기준 좌표로 옮긴다. 틀 밖으로 나간 관절은 버리고, 사람 틀은 잘라 낸다. */
export function projectIntoGuide(observation: Observation, targetAspect: number): ProjectedObservation {
  const guide = fitGuideFrame(observation.frameAspect, targetAspect);
  const toGuideX = (x: number) => (x - guide.x) / guide.width;
  const toGuideY = (y: number) => (y - guide.y) / guide.height;

  const landmarks: Observation['landmarks'] = {};
  const allLandmarks: Observation['landmarks'] = {};
  for (const [joint, point] of Object.entries(observation.landmarks) as [PoseJoint, NormalizedPoint | undefined][]) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const x = toGuideX(point.x);
    const y = toGuideY(point.y);
    allLandmarks[joint] = { x, y, confidence: point.confidence };
    if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    landmarks[joint] = { x, y, confidence: point.confidence };
  }

  let person: NormalizedBox | null = null;
  let clippedVertically = false;
  let fullPersonHeight: number | null = null;
  let clippedHorizontally = false;
  let fullPersonWidth: number | null = null;
  let fullPerson: NormalizedBox | null = null;
  const edges: EdgeContact = { top: false, bottom: false, left: false, right: false };
  if (isUsableBox(observation.person)) {
    clippedVertically = observation.person.y <= EDGE_MARGIN
      || observation.person.y + observation.person.height >= 1 - EDGE_MARGIN;
    fullPersonHeight = observation.person.height / guide.height;
    clippedHorizontally = observation.person.x <= EDGE_MARGIN
      || observation.person.x + observation.person.width >= 1 - EDGE_MARGIN;
    fullPersonWidth = observation.person.width / guide.width;
    const rawLeft = toGuideX(observation.person.x);
    const rawTop = toGuideY(observation.person.y);
    const rawRight = toGuideX(observation.person.x + observation.person.width);
    const rawBottom = toGuideY(observation.person.y + observation.person.height);
    fullPerson = { x: rawLeft, y: rawTop, width: rawRight - rawLeft, height: rawBottom - rawTop };
    const left = Math.max(0, rawLeft);
    const top = Math.max(0, rawTop);
    const right = Math.min(1, rawRight);
    const bottom = Math.min(1, rawBottom);
    if (right - left >= MIN_BOX_SIZE && bottom - top >= MIN_BOX_SIZE) {
      person = { x: left, y: top, width: Math.min(right - left, 1 - left), height: Math.min(bottom - top, 1 - top) };
      edges.left = rawLeft <= EDGE_MARGIN;
      edges.top = rawTop <= EDGE_MARGIN;
      edges.right = rawRight >= 1 - EDGE_MARGIN;
      edges.bottom = rawBottom >= 1 - EDGE_MARGIN;
    }
  }

  const projected: ProjectedObservation = {
    frameAspect: isUsableAspect(targetAspect) ? targetAspect : observation.frameAspect,
    person,
    landmarks,
    edges,
    allLandmarks,
    clippedVertically,
    fullPersonHeight,
    clippedHorizontally,
    fullPersonWidth,
    fullPerson,
  };
  if (typeof observation.rollDegrees === 'number' && Number.isFinite(observation.rollDegrees)) {
    projected.rollDegrees = observation.rollDegrees;
  }
  if (observation.pitchDownDegrees != null && Number.isFinite(observation.pitchDownDegrees)) projected.pitchDownDegrees = observation.pitchDownDegrees;
  if (observation.shownZoom != null && Number.isFinite(observation.shownZoom)) projected.shownZoom = observation.shownZoom;
  if (observation.minShownZoom != null && Number.isFinite(observation.minShownZoom)) projected.minShownZoom = observation.minShownZoom;
  if (typeof observation.blur === 'number' && Number.isFinite(observation.blur)) projected.blur = observation.blur;
  return projected;
}
