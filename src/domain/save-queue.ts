/**
 * 앨범에 아직 넣지 못한 사진 목록(DESIGN.md 4번의 "결과").
 * 찍은 사진은 한 장도 빠지면 안 되므로, 저장하지 못한 사진을 여기 두었다가 다음 기회에 찍은 순서대로 다시 저장한다.
 */
export type WaitingPhoto = { uri: string; tries: number };

/** 한 장을 몇 번까지 저장해 보는지. 파일이 사라졌거나 깨진 사진을 끝없이 붙들지 않으려는 것이다. */
export const MAX_SAVE_TRIES = 3;

/** 사진 추가가 꺼져 있을 때. 이 알림은 누르면 설정이 열린다. */
export const SAVE_DENIED_NOTICE = '앨범에 저장하지 못했어요. 여기를 눌러 사진 추가를 허용해 주세요.';
export const SAVE_FAILED_NOTICE = '앨범에 저장하지 못했어요. 저장 공간을 확인해 주세요.';

/** 사진을 목록 끝에 넣는다. 이미 있으면 그대로 둔다(같은 사진이 앨범에 두 번 들어가지 않게). */
export function waitFor(queue: readonly WaitingPhoto[], uri: string): WaitingPhoto[] {
  return queue.some((photo) => photo.uri === uri) ? [...queue] : [...queue, { uri, tries: 0 }];
}

/**
 * 저장을 한 번 해 본 결과를 적는다. 됐으면 목록에서 뺀다. 안 됐으면 횟수를 올리고, MAX_SAVE_TRIES번 안 되면 뺀다.
 * 사진 추가가 꺼져 있어 해 보지도 못한 것은 여기 적지 않는다(사진 탓이 아니므로 허용될 때까지 기다린다).
 */
export function afterTry(queue: readonly WaitingPhoto[], uri: string, ok: boolean): WaitingPhoto[] {
  if (ok) return queue.filter((photo) => photo.uri !== uri);
  return queue.map((photo) => photo.uri === uri ? { ...photo, tries: photo.tries + 1 } : photo).filter((photo) => photo.tries < MAX_SAVE_TRIES);
}
