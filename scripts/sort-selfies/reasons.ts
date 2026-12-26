/**
 * 셀카가 괜찮은 이유와 안 괜찮은 이유(예랑님 2026-12-27 00:37). 화면(page.html), 서버, 비교 도구가 같은 목록을 쓴다.
 * measures는 그 이유와 이어 볼 숫자다(compare.ts의 이름). 빈 것은 앱이 아직 재지 못하는 이유다.
 */
export type Reason = { id: string; label: string; key: string; measures: string[] };

export const BAD_REASONS: Reason[] = [
  { id: 'face-round', label: '얼굴이 둥글게 나옴', key: 'Digit1', measures: ['wide', 'jaw', 'lower', 'pitch'] },
  { id: 'face-long', label: '얼굴이 길게 나옴', key: 'Digit2', measures: ['wide', 'jaw', 'lower', 'pitch'] },
  { id: 'mid-long', label: '중안부가 길게 나옴', key: 'Digit3', measures: ['noseL', 'eyeMouth', 'lower', 'pitch'] },
  { id: 'from-above', label: '너무 위에서 찍음', key: 'Digit4', measures: ['pitch'] },
  { id: 'from-below', label: '너무 아래에서 찍음', key: 'Digit5', measures: ['pitch'] },
  { id: 'turned', label: '고개를 너무 돌리거나 기울임', key: 'Digit6', measures: ['turn', 'tilt'] },
  { id: 'face-big', label: '얼굴이 너무 크게 나옴', key: 'Digit7', measures: ['size'] },
  { id: 'face-small', label: '여백이 너무 많음', key: 'Digit8', measures: ['size'] },
  { id: 'off-place', label: '얼굴 자리가 치우침', key: 'Digit9', measures: ['side', 'height'] },
  { id: 'light', label: '빛이 별로', key: 'Digit0', measures: ['light', 'contrast'] },
  { id: 'expression', label: '표정이 별로', key: 'KeyQ', measures: [] },
  { id: 'other', label: '기타', key: 'KeyW', measures: [] },
];

export const GOOD_REASONS: Reason[] = [
  { id: 'good-shape', label: '얼굴형이 예쁘게 나옴', key: 'Digit1', measures: ['wide', 'jaw', 'lower', 'pitch'] },
  { id: 'good-mid', label: '중안부가 짧아 보임', key: 'Digit2', measures: ['noseL', 'eyeMouth', 'lower', 'pitch'] },
  { id: 'good-angle', label: '각도가 좋음', key: 'Digit3', measures: ['pitch', 'turn', 'tilt'] },
  { id: 'good-frame', label: '얼굴 크기와 여백이 좋음', key: 'Digit4', measures: ['size', 'side', 'height'] },
  { id: 'good-light', label: '빛이 좋음', key: 'Digit5', measures: ['light', 'contrast'] },
  { id: 'good-expression', label: '표정이 좋음', key: 'Digit6', measures: [] },
  { id: 'good-other', label: '기타', key: 'Digit7', measures: [] },
];

/** 앱이 재지 못하는 이유로만 떨어진 사진. 각도 때문에 떨어진 것이 아니므로 숫자를 견줄 때 뺀다. */
export const UNMEASURED = new Set(BAD_REASONS.filter((reason) => !reason.measures.length).map((reason) => reason.id));

export function knownReasons(choice: string, ids: unknown): string[] {
  const list = choice === 'good' ? GOOD_REASONS : choice === 'bad' ? BAD_REASONS : [];
  return Array.isArray(ids) ? list.map((reason) => reason.id).filter((id) => ids.includes(id)) : [];
}
