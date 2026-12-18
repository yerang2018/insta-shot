import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseInstruction, DEFAULT_GUIDANCE_CONFIG, evaluateOnce, measure } from './guidance.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { phraseFor } from './phrases.ts';
import { buildRecipe, type Recipe } from './recipe.ts';
import { ALL_JOINTS, ARMS_UP, fakeObservation, placeInFrame, STANDING } from './test-observations.ts';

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
  assert.equal(result.measurement.status === 'measured' && result.measurement.scaleBasis, 'segments');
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

test('무릎 위까지만 나온 레퍼런스는 사람 틀이 아니라 몸통 길이로 거리를 잰다', () => {
  // 발목이 화면 아래로 잘린 레퍼런스(무릎까지 보임).
  const kneeUp = recipeOf({ x: 0.25, y: 0.1, width: 0.5, height: 1.1 });
  assert.equal(kneeUp.crop, 'knee-up');

  // 너무 가까이 가서 허리까지만 보인다. 사람 틀 높이는 레퍼런스와 똑같이 화면 아래에서 잘린다.
  const tooClose = evaluateOnce(kneeUp, fakeObservation({ box: { x: 0.15, y: 0.1, width: 0.7, height: 1.54 } }));
  assert.equal(tooClose.measurement.status === 'measured' && tooClose.measurement.scaleBasis, 'segments');
  assert.equal(tooClose.measurement.status === 'measured' && tooClose.measurement.crop, 'waist-up');
  assert.equal(tooClose.instruction, 'move-back');

  // 너무 멀어서 발끝까지 다 보인다. 사람 틀 높이는 레퍼런스와 거의 같아서 틀만 보면 속는다.
  const tooFar = evaluateOnce(kneeUp, fakeObservation({ box: { x: 0.3, y: 0.1, width: 0.4, height: 0.88 } }));
  assert.equal(tooFar.measurement.status === 'measured' && tooFar.measurement.scaleBasis, 'segments');
  assert.equal(tooFar.instruction, 'move-closer');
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

// --- 사람 틀이 화면에 잘렸을 때 (실제 사진 시험에서 잘못된 초록불이 나던 경우) ---

function boxOnly(box: NormalizedBox) {
  return { ...fakeObservation({ box, hidden: ALL_JOINTS }), person: box };
}
function sizeOf(reference: NormalizedBox, live: NormalizedBox) {
  const made = buildRecipe(boxOnly(reference));
  assert.ok(made.ok);
  const evaluation = evaluateOnce(made.recipe, boxOnly(live));
  assert.equal(evaluation.measurement.status, 'measured');
  return { evaluation, measured: evaluation.measurement as Extract<typeof evaluation.measurement, { status: 'measured' }> };
}

test('아래가 잘린 사람 틀은 높이 대신 너비로 크기를 잰다', () => {
  // 둘 다 아래가 잘려 높이는 비슷하지만, 실제로는 20% 작게 찍혔다.
  const { evaluation, measured } = sizeOf({ x: 0.25, y: 0.3, width: 0.5, height: 0.7 }, { x: 0.3, y: 0.3, width: 0.4, height: 0.7 });
  assert.equal(measured.scaleBasis, 'box-width');
  assert.ok(Math.abs(measured.scaleRatio - 0.8) < 1e-9);
  assert.equal(evaluation.instruction, 'move-closer');
});

test('레퍼런스와 달리 사방이 다 잘리면 너무 가깝다고 한다', () => {
  const { evaluation, measured } = sizeOf({ x: 0.2, y: 0.05, width: 0.6, height: 0.9 }, { x: 0, y: 0, width: 1, height: 1 });
  assert.equal(measured.scaleBasis, 'box-cut');
  assert.equal(evaluation.instruction, 'move-back');
});

test('잴 자가 하나도 없으면 거리는 말하지 않는다', () => {
  const full = { x: 0, y: 0.2, width: 1, height: 0.8 };
  const { measured } = sizeOf(full, { ...full, y: 0.22, height: 0.78 });
  assert.equal(measured.scaleBasis, 'unknown');
  assert.equal(measured.scaleRatio, 1);
});

test('한쪽 어깨가 안 보여도 사람이 옆으로 옮겨 간 것처럼 재지 않는다', () => {
  const box = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
  const made = buildRecipe(fakeObservation({ box }));
  assert.ok(made.ok);
  const { measurement } = evaluateOnce(made.recipe, fakeObservation({ box, hidden: ['leftShoulder', 'leftHip'] }));
  assert.ok(measurement.status === 'measured' && Math.abs(measurement.horizontalOffset) < 1e-9);
});

test('팔 하나를 굽혀 짧게 보여도 크기는 그대로 잰다', () => {
  const box = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
  const made = buildRecipe(fakeObservation({ box }));
  assert.ok(made.ok);
  const { measurement } = evaluateOnce(made.recipe, fakeObservation({ box, pose: { ...STANDING, leftElbow: { x: 0.28, y: 0.26 }, leftWrist: { x: 0.3, y: 0.22 } } }));
  assert.ok(measurement.status === 'measured' && Math.abs(measurement.scaleRatio - 1) < 1e-9);
});

test('얼굴 가까이 찍은 레퍼런스도 어깨너비로 거리를 잰다', () => {
  // 틀이 옆과 아래로 잘리고 어깨만 보이는 사진.
  const hidden = ALL_JOINTS.filter((joint) => joint !== 'leftShoulder' && joint !== 'rightShoulder');
  const shot = (ratio: number) => ({
    ...fakeObservation({ box: { x: 0.5 - 0.4 * ratio, y: 0.5 - 0.4 * ratio, width: 0.8 * ratio, height: 2 * ratio }, hidden }),
    person: { x: 0, y: 0.2, width: 0.9, height: 0.8 },
  });
  const made = buildRecipe(shot(1));
  assert.ok(made.ok);
  assert.equal(evaluateOnce(made.recipe, shot(1)).instruction, 'hold');
  assert.equal(evaluateOnce(made.recipe, shot(0.7)).instruction, 'move-closer');
  assert.equal(evaluateOnce(made.recipe, shot(1.3)).instruction, 'move-back');
});

test('몸을 돌려 어깨너비가 좁아 보여도 멀어졌다고 하지 않는다', () => {
  const box = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
  const hidden = ALL_JOINTS.filter((joint) => !/Shoulder|Hip/.test(joint));
  const made = buildRecipe(fakeObservation({ box, hidden }));
  assert.ok(made.ok);
  const turned = { ...STANDING, leftShoulder: { x: 0.36, y: 0.2 }, rightShoulder: { x: 0.64, y: 0.2 }, leftHip: { x: 0.42, y: 0.52 }, rightHip: { x: 0.58, y: 0.52 } };
  assert.equal(evaluateOnce(made.recipe, fakeObservation({ box, hidden, pose: turned })).instruction, 'hold');
});
