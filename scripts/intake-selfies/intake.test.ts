import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessKind, intakeReading, type PhotoReading } from './intake.ts';

const reading = (face: Partial<NonNullable<PhotoReading['face']>> = {}, frameAspect = 0.75): PhotoReading => ({
  frameAspect,
  face: {
    box: { x: 0.3, y: 0.2, width: 0.4, height: 0.3 }, roll: 5, yaw: -10, pitch: 15, quality: 0.6,
    light: { face: 0.6, frame: 0.5 }, shape: { lower: 0.45, side: -0.2, wide: 1.3, jaw: 0.66, noseL: 0.4, eyeMouth: 0.55 }, ...face,
  },
});

test('쓸 수 있는 사진은 셀카 표 재료와 같은 모양의 줄이 된다', () => {
  const result = intakeReading('IMG_1', reading());
  assert.ok('line' in result);
  assert.deepEqual(result.line, {
    id: 'IMG_1', kind: 'high', kindGuessed: true, standard: true, a: 0.75, face: [0.3, 0.2, 0.4, 0.3],
    roll: 5, yaw: -10, pitch: 15, quality: 0.6, light: [0.6, 0.5], lower: 0.45, wide: 1.3, jaw: 0.66, noseL: 0.4, eyeMouth: 0.55,
  });
});

test('얼굴이 없거나 작거나, 세로 인상을 잴 수 없거나, 가로 사진이면 이유와 함께 뺀다', () => {
  assert.deepEqual(intakeReading('a', { frameAspect: 0.75 }), { skip: '얼굴 없음' });
  assert.deepEqual(intakeReading('b', reading({ box: { x: 0.4, y: 0.4, width: 0.08, height: 0.06 } })), { skip: '얼굴이 너무 작음' });
  assert.deepEqual(intakeReading('c', reading({ yaw: 60, shape: { lower: 0.4, side: 2, wide: 1 } })), { skip: '옆얼굴(고개 많이 돌림)' });
  assert.deepEqual(intakeReading('d', reading({ roll: 70, shape: { lower: 0.4, side: 0, wide: 1 } })), { skip: '얼굴이 많이 기울어짐' });
  assert.deepEqual(intakeReading('e', reading({ shape: undefined })), { skip: '얼굴 점을 믿기 어려움' });
  assert.deepEqual(intakeReading('f', reading({}, 1.5)), { skip: '가로 사진' });
});

test('사진 밖으로 잘린 얼굴은 쓰되 메모를 단다', () => {
  const result = intakeReading('g', reading({ box: { x: 0.03, y: -0.03, width: 0.9, height: 0.67 } }));
  assert.ok('line' in result && result.line.note?.includes('잘림'));
});

test('폰 위치 어림: 기울임, 돌림, 위, 아래, 눈높이 순으로 본다', () => {
  assert.equal(guessKind(30, 0, 15), 'tilted');
  assert.equal(guessKind(0, -40, 15), 'turn');
  assert.equal(guessKind(0, 0, 12), 'high');
  assert.equal(guessKind(0, 0, -12), 'low');
  assert.equal(guessKind(0, 0, 3), 'eye');
});
