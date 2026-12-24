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
};

export type Stage = 'references' | 'check' | 'camera' | 'review';
export type Session = {
  references: Photo[];
  scene: Photo | null;
  stage: Stage;
};

export const initialSession: Session = {
  references: [],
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
      return state.references.length >= MIN_REFERENCES ? { ...state, stage: 'camera' } : state;
    case 'captured':
      return state.stage === 'camera' && state.references.length >= MIN_REFERENCES
        // 기본 카메라처럼 찍은 뒤에도 촬영 화면에 머문다. 비교 화면은 왼쪽 아래 사진을 눌러 연다.
        ? { ...state, scene: action.photo }
        : state;
    case 'open-review':
      return state.stage === 'camera' && state.scene ? { ...state, stage: 'review' } : state;
    case 'retake':
      // Keep the previous shot until the replacement is successfully captured.
      return state.scene && state.references.length >= MIN_REFERENCES
        ? { ...state, stage: 'camera' }
        : state;
    case 'back':
      return {
        ...state,
        stage: state.stage === 'camera' ? 'check' : state.stage === 'review' ? 'camera' : 'references',
      };
    case 'reset':
      return { references: [], scene: null, stage: 'references' };
  }
}
