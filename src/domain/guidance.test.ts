import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseInstruction, DEFAULT_GUIDANCE_CONFIG, evaluateOnce, measure } from './guidance.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { phraseFor } from './phrases.ts';
import { buildRecipe, type Recipe } from './recipe.ts';
import { ARMS_UP, fakeObservation, placeInFrame } from './test-observations.ts';

const REF_BOX: NormalizedBox = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };

function recipeOf(box: NormalizedBox): Recipe {
  const result = buildRecipe(fakeObservation({ box }));
  if (!result.ok) throw new Error(result.reason);
  return result.recipe;
}

const recipe = recipeOf(REF_BOX);

/** 레퍼런스와 같은 자리(몸통 가운데, 코 높이)에 크기만 바꿔 세운 사람. */
function scaledBox(ratio: number): NormalizedBox {
  const width = REF_BOX.width * ratio;
  const height = REF_BOX.height * ratio;
  const noseY = REF_BOX.y + 0.08 * REF_BOX.height;
  return { x: 0.5 - width / 2, y: noseY - 0.08 * height, width, height };
}

test('레퍼런스와 똑같으면 "지금 찍어요"가 나오고 일치도는 100이다', () => {
  const result = evaluateOnce(recipe, fakeObservation({ box: REF_BOX }));
  assert.equal(result.instruction, 'hold');
  assert.equal(result.matchPercent, 100);
  assert.equal(phraseFor(result.instruction, result.strength), '좋아요, 지금 찍어요');
});

test('사람이 레퍼런스보다 작게 나오면 앞으로 가라고 한다', () => {
  const little = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.8) }));
  assert.equal(little.instruction, 'move-closer');
  assert.equal(little.strength, 'small');
  assert.equal(phraseFor(little.instruction, little.strength), '한 걸음 앞으로');

  const lot = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.5) }));
  assert.equal(lot.instruction, 'move-closer');
  assert.equal(lot.strength, 'large');
  assert.equal(phraseFor(lot.instruction, lot.strength), '훨씬 가까이 가요');
});

test('사람이 레퍼런스보다 크게 나오면 뒤로 가라고 한다', () => {
  const result = evaluateOnce(recipe, fakeObservation({ box: scaledBox(1.15) }));
  assert.equal(result.instruction, 'move-back');
  // 15% 크게 나오면 발끝이 화면 아래로 잘린다. 잘린 사람 틀은 잣대에서 빼고 몸의 길이들로만 잰다.
  assert.deepEqual(result.measurement.status === 'measured' && result.measurement.scaleCues, ['torso', 'shoulders', 'head']);

  // 온몸이 화면 안에 있으면 사람 틀 높이까지 네 가지를 모두 잣대로 쓴다.
  const inside = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.8) }));
  assert.deepEqual(inside.measurement.status === 'measured' && inside.measurement.scaleCues, ['box', 'torso', 'shoulders', 'head']);
});

test('사람이 한쪽으로 치우치면 카메라를 그쪽으로 돌리라고 한다', () => {
  const right = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, x: 0.4 } }));
  assert.equal(right.instruction, 'pan-camera-right');
  assert.equal(right.strength, 'small');

  const left = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, x: 0.2 } }));
  assert.equal(left.instruction, 'pan-camera-left');

  const farRight = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, x: 0.55 } }));
  assert.equal(farRight.instruction, 'pan-camera-right');
  assert.equal(farRight.strength, 'large');
});

test('사람이 위나 아래로 치우치면 카메라를 그쪽으로 향하라고 한다', () => {
  const low = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, y: 0.18 } }));
  assert.equal(low.instruction, 'tilt-camera-down');

  const high = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, y: 0.02 } }));
  assert.equal(high.instruction, 'tilt-camera-up');
});

test('여러 가지가 틀리면 거리부터 말한다', () => {
  const small = scaledBox(0.8);
  const result = evaluateOnce(recipe, fakeObservation({ box: { ...small, x: small.x + 0.2 } }));
  assert.equal(result.instruction, 'move-closer');
});

test('폰이 기울면 알려 주고, 기울기 값이 없으면 그 항목은 건너뛴다', () => {
  const tiltedRight = evaluateOnce(recipe, fakeObservation({ box: REF_BOX, rollDegrees: 6 }));
  assert.equal(tiltedRight.instruction, 'level-tilted-right');

  const tiltedLeft = evaluateOnce(recipe, fakeObservation({ box: REF_BOX, rollDegrees: -6 }));
  assert.equal(tiltedLeft.instruction, 'level-tilted-left');

  const steady = evaluateOnce(recipe, fakeObservation({ box: REF_BOX, rollDegrees: 1.5 }));
  assert.equal(steady.instruction, 'hold');

  const unknown = evaluateOnce(recipe, fakeObservation({ box: REF_BOX }));
  assert.equal(unknown.measurement.status === 'measured' && unknown.measurement.rollOffset, null);
  assert.equal(unknown.instruction, 'hold');
});

test('구도는 맞는데 포즈가 다르면 포즈를 말한다', () => {
  const result = evaluateOnce(recipe, fakeObservation({ box: REF_BOX, pose: ARMS_UP }));
  assert.equal(result.instruction, 'adjust-pose');
  assert.ok(result.matchPercent != null && result.matchPercent < 100);
  assert.equal(result.measurement.status === 'measured' && result.measurement.poseFocus?.adjustment, 'lower');
});

test('관절이 또렷하지 않으면 포즈에 대해서는 틀린 말을 하는 대신 조용히 있는다', () => {
  const blurry = evaluateOnce(recipe, fakeObservation({ box: REF_BOX, pose: ARMS_UP, confidence: 0.2 }));
  assert.equal(blurry.measurement.status === 'measured' && blurry.measurement.poseScore, null);
  assert.equal(blurry.instruction, 'hold');
});

test('관절을 못 찾아도 구도 안내는 사람 틀만으로 돌아간다', () => {
  const blurryAndFar = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.7), confidence: 0.2 }));
  assert.equal(blurryAndFar.instruction, 'move-closer');

  const blurryAndRight = evaluateOnce(recipe, fakeObservation({ box: { ...REF_BOX, x: 0.45 }, confidence: 0.2 }));
  assert.equal(blurryAndRight.instruction, 'pan-camera-right');
});

test('무릎 위까지만 나온 레퍼런스는 잘린 사람 틀이 아니라 몸의 길이들로 거리를 잰다', () => {
  // 발목이 화면 아래로 잘린 레퍼런스(무릎까지 보임).
  const kneeUp = recipeOf({ x: 0.25, y: 0.1, width: 0.5, height: 1.1 });
  assert.equal(kneeUp.crop, 'knee-up');

  // 너무 가까이 가서 허리까지만 보인다. 사람 틀 높이는 레퍼런스와 똑같이 화면 아래에서 잘린다.
  const tooClose = evaluateOnce(kneeUp, fakeObservation({ box: { x: 0.15, y: 0.1, width: 0.7, height: 1.54 } }));
  assert.deepEqual(tooClose.measurement.status === 'measured' && tooClose.measurement.scaleCues, ['torso', 'shoulders', 'head']);
  assert.equal(tooClose.measurement.status === 'measured' && tooClose.measurement.crop, 'waist-up');
  assert.equal(tooClose.instruction, 'move-back');

  // 너무 멀어서 발끝까지 다 보인다. 사람 틀 높이는 레퍼런스와 거의 같아서 틀만 보면 속는다.
  const tooFar = evaluateOnce(kneeUp, fakeObservation({ box: { x: 0.3, y: 0.1, width: 0.4, height: 0.88 } }));
  assert.deepEqual(tooFar.measurement.status === 'measured' && tooFar.measurement.scaleCues, ['torso', 'shoulders', 'head']);
  assert.equal(tooFar.instruction, 'move-closer');
});

/** 관절은 하나도 못 믿고 사람 틀만 있는 경우(뒷모습, 긴 코트). 눈이 주는 틀은 화면 밖으로 나가지 못한다. */
function outlineOnly(box: NormalizedBox, frameAspect = 0.8) {
  const left = Math.max(0, box.x), top = Math.max(0, box.y);
  const right = Math.min(1, box.x + box.width), bottom = Math.min(1, box.y + box.height);
  return fakeObservation({ box: { x: left, y: top, width: right - left, height: bottom - top }, confidence: 0.2, frameAspect });
}

test('사람 틀만 있고 허리 아래가 잘린 레퍼런스: 너비로 거리를 재고, 위아래로 움직인 것을 거리로 착각하지 않는다', () => {
  // 허리까지만 나온 레퍼런스. 사람 틀이 화면 아래에서 잘린다.
  const result = buildRecipe(outlineOnly({ x: 0.25, y: 0.1, width: 0.5, height: 1.6 }));
  assert.ok(result.ok);
  const waistUp = result.recipe;

  // 1.3배 가까이. 잘린 높이는 그대로라서 높이만 보면 모른다.
  const closer = evaluateOnce(waistUp, outlineOnly({ x: 0.175, y: 0.1, width: 0.65, height: 2.08 }));
  assert.deepEqual(closer.measurement.status === 'measured' && closer.measurement.scaleCues, ['width']);
  assert.equal(closer.instruction, 'move-back');

  // 거리는 같고 사람이 화면에서 아래로 내려갔다. 잘린 높이가 줄어들지만 거리 안내가 아니라 위아래 안내가 나와야 한다.
  const lower = evaluateOnce(waistUp, outlineOnly({ x: 0.25, y: 0.2, width: 0.5, height: 1.6 }));
  assert.equal(lower.instruction, 'tilt-camera-down');

  // 똑같이 서면 합격.
  assert.equal(evaluateOnce(waistUp, outlineOnly({ x: 0.25, y: 0.1, width: 0.5, height: 1.6 })).instruction, 'hold');
});

test('사람 틀만 있고 지금 화면에서 양옆까지 잘렸을 때: 레퍼런스보다 넓으면 가깝다고 하고, 좁으면 너비를 믿지 않는다', () => {
  const result = buildRecipe(outlineOnly({ x: 0.25, y: 0.1, width: 0.5, height: 1.6 }));
  assert.ok(result.ok);

  // 화면을 꽉 채울 만큼 가깝다. 보이는 너비가 실제보다 좁아도 레퍼런스보다는 넓다.
  const filling = evaluateOnce(result.recipe, outlineOnly({ x: -0.2, y: 0.1, width: 1.4, height: 3 }));
  assert.equal(filling.instruction, 'move-back');

  // 사람이 왼쪽으로 반쯤 나갔다. 보이는 너비가 좁은 것은 멀어서가 아니라 잘려서다.
  const halfOut = evaluateOnce(result.recipe, outlineOnly({ x: -0.2, y: 0.1, width: 0.5, height: 1.6 }));
  assert.equal(halfOut.instruction, 'pan-camera-left');
});

test('사람 틀만 있을 때 머리가 비교 틀 위로 나가면 카메라가 본 만큼으로 위치를 잰다', () => {
  const result = buildRecipe(outlineOnly({ x: 0.3, y: 0.04, width: 0.4, height: 1.2 }));
  assert.ok(result.ok);

  // 3:4 카메라는 4:5 비교 틀보다 위아래로 조금 더 본다. 사람이 위로 올라가 머리가 카메라 화면 맨 위에 닿았다.
  const headAtTop = evaluateOnce(result.recipe, outlineOnly({ x: 0.3, y: -0.05, width: 0.4, height: 1.2 }, 0.75));
  assert.equal(headAtTop.measurement.status === 'measured' && headAtTop.measurement.positionBasis, 'box');
  assert.equal(headAtTop.instruction, 'tilt-camera-up');
});

test('카메라 화면 비율이 레퍼런스와 달라도 같은 판정이 나온다', () => {
  const same = fakeObservation({ box: REF_BOX });
  assert.equal(evaluateOnce(recipe, placeInFrame(same, 9 / 16)).instruction, 'hold');
  assert.equal(evaluateOnce(recipe, placeInFrame(same, 0.75)).instruction, 'hold');

  const far = fakeObservation({ box: scaledBox(0.8) });
  assert.equal(evaluateOnce(recipe, placeInFrame(far, 9 / 16)).instruction, 'move-closer');
});

test('완충: 이미 떠 있는 안내는 조금 더 확실히 맞아야 꺼진다', () => {
  const almost = measure(recipe, fakeObservation({ box: scaledBox(0.92) }));
  assert.equal(chooseInstruction(almost).instruction, 'hold');
  assert.equal(chooseInstruction(almost, DEFAULT_GUIDANCE_CONFIG, 'move-closer').instruction, 'move-closer');
  assert.equal(chooseInstruction(almost, DEFAULT_GUIDANCE_CONFIG, 'pan-camera-left').instruction, 'hold');

  const closeEnough = measure(recipe, fakeObservation({ box: scaledBox(0.97) }));
  assert.equal(chooseInstruction(closeEnough, DEFAULT_GUIDANCE_CONFIG, 'move-closer').instruction, 'hold');
});

test('합격선을 깐깐하게 바꾸면 판정도 바뀐다', () => {
  const observation = fakeObservation({ box: scaledBox(0.92) });
  assert.equal(evaluateOnce(recipe, observation).instruction, 'hold');
  const strict = { ...DEFAULT_GUIDANCE_CONFIG, scaleTolerance: 0.05 };
  assert.equal(evaluateOnce(recipe, observation, strict).instruction, 'move-closer');
});

test('사람이 없으면 없다고 하고 일치도는 내지 않는다', () => {
  const result = evaluateOnce(recipe, { frameAspect: 0.8, person: null, landmarks: {} });
  assert.equal(result.instruction, 'no-person');
  assert.equal(result.matchPercent, null);
});

test('일치도는 많이 다를수록 낮아진다', () => {
  const exact = evaluateOnce(recipe, fakeObservation({ box: REF_BOX })).matchPercent!;
  const slightlyOff = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.92) })).matchPercent!;
  const wayOff = evaluateOnce(recipe, fakeObservation({ box: scaledBox(0.5) })).matchPercent!;
  assert.ok(exact > slightlyOff && slightlyOff > wayOff, `${exact} > ${slightlyOff} > ${wayOff}`);
  assert.ok(slightlyOff >= 70, `${slightlyOff}`);
});
