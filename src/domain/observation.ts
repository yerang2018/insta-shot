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
  /** 주인공의 얼굴. 못 찾았으면 없다. */
  face?: ObservedFace;
  /**
   * VisionCamera Frame.isMirrored 그대로(사진에는 없다). "이 장면을 아직 좌우로 뒤집어야 출력(미리보기)과 같아진다"는 뜻이다.
   * 장면 자체가 뒤집혔다는 뜻이 아니다. 앞 카메라 + enablePhysicalBufferRotation + mirrorMode 'on'이면
   * 장면이 이미 미리보기처럼 거울로 들어오므로 늘 false다. 그러니 true일 때만 mirrorObservation을 한 번 쓴다.
   * mirrorMode 'auto'는 쓰지 않는다. 그때 VisionCamera는 isMirrored를 늘 false로 주지만 앞 카메라 장면은 뒤집히지 않고 들어온다(2026-12-26).
   */
  mirrored?: boolean;
  /** 사진에서 실제로 읽은 부분(0~1). 화면 캡처의 위아래 띠를 잘라 냈을 때만 있다. 다른 좌표는 모두 이 안을 기준으로 한다. */
  content?: NormalizedBox;
  /** 지금 카메라 배율(화면에 보이는 값, 1배가 1). 사진에는 없다. */
  shownZoom?: number;
  /** 이 폰에서 가장 넓게 찍는 배율(화면에 보이는 값). */
  minShownZoom?: number;
};

/**
 * 얼굴 하나. box는 사람 틀과 같은 좌표(0~1, 왼쪽 위가 0). 각도는 도 단위이고 장면에 보이는 그대로 잰다.
 * - roll: 머리 꼭대기가 장면의 오른쪽으로 기울면 +.
 * - yaw: 코가 장면의 오른쪽을 향하면 +.
 * - pitch: Apple Vision 값 그대로. 부호(고개를 들면 +인지 -인지)는 아직 폰에서 확인하지 않았다.
 *   2026-12-26 셀카 7장은 턱을 당긴 사진도 든 사진도 +11~+26이었다. 쓸 때는 절대값보다 사진끼리의 차이로 쓴다.
 * - quality: Vision 얼굴 품질(0~1). 흐리거나 가려지거나 옆을 보면 낮다. 7장은 0.38~0.51.
 * - light: 얼굴 틀 안의 평균 밝기와 장면 전체의 평균 밝기(0~1). 사람 틀이 화면 전체가 되는 셀카에서도 잴 수 있다.
 * - shape: 보이는 얼굴 비율(윤곽 점). 두 눈이 수평이 되게 세우고 장면 가로세로 비를 반영해 잰다. 윤곽을 못 찾으면 없다.
 *   lower = (입 가운데~턱 끝) ÷ (두 눈 가운데~입 가운데). 위에서 찍거나 턱을 당기면 작아진다. 18장 0.27~0.75.
 *   side = ln((코~왼쪽 윤곽) ÷ (코~오른쪽 윤곽)). 정면 0, yaw와 같은 부호, ±2.5에서 자름.
 *   wide = 윤곽의 가장 넓은 폭 ÷ (두 눈 가운데~턱 끝). 18장 1.12~1.52.
 *   좌우로 뒤집어 다시 재면 lower는 보통 0.015(최대 0.07), wide는 0.03(최대 0.11) 흔들린다. 각도(roll·yaw)보다 훨씬 안정적이다.
 *   아래 셋은 폰 높이로 바뀌는 세로 인상이다. 품질 0.1 이상, |yaw|·|roll| 45도 아래이고 눈썹 점이 잡힐 때만 있다. 얼굴 길이 = 눈썹 맨 위~턱 끝.
 *   jaw = 입 높이의 윤곽 폭 ÷ 가장 넓은 폭(위에서 찍으면 작아짐, 셀카 45장 가운데 0.79, pitch와 상관 -0.63, 뒤집기 흔들림 0.02/90% 0.06).
 *   noseL = (두 눈 가운데~코끝) ÷ 얼굴 길이(위에서 찍으면 커짐, 가운데 0.35, 상관 +0.69, 흔들림 0.011/0.05).
 *   eyeMouth = (두 눈 가운데~입 가운데) ÷ 얼굴 길이(위에서 찍으면 커짐, 가운데 0.52, 상관 +0.64, 흔들림 0.012/0.042).
 * 같은 사진을 좌우로 뒤집어 재면 roll과 yaw는 부호만 바뀌어야 하지만 실제로는 10~15도쯤 흔들린다. 5도 단위의 판정에는 쓰지 않는다.
 */
export type ObservedFace = { box: NormalizedBox; roll: number; yaw: number; pitch: number; quality?: number; light?: { face: number; frame: number };
  shape?: { lower: number; side: number; wide: number; jaw?: number; noseL?: number; eyeMouth?: number } };

/**
 * 좌우로 뒤집은 관측값. x는 1-x로, 왼쪽·오른쪽 관절은 서로 바꾸고, roll·yaw·shape.side는 부호를 바꾼다. pitch, 밝기, lower, wide, jaw, noseL, eyeMouth는 그대로.
 * 폰 기울기 rollDegrees도 화면 기준이라 부호를 바꾼다. mirrored 표시는 뒤집는다.
 */
export function mirrorObservation(observation: Observation): Observation {
  const flipBox = (box: NormalizedBox): NormalizedBox => ({ ...box, x: 1 - box.x - box.width });
  const landmarks: Observation['landmarks'] = {};
  for (const [joint, point] of Object.entries(observation.landmarks) as [PoseJoint, NormalizedPoint | undefined][]) {
    if (!point) continue;
    const other = (joint.startsWith('left') ? `right${joint.slice(4)}` : joint.startsWith('right') ? `left${joint.slice(5)}` : joint) as PoseJoint;
    landmarks[other] = { ...point, x: 1 - point.x };
  }
  const mirrored: Observation = { ...observation, person: observation.person && flipBox(observation.person), landmarks, mirrored: !observation.mirrored };
  if (observation.face) {
    mirrored.face = { ...observation.face, box: flipBox(observation.face.box), roll: -observation.face.roll, yaw: -observation.face.yaw };
    if (observation.face.shape) mirrored.face.shape = { ...observation.face.shape, side: -observation.face.shape.side };
  }
  if (observation.content) mirrored.content = flipBox(observation.content);
  if (observation.rollDegrees != null) mirrored.rollDegrees = -observation.rollDegrees;
  return mirrored;
}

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
  if (observation.face && isUsableBox(observation.face.box)) {
    // 얼굴 틀은 비교 틀 기준으로 옮기되 자르지 않는다(틀 밖으로 조금 나간 얼굴도 크기와 자리를 잴 수 있게).
    const { box } = observation.face;
    projected.face = { ...observation.face, box: { x: toGuideX(box.x), y: toGuideY(box.y), width: box.width / guide.width, height: box.height / guide.height } };
  }
  if (observation.light) projected.light = observation.light;
  if (observation.mirrored != null) projected.mirrored = observation.mirrored;
  return projected;
}
