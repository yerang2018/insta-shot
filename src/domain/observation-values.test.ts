import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSERVATION_VALUES_LENGTH as FULL_LENGTH, observationFromValues } from './observation-values.ts';

// 아래 시험들은 밝기 두 칸이 붙기 전의 줄이다. 그런 줄도 그대로 읽혀야 한다.
const OBSERVATION_VALUES_LENGTH = FULL_LENGTH - 22;

function sample(overrides: Record<number, number> = {}): number[] {
  const values = new Array<number>(OBSERVATION_VALUES_LENGTH).fill(0);
  [0.75, 1, 0.3, 0.1, 0.4, 0.8].forEach((value, index) => { values[index] = value; });
  for (const [index, value] of Object.entries(overrides)) values[Number(index)] = value;
  return values;
}

test('숫자 줄을 사람 틀과 관절로 바꾼다', () => {
  // 6~8은 코, 그다음은 관절, 오른쪽 발목 셋 뒤가 흐림, 맨 끝 넷은 읽은 부분.
  const last = OBSERVATION_VALUES_LENGTH - 8;
  const observation = observationFromValues(sample({ 6: 0.5, 7: 0.16, 8: 0.9, [last]: 0.55, [last + 1]: 0.88, [last + 2]: 0.7, [last + 3]: 0.31 }));
  assert.deepEqual(observation, {
    frameAspect: 0.75,
    person: { x: 0.3, y: 0.1, width: 0.4, height: 0.8 },
    landmarks: {
      nose: { x: 0.5, y: 0.16, confidence: 0.9 },
      rightAnkle: { x: 0.55, y: 0.88, confidence: 0.7 },
    },
    blur: 0.31,
  });
});

test('흐림을 못 쟀으면(-1) 값을 넣지 않는다', () => {
  const observation = observationFromValues(sample({ [OBSERVATION_VALUES_LENGTH - 5]: -1 }));
  assert.ok(observation && !('blur' in observation));
});

test('사진의 띠를 잘라 냈으면 읽은 부분을 함께 넘긴다', () => {
  const n = OBSERVATION_VALUES_LENGTH;
  assert.deepEqual(observationFromValues(sample({ [n - 4]: 0, [n - 3]: 0.09, [n - 2]: 1, [n - 1]: 0.82 }))?.content, { x: 0, y: 0.09, width: 1, height: 0.82 });
  // 전체를 읽었으면(0, 0, 1, 1) 넣지 않는다.
  assert.equal(observationFromValues(sample({ [n - 2]: 1, [n - 1]: 1 }))?.content, undefined);
});

test('사람이 없으면 person이 null이다', () => {
  assert.equal(observationFromValues(sample({ 1: 0 }))?.person, null);
});

test('건너뛴 장면(빈 줄)이나 깨진 줄은 null이다', () => {
  assert.equal(observationFromValues([]), null);
  assert.equal(observationFromValues(sample().slice(1)), null);
  assert.equal(observationFromValues(sample({ 2: Number.NaN })), null);
  assert.equal(observationFromValues(sample({ 0: 0 })), null);
});

test('끝의 밝기 두 칸을 읽는다. 못 쟀으면(-1) 넣지 않는다', () => {
  const full = (person: number, back: number) => [...sample(), person, back];
  assert.equal(full(0.4, 0.7).length, FULL_LENGTH - 20);
  assert.deepEqual(observationFromValues(full(0.4, 0.7))?.light, { person: 0.4, back: 0.7 });
  assert.equal(observationFromValues(full(-1, -1))?.light, undefined);
  assert.equal(observationFromValues([...sample(), 0.4]), null);
});

test('끝의 얼굴 열 칸을 읽는다: 얼굴 틀, roll·yaw·pitch(도), 품질, 뒤집힘', () => {
  const row = (face: number[]) => [...sample(), 0.4, 0.7, ...face];
  const read = observationFromValues(row([1, 0.3, 0.2, 0.4, 0.3, 12, -20, 15, 0.45, 1]));
  assert.equal(row([]).length + 20, FULL_LENGTH);
  assert.deepEqual(read?.face, { box: { x: 0.3, y: 0.2, width: 0.4, height: 0.3 }, roll: 12, yaw: -20, pitch: 15, quality: 0.45 });
  assert.equal(read?.mirrored, true);
  // 얼굴이 없으면(0) face가 없고, 품질을 못 쟀으면(-1) quality가 없다.
  const none = observationFromValues(row([0, 0, 0, 0, 0, 0, 0, 0, -1, 0]));
  assert.ok(none && !('face' in none));
  assert.equal(none?.mirrored, false);
  assert.ok(!('quality' in observationFromValues(row([1, 0.3, 0.2, 0.4, 0.3, 0, 0, 0, -1, 0]))!.face!));
  // 예전 줄에는 face도 mirrored도 없다.
  assert.ok(!('mirrored' in observationFromValues([...sample(), 0.4, 0.7])!));
  assert.equal(observationFromValues(row([1, 0.3])), null);
});

test('끝의 얼굴 밝기 두 칸(얼굴 안, 화면 전체)을 읽는다. 못 쟀으면(-1) 넣지 않고, 59칸 줄도 읽는다', () => {
  const face = [1, 0.3, 0.2, 0.4, 0.3, 12, -20, 15, 0.45, 0];
  const row = (...light: number[]) => [...sample(), 0.4, 0.7, ...face, ...light];
  assert.equal(row(0.3, 0.6).length + 8, FULL_LENGTH);
  assert.deepEqual(observationFromValues(row(0.3, 0.6))?.face?.light, { face: 0.3, frame: 0.6 });
  assert.equal(observationFromValues(row(-1, -1))?.face?.light, undefined);
  const old = observationFromValues(row());
  assert.equal(old?.face?.yaw, -20);
  assert.equal(old?.face?.light, undefined);
});

test('끝의 얼굴 비율 네 칸(있음, lower, side, wide)을 읽고, 뒤집으면 side만 부호가 바뀐다', async () => {
  const { mirrorObservation } = await import('./observation.ts');
  const face = [1, 0.3, 0.2, 0.4, 0.3, 12, -20, 15, 0.45, 0, 0.3, 0.6];
  const row = (...shape: number[]) => [...sample(), 0.4, 0.7, ...face, ...shape];
  assert.equal(row(1, 0.5, -0.4, 1.3).length + 4, FULL_LENGTH);
  const read = observationFromValues(row(1, 0.5, -0.4, 1.3))!;
  assert.deepEqual(read.face?.shape, { lower: 0.5, side: -0.4, wide: 1.3 });
  assert.deepEqual(mirrorObservation(read).face?.shape, { lower: 0.5, side: 0.4, wide: 1.3 });
  assert.equal(observationFromValues(row(0, 0, 0, 0))?.face?.shape, undefined);
  assert.equal(observationFromValues(row())?.face?.shape, undefined);
});

test('끝의 세로 인상 네 칸(있음, jaw, noseL, eyeMouth)을 읽고, 뒤집어도 그대로다', async () => {
  const { mirrorObservation } = await import('./observation.ts');
  const face = [1, 0.3, 0.2, 0.4, 0.3, 12, -20, 15, 0.45, 0, 0.3, 0.6, 1, 0.5, -0.4, 1.3];
  const row = (...look: number[]) => [...sample(), 0.4, 0.7, ...face, ...look];
  assert.equal(row(1, 0.8, 0.35, 0.52).length, FULL_LENGTH);
  const read = observationFromValues(row(1, 0.8, 0.35, 0.52))!;
  assert.deepEqual(read.face?.shape, { lower: 0.5, side: -0.4, wide: 1.3, jaw: 0.8, noseL: 0.35, eyeMouth: 0.52 });
  assert.deepEqual(mirrorObservation(read).face?.shape, { lower: 0.5, side: 0.4, wide: 1.3, jaw: 0.8, noseL: 0.35, eyeMouth: 0.52 });
  assert.deepEqual(observationFromValues(row(0, 0, 0, 0))?.face?.shape, { lower: 0.5, side: -0.4, wide: 1.3 });
  assert.deepEqual(observationFromValues(row())?.face?.shape, { lower: 0.5, side: -0.4, wide: 1.3 });
  const noShape = [...face.slice(0, 12), 0, 0, 0, 0];
  assert.equal(observationFromValues([...sample(), 0.4, 0.7, ...noShape, 1, 0.8, 0.35, 0.52])?.face?.shape, undefined);
});
