import assert from 'node:assert/strict';
import test from 'node:test';
import { dragBox, FULL_BOX, isFullBox, MIN_CROP_SIZE } from './crop-box.ts';

test('모서리를 끌면 그 모서리만 움직이고, 사진 밖으로는 나가지 않는다', () => {
  const box = dragBox(FULL_BOX, 'topLeft', 0.1, 0.2);
  assert.deepEqual(box, { x: 0.1, y: 0.2, width: 0.9, height: 0.8 });
  const out = dragBox(box, 'bottomRight', 0.5, 0.5);
  assert.equal(out.x + out.width, 1);
  assert.equal(out.y + out.height, 1);
});

test('틀은 너무 작아지거나 뒤집히지 않는다', () => {
  const box = dragBox(FULL_BOX, 'topRight', -2, 2);
  assert.ok(Math.abs(box.width - MIN_CROP_SIZE) < 1e-9 && Math.abs(box.height - MIN_CROP_SIZE) < 1e-9, JSON.stringify(box));
  assert.equal(box.x, 0);
});

test('틀 안쪽을 끌면 크기는 그대로 옮겨지고 사진 안에 머문다', () => {
  const start = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
  assert.deepEqual(dragBox(start, 'move', 0.9, -0.9), { x: 0.5, y: 0, width: 0.5, height: 0.5 });
});

test('거의 전체면 자르지 않는 것으로 본다', () => {
  assert.equal(isFullBox(FULL_BOX), true);
  assert.equal(isFullBox({ x: 0.002, y: 0, width: 0.997, height: 1 }), true);
  assert.equal(isFullBox({ x: 0, y: 0.1, width: 1, height: 0.8 }), false);
});
