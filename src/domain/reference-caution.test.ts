import assert from 'node:assert/strict';
import test from 'node:test';
import { CAUTION_PHRASES } from './phrases.ts';
import { referenceCaution } from './reference-caution.ts';
import { fakeObservation } from './test-observations.ts';

const BOX = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };

test('한 사람이 또렷한 보통 사진에는 주의가 없다', () => {
  assert.equal(referenceCaution(fakeObservation({ box: BOX })), null);
});

test('9:16보다 길쭉하면 화면 캡처로 본다', () => {
  assert.equal(referenceCaution({ ...fakeObservation({ box: BOX }), frameAspect: 0.46 }), 'screenshot');
  assert.equal(referenceCaution({ ...fakeObservation({ box: BOX }), frameAspect: 9 / 16 }), null);
});

test('관절이 거의 안 보이면 구도만 안내한다고 알린다', () => {
  assert.equal(referenceCaution({ ...fakeObservation({ box: BOX }), landmarks: {} }), 'no-joints');
  const weak = fakeObservation({ box: BOX });
  for (const point of Object.values(weak.landmarks)) if (point) point.confidence = 0.1;
  assert.equal(referenceCaution(weak), 'no-joints');
});

test('주의마다 문장이 있다', () => {
  for (const caution of ['screenshot', 'no-joints'] as const) assert.ok(CAUTION_PHRASES[caution].length > 0);
});
