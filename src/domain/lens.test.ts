import assert from 'node:assert/strict';
import test from 'node:test';
import { focalLengthFrom, referenceLens, activeLensIndex, lensPresets, nextDragZoom, nextPinchZoom, shownZoomLabel } from './lens.ts';

test('아이폰 13처럼 초광각과 광각이 있으면 .5와 1만 나온다', () => {
  assert.deepEqual(lensPresets(true, 1, [2]), [{ label: '.5', zoom: 1 }, { label: '1', zoom: 2 }]);
});

test('망원까지 있으면 망원 배율이 더해진다', () => {
  assert.deepEqual(lensPresets(true, 1, [2, 6]).map((lens) => lens.label), ['.5', '1', '3']);
  assert.deepEqual(lensPresets(false, 1, [2]).map((lens) => lens.label), ['1', '2']);
});

test('렌즈가 하나면 배율 버튼이 없다', () => {
  assert.deepEqual(lensPresets(false, 1, []), []);
});

test('두 손가락 확대는 폰이 되는 범위 안에서만 움직인다', () => {
  assert.equal(nextPinchZoom(2, 1.5, 1, 10), 3);
  assert.equal(nextPinchZoom(2, 0.1, 1, 10), 1);
  assert.equal(nextPinchZoom(2, 100, 1, 10), 10);
  assert.equal(nextPinchZoom(2, Number.NaN, 1, 10), 2);
  assert.equal(nextPinchZoom(2, 0, 1, 10), 2);
});

test('확대 중에는 아래쪽 렌즈 버튼이 켜지고 지금 배율을 보여 준다', () => {
  const lenses = lensPresets(true, 1, [2]);   // 아이폰 13: 카메라 값 1 = 화면 .5, 2 = 화면 1
  assert.deepEqual(lenses.map((lens) => lens.label), ['.5', '1']);
  assert.equal(activeLensIndex(lenses, 1), 0);
  assert.equal(activeLensIndex(lenses, 1.6), 0);
  assert.equal(activeLensIndex(lenses, 2), 1);
  assert.equal(activeLensIndex(lenses, 2.8), 1);
  assert.equal(shownZoomLabel(lenses[1]!, 2, 2), '1');
  assert.equal(shownZoomLabel(lenses[1]!, 2.8, 2), '1.4');
  assert.equal(shownZoomLabel(lenses[0]!, 1.6, 2), '.8');
});

test('배율 버튼을 왼쪽으로 끌면 확대, 오른쪽으로 끌면 축소된다', () => {
  assert.equal(nextDragZoom(2, -100, 400, 1, 10), 4);
  assert.equal(nextDragZoom(2, 100, 400, 1, 10), 1);
  assert.equal(nextDragZoom(2, 0, 400, 1, 10), 2);
  assert.equal(nextDragZoom(2, -1000, 400, 1, 10), 10);
  assert.equal(nextDragZoom(2, 1000, 400, 1, 10), 1);
  assert.equal(nextDragZoom(2, -100, 0, 1, 10), 2);
});

test('사진에 적힌 초점거리로 레퍼런스 렌즈를 고른다', () => {
  assert.equal(referenceLens(13), 0.5);
  assert.equal(referenceLens(14), 0.5);
  assert.equal(referenceLens(24), 1);
  assert.equal(referenceLens(26), 1);
  assert.equal(referenceLens(52), 2);
  assert.equal(referenceLens(85), 2);
  for (const bad of [null, undefined, 0, NaN, 5000]) assert.equal(referenceLens(bad), null);
});

test('사진 정보에서 초점거리만 꺼낸다', () => {
  assert.equal(focalLengthFrom({ FocalLenIn35mmFilm: 26, GPSLatitude: 37 }), 26);
  assert.equal(focalLengthFrom({ FocalLengthIn35mmFilm: '13' }), 13);
  for (const none of [null, undefined, {}, { FocalLenIn35mmFilm: 'x' }, { FocalLenIn35mmFilm: 0 }]) assert.equal(focalLengthFrom(none), null);
});
