import assert from 'node:assert/strict';
import test from 'node:test';
import { lensPresets } from './lens.ts';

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
