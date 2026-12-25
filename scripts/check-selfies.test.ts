import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCORE_OK } from '../src/domain/selfie.ts';
import { checkSelfies, photoReading } from './check-selfies.ts';
import { learnSelfies, type SelfiePhoto } from './learn-selfies.ts';

const photo = (over: Partial<SelfiePhoto> = {}): SelfiePhoto =>
  ({ kind: 'eye', a: 0.75, face: [0.33, 0.19, 0.45, 0.34], roll: 2, yaw: 10, pitch: 14, lower: 0.45, jaw: 0.66, noseL: 0.39, eyeMouth: 0.53, quality: 0.6, light: [0.5, 0.5], standard: true, ...over });
/** 비슷하게 찍은 기준 셀카 일곱 장과, 아주 가까이서 고개를 많이 기울여 찍은 한 장. */
const SET: Record<string, SelfiePhoto> = {
  a: photo(), b: photo({ roll: 4, yaw: 12, pitch: 13 }), c: photo({ roll: 0, yaw: 8, pitch: 15 }), d: photo({ roll: 3, yaw: 14, lower: 0.46 }),
  e: photo({ roll: 1, yaw: 9, lower: 0.44 }), f: photo({ face: [0.32, 0.18, 0.47, 0.355] }), g: photo({ face: [0.34, 0.2, 0.43, 0.325] }),
  odd: photo({ face: [0.2, 0.1, 0.7, 0.55], roll: 24 }),
  loose: photo({ noPlace: 'landscape', a: 1.33 }),
  out: photo({ skip: 'mirror' }),
  // 세로 인상의 눈금이 실제처럼 퍼지게, 아래에서 찍은 사진과 위에서 찍은 사진도 넣는다(기준 셀카는 아니다).
  below: photo({ kind: 'low', standard: false, pitch: -12, lower: 0.72, jaw: 0.87, noseL: 0.3, eyeMouth: 0.46 }),
  above: photo({ kind: 'high', standard: false, pitch: 28, lower: 0.34, jaw: 0.56, noseL: 0.44, eyeMouth: 0.58 }),
};

test('기준 셀카를 한 장씩 빼고 만든 표로 그 사진을 채점한다', () => {
  const rows = checkSelfies(SET).filter((row) => row.standard);
  assert.deepEqual(rows.map((row) => row.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'odd'], '크기와 자리를 못 믿는 사진과 뺀 사진은 채점하지 않는다');
  for (const row of rows.filter((item) => item.id !== 'odd')) assert.ok(row.score! >= SCORE_OK, `${row.id} ${row.score}`);
  const odd = rows.find((row) => row.id === 'odd')!;
  assert.ok(odd.score! < SCORE_OK && odd.parts!.size > 1 && odd.parts!.roll > 1, '다르게 찍은 사진은 OK를 못 받고, 무엇이 벗어났는지 나온다');
  assert.equal(odd.parts!.lift, 0, '사진에는 폰 높이가 없어서 점수에서 뺀다');
});

test('사진 한 장을 지금 화면처럼 읽는다', () => {
  const table = learnSelfies(Object.values(SET));
  const now = photoReading(SET.a!, table)!;
  assert.ok(Math.abs(now.faceHeight - 0.34) < 1e-9 && now.lift == null && now.look != null);
  assert.equal(photoReading(SET.loose!, table), null);
  assert.equal(photoReading(SET.out!, table), null);
});
