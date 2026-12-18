import assert from 'node:assert/strict';
import test from 'node:test';
import { OBSERVATION_VALUES_LENGTH, observationFromValues } from './observation-values.ts';

function sample(overrides: Record<number, number> = {}): number[] {
  const values = new Array<number>(OBSERVATION_VALUES_LENGTH).fill(0);
  [0.75, 1, 0.3, 0.1, 0.4, 0.8].forEach((value, index) => { values[index] = value; });
  for (const [index, value] of Object.entries(overrides)) values[Number(index)] = value;
  return values;
}

test('숫자 줄을 사람 틀과 관절로 바꾼다', () => {
  // 6~8은 코, 마지막 셋은 오른쪽 발목.
  const last = OBSERVATION_VALUES_LENGTH - 3;
  const observation = observationFromValues(sample({ 6: 0.5, 7: 0.16, 8: 0.9, [last]: 0.55, [last + 1]: 0.88, [last + 2]: 0.7 }));
  assert.deepEqual(observation, {
    frameAspect: 0.75,
    person: { x: 0.3, y: 0.1, width: 0.4, height: 0.8 },
    landmarks: {
      nose: { x: 0.5, y: 0.16, confidence: 0.9 },
      rightAnkle: { x: 0.55, y: 0.88, confidence: 0.7 },
    },
  });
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
