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

test('거꾸로 들면 안내를 180도 돌리고, 기울기는 그 자세를 기준으로 잰다', () => {
  for (const [degrees, roll] of [[180, 0], [185, 5], [175, -5], [-175, 5]] as const) {
    const tilt = readTilt(...gravity(degrees), 0.75);
    near(tilt.rollDegrees, roll);
    assert.equal(tilt.screenRotation, 180);
  }
});

test('폰을 눕혀서 방향이 애매하면 직전 방향을 지킨다', () => {
  assert.equal(readTilt(-0.4, 0, 4 / 3).screenRotation, 90);
  for (const previous of [90, -90] as const) for (const x of [0.02, -0.02]) {
    assert.equal(readTilt(x, -0.98, 4 / 3, previous).screenRotation, previous);
  }
  assert.equal(readTilt(0.1, 0.1, 0.75, 180).screenRotation, 180);
});

test('카메라 장면이 안 들어오면 센서만으로 방향을 정한다', () => {
  assert.equal(readTilt(...gravity(88), null).screenRotation, -90);
  assert.equal(readTilt(...gravity(-88), null).screenRotation, 90);
  assert.equal(readTilt(...gravity(3), null, 90).screenRotation, 0);
});

test('폰이 바닥을 보면 기울기를 말하지 않는다', () => {
  assert.equal(readTilt(0.1, -0.1, 0.75).rollDegrees, null);
  assert.equal(readTilt(Number.NaN, 0, 0.75).rollDegrees, null);
});

test('폰이 눕는 쪽에 가까우면 거꾸로 든 것으로 보지 않는다', () => {
  assert.equal(readTilt(0, 0.4, 0.75, 0, -0.9).screenRotation, 0);
  assert.equal(readTilt(0, 0.8, 0.75, 0, -0.5).screenRotation, 180);
});

test('대각선으로 들고 흔들려도 세로와 가로를 오가지 않는다', () => {
  for (const degrees of [43, 45, 47]) {
    assert.equal(readTilt(...gravity(degrees), null, 0).screenRotation, 0);
    assert.equal(readTilt(...gravity(degrees), null, -90).screenRotation, -90);
  }
});

test('뒤 카메라가 내려다보는 각도를 잰다: 세우면 0, 바닥을 보면 90, 올려다보면 음수', () => {
  const pitched = (down: number): [number, number, number, 0, number] => [0, -Math.cos(down * Math.PI / 180), 0.75, 0, -Math.sin(down * Math.PI / 180)];
  for (const down of [0, 13, 57, 90, -7]) near(readTilt(...pitched(down)).pitchDownDegrees, down);
  // 폰을 가로로 들어도, 센서 세기가 1이 아니어도 같은 각도다.
  near(readTilt(1.02 * Math.cos(0.3), 0, 4 / 3, 0, -1.02 * Math.sin(0.3)).pitchDownDegrees, 0.3 * 180 / Math.PI);
  assert.equal(readTilt(NaN, NaN, 0.75).pitchDownDegrees, null);
  assert.equal(readTilt(0, 0, 0.75).pitchDownDegrees, null);
});
