import type { NormalizedBox } from './pose-comparison.ts';

/** 손으로 자를 때 틀이 이보다 작아지지 않게 한다(사진의 15%). */
export const MIN_CROP_SIZE = 0.15;
export const FULL_BOX: NormalizedBox = { x: 0, y: 0, width: 1, height: 1 };

/** 끄는 곳: 네 모서리 중 하나, 또는 틀 안쪽(틀 전체를 옮긴다). */
export type CropCorner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight' | 'move';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** 끈 만큼 자르는 틀을 바꾼다. dx, dy는 사진 크기에 대한 비율이다. 틀은 사진 밖으로 나가지 않는다. */
export function dragBox(start: NormalizedBox, corner: CropCorner, dx: number, dy: number): NormalizedBox {
  if (corner === 'move') {
    return { ...start, x: clamp(start.x + dx, 0, 1 - start.width), y: clamp(start.y + dy, 0, 1 - start.height) };
  }
  let left = start.x, top = start.y, right = start.x + start.width, bottom = start.y + start.height;
  if (corner === 'topLeft' || corner === 'bottomLeft') left = clamp(left + dx, 0, right - MIN_CROP_SIZE);
  else right = clamp(right + dx, left + MIN_CROP_SIZE, 1);
  if (corner === 'topLeft' || corner === 'topRight') top = clamp(top + dy, 0, bottom - MIN_CROP_SIZE);
  else bottom = clamp(bottom + dy, top + MIN_CROP_SIZE, 1);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** 사진 전체(손가락 떨림 정도는 봐준다)면 자르지 않는다. */
export function isFullBox(box: NormalizedBox): boolean {
  return box.x < 0.005 && box.y < 0.005 && box.x + box.width > 0.995 && box.y + box.height > 0.995;
}
