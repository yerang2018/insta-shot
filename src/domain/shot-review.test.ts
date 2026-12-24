import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseObservation } from './answer-sheet.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { reviewTextFor, REVIEW_HEADLINES } from './phrases.ts';
import { buildRecipe, type Recipe } from './recipe.ts';
import { rankShots, reviewShot, withTilt, wholeFrame } from './shot-review.ts';
import { ARMS_UP, fakeObservation } from './test-observations.ts';

const REF_BOX: NormalizedBox = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
function recipeOf(box: NormalizedBox): Recipe {
  const result = buildRecipe(fakeObservation({ box }));
  if (!result.ok) throw new Error(result.reason);
  return result.recipe;
}
const recipe = recipeOf(REF_BOX);

test('레퍼런스와 같은 사진은 "잘 맞아요"이고 고칠 것이 없다', () => {
  const review = reviewShot(recipe, fakeObservation({ box: REF_BOX }));
  assert.equal(review.status, 'reviewed');
  assert.ok(review.status === 'reviewed' && review.level === 'match' && review.findings.length === 0);
  const text = reviewTextFor(review);
  assert.equal(text.headline, REVIEW_HEADLINES.match);
  assert.deepEqual(text.points, []);
  assert.equal(text.next, null);
});

test('어긋난 것을 전부 모으고 심한 것부터 적는다', () => {
  // 사람이 많이 작고 오른쪽으로도 치우쳤다.
  const review = reviewShot(recipe, fakeObservation({ box: { x: 0.5, y: 0.26, width: 0.24, height: 0.48 } }));
  assert.ok(review.status === 'reviewed');
  assert.equal(review.level, 'different');
  assert.deepEqual(review.findings.map((item) => item.point).slice(0, 2).sort(), ['person-right', 'person-small']);
  assert.equal(review.findings[0]!.point, 'person-small');
  assert.equal(review.nextInstruction, 'move-closer');
  const text = reviewTextFor(review);
  assert.match(text.points[0]!, /40% 작게/);
  assert.ok(text.next?.startsWith('다시 찍는다면: '));
});

test('조금만 벗어나면 "거의 비슷해요"', () => {
  const review = reviewShot(recipe, fakeObservation({ box: { ...REF_BOX, x: 0.38 } }));
  assert.ok(review.status === 'reviewed');
  assert.equal(review.level, 'close');
  assert.deepEqual(review.findings.map((item) => item.point), ['person-right']);
});

test('구도는 맞고 포즈만 다르면 포즈를 적는다', () => {
  const review = reviewShot(recipe, fakeObservation({ box: REF_BOX, pose: ARMS_UP }));
  assert.ok(review.status === 'reviewed');
  assert.deepEqual(review.findings.map((item) => item.point), ['pose-differs']);
  assert.equal(review.nextInstruction, 'adjust-pose');
  assert.ok(review.poseFocus);
});

test('사람이 없는 사진은 그렇게 말하고 줄 세울 때 맨 뒤로 간다', () => {
  const empty = { frameAspect: 0.8, person: null, landmarks: {} };
  assert.equal(reviewShot(recipe, empty).status, 'no-person');
  assert.equal(reviewTextFor(reviewShot(recipe, empty)).headline, REVIEW_HEADLINES['no-person']);
  const ranked = rankShots(recipe, [empty, fakeObservation({ box: { ...REF_BOX, x: 0.45 } }), fakeObservation({ box: REF_BOX })]);
  assert.deepEqual(ranked.map((item) => item.index), [2, 1, 0]);
});

test('real photos: the best-ranked shot of each case is one labelled as a look-alike', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/real-sheet.json', import.meta.url), 'utf8')) as {
    cases: { name: string; reference: unknown; shots: { file: string; observation: unknown }[] }[];
  };
  let bestIsAlike = 0;
  let alikeInTopFour = 0;
  for (const item of raw.cases) {
    const reference = parseObservation(item.reference);
    assert.ok(reference);
    const built = buildRecipe(reference);
    assert.ok(built.ok);
    const ranked = rankShots(built.recipe, item.shots.map((shot) => parseObservation(shot.observation)!));
    const alike = (index: number) => item.shots[index]!.file.startsWith('비슷');
    if (alike(ranked[0]!.index)) bestIsAlike += 1;
    alikeInTopFour += ranked.slice(0, 4).filter((shot) => alike(shot.index)).length;
  }
  assert.equal(bestIsAlike, raw.cases.length);
  // 사진마다 "비슷"이 4장이다. 위에서 4장을 뽑으면 거의 다 그 4장이어야 한다.
  assert.ok(alikeInTopFour / (raw.cases.length * 4) >= 0.95, `${alikeInTopFour}/${raw.cases.length * 4}`);
});

test('눈이 밤하늘을 띠로 보고 빼고 읽었어도 사진 전체를 기준으로 평가한다', () => {
  const whole = fakeObservation({ box: REF_BOX });
  // 위 20%를 뺀 나머지를 읽은 값을 만든다.
  const content = { x: 0, y: 0.2, width: 1, height: 0.8 };
  const trimmed = {
    ...whole,
    frameAspect: whole.frameAspect / 0.8,
    person: { ...REF_BOX, y: (REF_BOX.y - 0.2) / 0.8, height: REF_BOX.height / 0.8 },
    landmarks: Object.fromEntries(Object.entries(whole.landmarks).map(([joint, point]) => [joint, { ...point, y: (point.y - 0.2) / 0.8 }])),
    content,
  };
  const restored = wholeFrame(trimmed);
  assert.equal(restored.content, undefined);
  assert.ok(Math.abs(restored.frameAspect - whole.frameAspect) < 1e-9);
  assert.ok(Math.abs(restored.person!.y - REF_BOX.y) < 1e-9 && Math.abs(restored.person!.height - REF_BOX.height) < 1e-9);
  const review = reviewShot(recipe, restored);
  assert.ok(review.status === 'reviewed' && review.level === 'match');
  // 띠를 빼지 않은 사진은 그대로 둔다.
  assert.equal(wholeFrame(whole), whole);
});

test('찍을 때 적어 둔 기울기로, 위에서 찍은 사진과 기운 사진을 알려 준다', () => {
  const shot = fakeObservation({ box: REF_BOX });
  const points = (tilt: Parameters<typeof withTilt>[1]) => {
    const review = reviewShot(recipe, withTilt(shot, tilt));
    return review.status === 'reviewed' ? review.findings.map((item) => item.point) : null;
  };
  assert.deepEqual(points(undefined), []);
  assert.deepEqual(points({ rollDegrees: 1, pitchDownDegrees: 6 }), []);
  assert.deepEqual(points({ rollDegrees: null, pitchDownDegrees: 25 }), ['shot-from-above']);
  assert.deepEqual(points({ rollDegrees: -8, pitchDownDegrees: 0 }), ['tilted']);
  const text = reviewTextFor(reviewShot(recipe, withTilt(shot, { rollDegrees: -8, pitchDownDegrees: 0 })));
  assert.equal(text.points[0], '사진이 8도 기울었어요');
});
