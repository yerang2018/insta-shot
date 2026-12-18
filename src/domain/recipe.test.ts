import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecipe, classifyCrop, torsoLength } from './recipe.ts';
import { fakeObservation } from './test-observations.ts';

const near = (actual: number | null, expected: number, tolerance = 1e-9) => {
  assert.ok(actual != null && Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
};

const BOX = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };

test('전신 레퍼런스를 레시피로 바꾼다', () => {
  const result = buildRecipe(fakeObservation({ box: BOX }));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const { recipe } = result;

  assert.equal(recipe.version, 1);
  assert.equal(recipe.source, 'reference-photo');
  assert.equal(recipe.aspect, 0.8);
  assert.equal(recipe.crop, 'full-body');
  near(recipe.subject.height, 0.8);
  near(recipe.torsoCenterX, 0.5);
  near(recipe.noseY, 0.1 + 0.08 * 0.8);
  // 어깨(세로 20%)에서 골반(세로 52%)까지: 세로 0.256, 가로 0.032(비율 0.8을 곱해 0.0256)
  near(recipe.torsoLength, Math.hypot(0.0256, 0.256));
  assert.equal(recipe.rollDegrees, 0);
  assert.equal(recipe.label, null);
  assert.equal(recipe.place, null);
  assert.equal(Object.keys(recipe.landmarks).length, 13);
});

test('이름과 장소를 붙일 수 있다 (상황 카드, 장소별 구도용)', () => {
  const result = buildRecipe(fakeObservation({ box: BOX }), {
    source: 'curated',
    label: '돌담길 전신',
    place: { name: '서순라길' },
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.recipe.source, 'curated');
  assert.equal(result.recipe.label, '돌담길 전신');
  assert.deepEqual(result.recipe.place, { name: '서순라길' });
});

test('사람이 어디까지 나왔는지 가린다', () => {
  const landmarksOf = (hidden: Parameters<typeof fakeObservation>[0]['hidden']) => (
    fakeObservation({ box: BOX, hidden }).landmarks
  );
  assert.equal(classifyCrop(landmarksOf([])), 'full-body');
  assert.equal(classifyCrop(landmarksOf(['leftAnkle'])), 'full-body');
  assert.equal(classifyCrop(landmarksOf(['leftAnkle', 'rightAnkle'])), 'knee-up');
  assert.equal(classifyCrop(landmarksOf(['leftAnkle', 'rightAnkle', 'leftKnee', 'rightKnee'])), 'waist-up');
  assert.equal(
    classifyCrop(landmarksOf(['leftAnkle', 'rightAnkle', 'leftKnee', 'rightKnee', 'leftHip', 'rightHip'])),
    'chest-up',
  );
  assert.equal(classifyCrop({}), 'unknown');
});

test('자신감 점수가 낮은 관절은 없는 것으로 친다', () => {
  const blurry = fakeObservation({ box: BOX, confidence: 0.2 });
  assert.equal(classifyCrop(blurry.landmarks), 'unknown');
  assert.equal(torsoLength(blurry.landmarks, 0.8), null);

  const result = buildRecipe(blurry);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.recipe.crop, 'unknown');
  assert.equal(result.recipe.torsoLength, null);
  assert.equal(result.recipe.torsoCenterX, null);
  assert.equal(result.recipe.noseY, null);
});

test('화면 아래로 잘린 사람은 화면 안쪽만 틀로 잡는다', () => {
  const result = buildRecipe(fakeObservation({ box: { x: 0.2, y: 0.15, width: 0.6, height: 1.2 } }));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  near(result.recipe.subject.y, 0.15);
  near(result.recipe.subject.height, 0.85);
  // 무릎(세로 75% 지점 = 1.05)과 발목은 화면 밖이라 못 찾고, 골반(0.774)까지만 보인다.
  assert.equal(result.recipe.crop, 'waist-up');
  assert.ok(result.recipe.torsoLength != null);
});

test('한쪽 어깨와 골반만 보여도 몸통 길이를 잰다', () => {
  const sideways = fakeObservation({ box: BOX, hidden: ['rightShoulder', 'rightHip'] });
  near(torsoLength(sideways.landmarks, 0.8), Math.hypot(0.0256, 0.256));
});

test('레시피를 만들 수 없는 경우는 이유를 알려 준다', () => {
  const good = fakeObservation({ box: BOX });
  assert.deepEqual(buildRecipe({ ...good, person: null }), { ok: false, reason: 'no-person' });
  assert.deepEqual(buildRecipe({ ...good, frameAspect: 0 }), { ok: false, reason: 'invalid-frame' });
  assert.deepEqual(
    buildRecipe(fakeObservation({ box: { x: 0.48, y: 0.5, width: 0.04, height: 0.08 } })),
    { ok: false, reason: 'person-too-small' },
  );
  assert.deepEqual(
    buildRecipe({ ...good, person: { x: 1.2, y: 0.1, width: 0.3, height: 0.5 } }),
    { ok: false, reason: 'no-person' },
  );
});

test('레시피는 글자로 저장했다가 다시 읽어도 똑같다 (사진 없이 숫자만 저장 가능)', () => {
  const result = buildRecipe(fakeObservation({ box: BOX }), { place: { name: '덕수궁', latitude: 37.5658, longitude: 126.9752 } });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(JSON.parse(JSON.stringify(result.recipe)), result.recipe);
});
