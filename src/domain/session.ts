import type { CompositionPick } from './compositions.ts';
import type { NormalizedBox } from './pose-comparison.ts';

export const MIN_REFERENCES = 1;
export const MAX_REFERENCES = 10;

export type Photo = {
  id: string;
  uri: string;
  width: number;
  height: number;
  /** 사진 파일에 적힌 초점거리(35mm 필름 기준). 없으면 null. */
  focalLength35mm?: number | null;
  /** 잘라 낸 사진이면 자르기 전 원본. 손으로 다시 자르거나 원본으로 되돌릴 때 쓴다. */
  original?: { uri: string; width: number; height: number };
  /** 원본에서 잘라 낸 부분(0~1). */
  crop?: NormalizedBox;
  /** 손으로 자르거나 원본으로 되돌린 사진. 자동 자르기를 다시 하지 않는다. */
  manual?: boolean;
  /** 앞 카메라로 찍은 사진. 좌우가 뒤집혀 있어 아직 레퍼런스와 비교하지 않는다. */
  selfie?: boolean;
  /** 추천 구도를 따라 찍은 사진이면 그때의 구도. 찍은 뒤 평가할 때 쓴다. 테마로 찍었으면 테마와 대표 구도의 이름표도 함께 있다. */
  composition?: CompositionPick & { themeId?: string; cardId?: string };
  /** 셔터를 누른 순간의 기울기 센서 값(도). 사진만 보고는 알 수 없어서 적어 둔다. 좌우로 기운 각도와 아래로 내려다본 각도. */
  tilt?: { rollDegrees: number | null; pitchDownDegrees: number | null };
};

export type Stage = 'references' | 'check' | 'camera' | 'review';
export type Session = {
  references: Photo[];
  /** reference 레퍼런스를 따라 찍기, recommend 레퍼런스 없이 추천 구도로 찍기. */
  mode: 'reference' | 'recommend';
  /** 테마로 찍을 때 고른 테마(DESIGN.md 12-2번). 테마 없이 추천 구도로 찍거나 레퍼런스를 따라 찍을 때는 null. */
  themeId: string | null;
  /** 셀카로 들어왔는지(DESIGN.md 12-3번). 카메라를 앞 카메라로 연다. 안내는 어떤 방식이든 앞 카메라면 셀카 안내다. */
  selfie: boolean;
  scene: Photo | null;
  stage: Stage;
};

export const initialSession: Session = {
  references: [],
  mode: 'reference',
  themeId: null,
  selfie: false,
  scene: null,
  stage: 'references',
};

export type Action =
  | { type: 'add'; photos: Photo[] }
  | { type: 'remove'; id: string }
  /** 레퍼런스를 다른 사진으로 바꾼다. 화면 캡처의 띠를 잘라 낸 사진으로 바꿀 때 쓴다. */
  | { type: 'replace'; id: string; photo: Photo }
  | { type: 'open-check' }
  | { type: 'open-camera' }
  /** 레퍼런스 없이 추천 구도로 찍는다. 고른 레퍼런스가 있어도 그대로 남아 있다. */
  | { type: 'open-recommend' }
  | { type: 'open-selfie' }
  /** 테마를 골라 바로 찍는다. 추천 구도와 같은 흐름이고, 구도만 그 테마의 대표 구도에서 고른다. */
  | { type: 'open-theme'; themeId: string }
  | { type: 'captured'; photo: Photo }
  | { type: 'open-review' }
  | { type: 'back' }
  | { type: 'retake' }
  | { type: 'reset' };

export function mergeReferences(existing: Photo[], added: Photo[]): Photo[] {
  const ids = new Set(existing.map((photo) => photo.id));
  const uris = new Set(existing.map((photo) => photo.uri));
  const result = [...existing];
  for (const photo of added) {
    if (result.length >= MAX_REFERENCES) break;
    if (!photo.uri || photo.width <= 0 || photo.height <= 0) continue;
    if (ids.has(photo.id) || uris.has(photo.uri)) continue;
    result.push(photo);
    ids.add(photo.id);
    uris.add(photo.uri);
  }
  return result;
}

const canShoot = (state: Session) => state.mode === 'recommend' || state.references.length >= MIN_REFERENCES;

export function sessionReducer(state: Session, action: Action): Session {
  switch (action.type) {
    case 'add':
      return { ...state, references: mergeReferences(state.references, action.photos) };
    case 'replace':
      return { ...state, references: state.references.map((photo) => photo.id === action.id ? action.photo : photo) };
    case 'remove': {
      const references = state.references.filter((photo) => photo.id !== action.id);
      return {
        ...state,
        references,
        stage: references.length < MIN_REFERENCES ? 'references' : state.stage,
      };
    }
    case 'open-check':
      return state.references.length >= MIN_REFERENCES ? { ...state, stage: 'check' } : state;
    case 'open-camera':
      return state.references.length >= MIN_REFERENCES ? { ...state, mode: 'reference', themeId: null, selfie: false, stage: 'camera' } : state;
    case 'open-recommend':
      return { ...state, mode: 'recommend', themeId: null, selfie: false, stage: 'camera' };
    case 'open-selfie':
      // 레퍼런스가 없어도 찍을 수 있어야 하니 추천 방식으로 연다. 뒤 카메라로 돌리면 추천 구도 안내가 나온다.
      return { ...state, mode: 'recommend', themeId: null, selfie: true, stage: 'camera' };
    case 'open-theme':
      return { ...state, mode: 'recommend', themeId: action.themeId, selfie: false, stage: 'camera' };
    case 'captured':
      return state.stage === 'camera' && canShoot(state)
        // 기본 카메라처럼 찍은 뒤에도 촬영 화면에 머문다. 비교 화면은 왼쪽 아래 사진을 눌러 연다.
        ? { ...state, scene: action.photo }
        : state;
    case 'open-review':
      return state.stage === 'camera' && state.scene ? { ...state, stage: 'review' } : state;
    case 'retake':
      // Keep the previous shot until the replacement is successfully captured.
      return state.scene && canShoot(state)
        ? { ...state, stage: 'camera' }
        : state;
    case 'back':
      return {
        ...state,
        stage: state.stage === 'camera' ? (state.mode === 'recommend' ? 'references' : 'check') : state.stage === 'review' ? 'camera' : 'references',
      };
    case 'reset':
      return initialSession;
  }
}
