import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateOnce } from './guidance.ts';
import { createGuidanceSession } from './guidance-session.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { CROP_GOAL_PHRASES, LENS_PHRASES, PHRASES } from './phrases.ts';
import { buildRecipe } from './recipe.ts';
import { ARMS_UP, fakeObservation, type FakePerson } from './test-observations.ts';

const recipeOf = (box: NormalizedBox, focalLength35mm: number | null = null, extra: Partial<FakePerson> = {}) => {
  const result = buildRecipe(fakeObservation({ box, ...extra }), { focalLength35mm });
  assert.ok(result.ok);
  return result.recipe;
};
const phraseOf = (recipe: ReturnType<typeof recipeOf>, box: NormalizedBox, extra: Partial<FakePerson> = {}) => (
  createGuidanceSession(recipe).update({ ...fakeObservation({ box, ...extra }) }, 0).phrase
);

const FULL = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
const KNEE = { x: 0.2, y: 0.1, width: 0.6, height: 1.1 };
const WAIST = { x: 0.1, y: 0.12, width: 0.8, height: 1.4 };

test('잘린 곳이 다르면 어디까지 나와야 하는지 말한다', () => {
  assert.equal(phraseOf(recipeOf(FULL), KNEE), '발끝까지 나오게 뒤로 가요');
  assert.equal(phraseOf(recipeOf(KNEE), WAIST), '무릎까지 나오게 뒤로 가요');
  assert.equal(phraseOf(recipeOf(KNEE), FULL), '무릎 위만 나오게 앞으로 가요');
  assert.equal(phraseOf(recipeOf(WAIST), FULL), '허리 위만 나오게 앞으로 가요');
});

test('사람 틀이 화면 끝보다 조금 짧게 잡혀도 잘린 것을 알아본다', () => {
  const live = fakeObservation({ box: KNEE });
  live.person = { ...live.person!, height: 0.97 - KNEE.y };
  assert.equal(createGuidanceSession(recipeOf(FULL)).update(live, 0).phrase, '발끝까지 나오게 뒤로 가요');
  // 무릎을 순간 못 찾아도 같은 말을 한다.
  delete live.landmarks.leftKnee; delete live.landmarks.rightKnee;
  assert.equal(createGuidanceSession(recipeOf(FULL)).update(live, 0).phrase, '발끝까지 나오게 뒤로 가요');
});

test('잘린 곳이 같으면 거리만 말한다', () => {
  assert.equal(phraseOf(recipeOf(FULL), { x: 0.35, y: 0.2, width: 0.3, height: 0.62 }), '한 걸음 앞으로');
});

test('긴 옷에 가려 발목을 못 찾은 것은 잘린 것으로 보지 않는다', () => {
  const coat = recipeOf(FULL, null, { hidden: ['leftAnkle', 'rightAnkle'] });
  assert.equal(phraseOf(coat, { x: 0.35, y: 0.2, width: 0.3, height: 0.62 }), '한 걸음 앞으로');
});

test('긴 코트가 무릎을 가린 전신을 허리에서 잘린 사진으로 착각하지 않는다', () => {
  const coat = recipeOf({ x: 0.2, y: 0.05, width: 0.5, height: 0.95 }, null, { hidden: ['leftAnkle', 'rightAnkle', 'leftKnee', 'rightKnee'] });
  assert.equal(phraseOf(coat, { x: 0.3, y: 0.1, width: 0.35, height: 0.7 }), '훨씬 가까이 가요');
});

test('자리와 크기가 합격선 안이어도 발이나 머리가 잘리면 초록불을 켜지 않는다', () => {
  const low = recipeOf({ x: 0.3, y: 0.15, width: 0.4, height: 0.82 });
  assert.equal(evaluateOnce(low, fakeObservation({ box: { x: 0.3, y: 0.19, width: 0.4, height: 0.82 } })).instruction, 'feet-cut');
  const high = recipeOf({ x: 0.3, y: 0.03, width: 0.4, height: 0.82 });
  assert.equal(evaluateOnce(high, fakeObservation({ box: { x: 0.3, y: -0.01, width: 0.4, height: 0.82 } })).instruction, 'head-cut');
  const tall = recipeOf({ x: 0.3, y: 0.03, width: 0.4, height: 0.94 });
  assert.equal(evaluateOnce(tall, fakeObservation({ box: { x: 0.28, y: -0.005, width: 0.43, height: 1.01 } })).instruction, 'move-back');
});

test('레퍼런스도 똑같이 잘렸거나 그대로 맞으면 말하지 않는다', () => {
  for (const box of [FULL, KNEE, WAIST, { x: 0.3, y: 0.03, width: 0.4, height: 0.94 }]) {
    assert.equal(evaluateOnce(recipeOf(box), fakeObservation({ box })).instruction, 'hold');
  }
});

test('든 손이 화면 밖으로 나간 것은 머리가 잘린 것이 아니다', () => {
  const reference = recipeOf({ x: 0.3, y: 0.03, width: 0.4, height: 0.82 });
  const live = fakeObservation({ box: { x: 0.3, y: -0.01, width: 0.4, height: 0.82 }, pose: ARMS_UP });
  assert.notEqual(evaluateOnce(reference, live).instruction, 'head-cut');
});

test('렌즈가 다르면 거리보다 먼저 배율을 말한다', () => {
  const far = { x: 0.4, y: 0.3, width: 0.2, height: 0.4 };
  const say = (focal: number | null, shownZoom: number, minShownZoom = 0.5) => (
    createGuidanceSession(recipeOf(FULL, focal)).update({ ...fakeObservation({ box: far }), shownZoom, minShownZoom }, 0).phrase
  );
  assert.equal(say(13, 1), '배율을 0.5배로 바꿔요');
  assert.equal(say(26, 0.5), '배율을 1배로 바꿔요');
  assert.equal(say(77, 1), '배율을 2배로 바꿔요');
  // 이미 맞거나, 렌즈를 모르거나, 초광각이 없는 폰이면 조용히 넘어간다.
  for (const [focal, zoom, min] of [[13, 0.5, 0.5], [26, 1.2, 0.5], [null, 0.5, 0.5], [13, 1, 1]] as const) {
    assert.doesNotMatch(say(focal, zoom, min), /배율/);
  }
});

test('배율을 바꾸면 초록불까지 간다', () => {
  const session = createGuidanceSession(recipeOf(FULL, 13));
  const frame = fakeObservation({ box: FULL });
  for (let t = 0; t <= 2000; t += 100) assert.equal(session.update({ ...frame, shownZoom: 1, minShownZoom: 0.5 }, t).ready, false);
  let ready = false;
  for (let t = 2100; t <= 4000; t += 100) ready = session.update({ ...frame, shownZoom: 0.5, minShownZoom: 0.5 }, t).ready;
  assert.equal(ready, true);
});

test('한 안내 안에서 말한 "발끝까지 나오게"는 중간에 바뀌지 않는다', () => {
  const session = createGuidanceSession(recipeOf(FULL));
  session.update(fakeObservation({ box: KNEE }), 0);
  const later = session.update(fakeObservation({ box: { x: 0.25, y: 0.05, width: 0.5, height: 0.94 } }), 100);
  assert.equal(later.phrase, '발끝까지 나오게 뒤로 가요');
});

test('새 문장은 띄어쓰기를 빼고 16자 이하다', () => {
  const all = [...Object.values(CROP_GOAL_PHRASES.wider), ...Object.values(CROP_GOAL_PHRASES.tighter), ...Object.values(LENS_PHRASES), PHRASES['feet-cut'], PHRASES['head-cut']];
  for (const text of all) assert.ok(text!.replace(/\s/g, '').length <= 16, text);

});
