import type { NormalizedBox, NormalizedPoint, PoseJoint } from './pose-comparison.ts';
import { isUsableAspect, isUsableBox, type Observation } from './observation.ts';

export const RECIPE_VERSION = 1;
export const MIN_LANDMARK_CONFIDENCE = 0.4;
const MIN_SUBJECT_HEIGHT = 0.1;

/** 사진에서 사람이 어디까지 나왔는지. */
export type CropKind = 'full-body' | 'knee-up' | 'waist-up' | 'chest-up' | 'unknown';

export type RecipePlace = { name: string; latitude?: number; longitude?: number };

/**
 * 촬영 레시피: 레퍼런스 한 장을 숫자로 바꾼 카드.
 * 사진 자체는 들어 있지 않다. 그래서 장소별 인기 구도처럼 숫자만 모으는 용도로도 쓸 수 있다.
 */
export type Recipe = {
  version: typeof RECIPE_VERSION;
  /** 레퍼런스 사진에서 뽑았는지, 사람이 직접 만든 상황·장소 카드인지. */
  source: 'reference-photo' | 'curated';
  /** 사진 비율(가로 ÷ 세로). 카메라에도 같은 비율의 틀을 씌워서 비교한다. */
  aspect: number;
  /** 사람 틀. */
  subject: NormalizedBox;
  /** 사람이 어디까지 나왔는지. */
  crop: CropKind;
  /** 몸통 길이(어깨 가운데~골반 가운데), 사진 높이를 1로 본 값. 못 재면 null. */
  torsoLength: number | null;
  /** 몸통 가운데의 가로 위치. 못 재면 null(그때는 사람 틀 가운데를 쓴다). */
  torsoCenterX: number | null;
  /** 코의 세로 위치. 못 재면 null(그때는 사람 틀 윗변을 쓴다). */
  noseY: number | null;
  /** 관절 점(사진 좌표). 포즈 비교에 쓴다. */
  landmarks: Partial<Record<PoseJoint, NormalizedPoint>>;
  /** 레퍼런스의 좌우 기울기(도). 사진에서는 알 수 없어 0으로 둔다. */
  rollDegrees: number;
  /** 사람이 붙인 이름. 예: "돌담길 전신". */
  label: string | null;
  /** 장소. 장소별 인기 구도에서 쓴다. */
  place: RecipePlace | null;
};

export type RecipeFailure = 'invalid-frame' | 'no-person' | 'person-too-small';
export type RecipeResult = { ok: true; recipe: Recipe } | { ok: false; reason: RecipeFailure };

export type RecipeOptions = {
  source?: Recipe['source'];
  label?: string | null;
  place?: RecipePlace | null;
};

type Landmarks = Observation['landmarks'];

export function confidentPoint(
  point: NormalizedPoint | null | undefined,
  minConfidence = MIN_LANDMARK_CONFIDENCE,
): point is NormalizedPoint {
  return point != null
    && Number.isFinite(point.x)
    && Number.isFinite(point.y)
    && Number.isFinite(point.confidence)
    && point.confidence >= minConfidence;
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * 몸통 길이. 사람이 무릎이나 허리에서 잘려 있어도 잴 수 있어서 "얼마나 가까이서 찍었나"의 기준으로 쓴다.
 * 가로 좌표는 사진 비율을 곱해 세로와 같은 단위로 맞춘다.
 */
export function torsoLength(landmarks: Landmarks, aspect: number, minConfidence = MIN_LANDMARK_CONFIDENCE): number | null {
  const pairs: [PoseJoint, PoseJoint][] = [['leftShoulder', 'leftHip'], ['rightShoulder', 'rightHip']];
  const lengths = pairs.flatMap(([shoulderName, hipName]) => {
    const shoulder = landmarks[shoulderName];
    const hip = landmarks[hipName];
    if (!confidentPoint(shoulder, minConfidence) || !confidentPoint(hip, minConfidence)) return [];
    return [Math.hypot((shoulder.x - hip.x) * aspect, shoulder.y - hip.y)];
  });
  const length = average(lengths);
  return length != null && length > 0 ? length : null;
}

/** 몸통 가운데의 가로 위치. 팔을 뻗어도 흔들리지 않아서 사람 틀 가운데보다 안정적이다. */
export function torsoCenterX(landmarks: Landmarks, minConfidence = MIN_LANDMARK_CONFIDENCE): number | null {
  const pick = (names: PoseJoint[]) => names.flatMap((name) => {
    const point = landmarks[name];
    return confidentPoint(point, minConfidence) ? [point.x] : [];
  });
  const shoulders = pick(['leftShoulder', 'rightShoulder']);
  const hips = pick(['leftHip', 'rightHip']);
  if (shoulders.length === 0 || hips.length === 0) return null;
  return average([average(shoulders)!, average(hips)!]);
}

/** 어깨 높이(보이는 어깨의 평균 세로 위치). */
export function shoulderY(landmarks: Landmarks, minConfidence = MIN_LANDMARK_CONFIDENCE): number | null {
  const heights = (['leftShoulder', 'rightShoulder'] as PoseJoint[]).flatMap((name) => {
    const point = landmarks[name];
    return confidentPoint(point, minConfidence) ? [point.y] : [];
  });
  return average(heights);
}

/** 몸통 가운데의 세로 위치(어깨 높이와 골반 높이의 가운데). 관절 네 개의 평균이라 코 하나보다 덜 떨린다. */
export function torsoCenterY(landmarks: Landmarks, minConfidence = MIN_LANDMARK_CONFIDENCE): number | null {
  const shoulders = shoulderY(landmarks, minConfidence);
  const hips = average((['leftHip', 'rightHip'] as PoseJoint[]).flatMap((name) => {
    const point = landmarks[name];
    return confidentPoint(point, minConfidence) ? [point.y] : [];
  }));
  return shoulders == null || hips == null ? null : (shoulders + hips) / 2;
}

export function noseY(landmarks: Landmarks, minConfidence = MIN_LANDMARK_CONFIDENCE): number | null {
  const nose = landmarks.nose;
  return confidentPoint(nose, minConfidence) ? nose.y : null;
}

/** 보이는 관절로 사람이 어디까지 나왔는지 가린다. */
export function classifyCrop(landmarks: Landmarks, minConfidence = MIN_LANDMARK_CONFIDENCE): CropKind {
  const visible = (...names: PoseJoint[]) => names.some((name) => {
    const point = landmarks[name];
    return confidentPoint(point, minConfidence) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
  });
  if (visible('leftAnkle', 'rightAnkle')) return 'full-body';
  if (visible('leftKnee', 'rightKnee')) return 'knee-up';
  if (visible('leftHip', 'rightHip')) return 'waist-up';
  if (visible('leftShoulder', 'rightShoulder')) return 'chest-up';
  return 'unknown';
}

/** 레퍼런스의 관측값을 레시피로 바꾼다. */
export function buildRecipe(observation: Observation, options: RecipeOptions = {}): RecipeResult {
  if (!isUsableAspect(observation.frameAspect)) return { ok: false, reason: 'invalid-frame' };
  if (!isUsableBox(observation.person)) return { ok: false, reason: 'no-person' };

  const left = Math.max(0, observation.person.x);
  const top = Math.max(0, observation.person.y);
  const right = Math.min(1, observation.person.x + observation.person.width);
  const bottom = Math.min(1, observation.person.y + observation.person.height);
  if (right <= left || bottom <= top) return { ok: false, reason: 'no-person' };
  if (bottom - top < MIN_SUBJECT_HEIGHT) return { ok: false, reason: 'person-too-small' };

  const landmarks: Landmarks = {};
  for (const [joint, point] of Object.entries(observation.landmarks) as [PoseJoint, NormalizedPoint | undefined][]) {
    if (confidentPoint(point, 0) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1) {
      landmarks[joint] = { x: point.x, y: point.y, confidence: point.confidence };
    }
  }

  return {
    ok: true,
    recipe: {
      version: RECIPE_VERSION,
      source: options.source ?? 'reference-photo',
      aspect: observation.frameAspect,
      subject: { x: left, y: top, width: Math.min(right - left, 1 - left), height: Math.min(bottom - top, 1 - top) },
      crop: classifyCrop(landmarks),
      torsoLength: torsoLength(landmarks, observation.frameAspect),
      torsoCenterX: torsoCenterX(landmarks),
      noseY: noseY(landmarks),
      landmarks,
      rollDegrees: 0,
      label: options.label ?? null,
      place: options.place ?? null,
    },
  };
}
