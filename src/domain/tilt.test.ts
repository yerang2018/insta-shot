import assert from 'node:assert/strict';
import test from 'node:test';
import { readTilt } from './tilt.ts';

const gravity = (clockwiseDegrees: number): [number, number] => {
  const radians = clockwiseDegrees * Math.PI / 180;
  return [Math.sin(radians), -Math.cos(radians)];
};
const near = (actual: number | null, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('똑바로 들면 0도, 윗부분이 오른쪽으로 기울면 양수', () => {
  near(readTilt(...gravity(0), 0.75).rollDegrees, 0);
  near(readTilt(...gravity(5), 0.75).rollDegrees, 5);
  near(readTilt(...gravity(-5), 0.75).rollDegrees, -5);
  assert.equal(readTilt(...gravity(5), 0.75).screenRotation, 0);
});

test('가로로 들면 눕힌 만큼을 빼고 재고, 안내는 반대로 돌린다', () => {
  const right = readTilt(...gravity(94), 4 / 3);
  near(right.rollDegrees, 4);
  assert.equal(right.screenRotation, -90);
  const left = readTilt(...gravity(-92), 4 / 3);
  near(left.rollDegrees, -2);
  assert.equal(left.screenRotation, 90);
});

test('폰이 바닥을 보거나 거꾸로면 기울기를 말하지 않는다', () => {
  assert.equal(readTilt(0.1, -0.1, 0.75).rollDegrees, null);
  assert.equal(readTilt(...gravity(180), 0.75).rollDegrees, null);
  assert.equal(readTilt(Number.NaN, 0, 0.75).rollDegrees, null);
});
