import assert from 'node:assert/strict';
import test from 'node:test';
import { compareOne, compareSamples, onlyUnmeasured, valuesOf, type Sample } from './sort-selfies/compare.ts';

const sample = (group: string, good: boolean, values: Sample['values'], reasons: string[] = []): Sample => ({ group, good, values, reasons });
/** 들쭉날쭉하지만 늘 같은 값. */
const wobble = (i: number) => ((i * 7919) % 101) / 101 - 0.5;

test('아래에서 찍어 떨어진 사진은 위아래 각도가 두 쪽을 가른다', () => {
  const samples = Array.from({ length: 40 }, (_, i) => sample(i % 2 ? 'a' : 'b', i < 20, { pitch: (i < 20 ? 14 : 2) + wobble(i) * 8, tilt: 5 + wobble(i * 3 + 1) * 6 }));
  const [first, second] = compareSamples(samples);
  assert.equal(first!.measure, 'pitch'); assert.equal(first!.badHigher, false);
  assert.ok(first!.split > 0.95 && first!.chance < 0.01 && first!.within! > 0.95);
  assert.ok(second!.chance > 0.05, `상관없는 숫자의 우연 확률 ${second!.chance}`);
});

test('생김새만 다르면 같은 사람끼리 견준 값은 갈리지 않는다', () => {
  // a는 얼굴이 넓고 거의 다 떨어졌고, b는 좁고 거의 다 붙었다. 한 사람 안에서는 폭과 판단이 상관없다.
  const samples = Array.from({ length: 60 }, (_, i) => { const a = i < 30; return sample(a ? 'a' : 'b', a ? i % 5 === 0 : i % 5 !== 0, { wide: (a ? 1.5 : 1.2) + wobble(i) * 0.04 }); });
  const one = compareOne(samples, 'wide')!;
  assert.ok(one.split > 0.7, `전체 ${one.split}`);
  assert.ok(Math.abs(one.within! - 0.5) < 0.15, `같은 사람끼리 ${one.within}`);
});

test('사진이 적으면 견주지 않고, 표정으로만 떨어진 사진은 가려낸다', () => {
  assert.equal(compareOne(Array.from({ length: 12 }, (_, i) => sample('a', i < 7, { pitch: i })), 'pitch'), null);
  assert.equal(onlyUnmeasured(sample('a', false, {}, ['expression'])), true);
  assert.equal(onlyUnmeasured(sample('a', false, {}, ['expression', 'from-below'])), false);
  assert.equal(onlyUnmeasured(sample('a', false, {})), false, '이유를 비워 둔 사진은 남긴다');
});

test('읽은 값에서 견줄 숫자를 뽑는다', () => {
  const values = valuesOf({ frameAspect: 0.75, face: { box: { x: 0.5, y: 0.2, width: 0.3, height: 0.4 }, roll: -8, yaw: -20, pitch: 12, quality: 0.5, light: { face: 0.6, frame: 0.4 }, shape: { lower: 0.45, side: 0, wide: 1.3, jaw: 0.7, noseL: 0.38, eyeMouth: 0.52 } } });
  assert.equal(values.turn, 20); assert.equal(values.tilt, 8); assert.equal(values.pitch, 12);
  assert.ok(Math.abs(values.size! - 0.4) < 1e-9 && Math.abs(values.side! - 0.15) < 1e-9 && Math.abs(values.contrast! - 0.2) < 1e-9);
  assert.equal(values.wide, 1.3);
  const wide = valuesOf({ frameAspect: 1.33, face: { box: { x: 0.4, y: 0.2, width: 0.2, height: 0.5 }, roll: 3, yaw: 4, pitch: 9 } });
  assert.equal(wide.pitch, 9); assert.equal(wide.size, undefined, '가로 사진은 각도만 견준다');
});
