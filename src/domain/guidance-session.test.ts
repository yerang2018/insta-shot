import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidanceSession, type GuidanceOutput, type GuidanceSession } from './guidance-session.ts';
import type { Observation } from './observation.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { buildRecipe } from './recipe.ts';
import { DEFAULT_GUIDANCE_CONFIG } from './guidance.ts';
import { ARMS_UP, fakeObservation, STANDING } from './test-observations.ts';

const REF_BOX: NormalizedBox = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
const built = buildRecipe(fakeObservation({ box: REF_BOX }));
if (!built.ok) throw new Error(built.reason);
const recipe = built.recipe;

function scaledBox(ratio: number): NormalizedBox {
  const width = REF_BOX.width * ratio;
  const height = REF_BOX.height * ratio;
  const noseY = REF_BOX.y + 0.08 * REF_BOX.height;
  return { x: 0.5 - width / 2, y: noseY - 0.08 * height, width, height };
}

const MATCHING = fakeObservation({ box: REF_BOX });
const SHIFTED_RIGHT = fakeObservation({ box: { ...REF_BOX, x: 0.6 } });
const NOBODY: Observation = { frameAspect: 0.8, person: null, landmarks: {} };

/** 같은 장면을 0.1초 간격으로 계속 넣는다. 카메라가 1초에 10번 분석하는 것을 흉내 낸다. */
function feed(session: GuidanceSession, observation: Observation, fromMs: number, toMs: number): GuidanceOutput[] {
  const outputs: GuidanceOutput[] = [];
  for (let now = fromMs; now <= toMs; now += 100) outputs.push(session.update(observation, now));
  return outputs;
}

test('첫 안내는 기다리지 않고 바로 뜬다', () => {
  const session = createGuidanceSession(recipe);
  const output = session.update(fakeObservation({ box: scaledBox(0.8) }), 0);
  assert.equal(output.instruction, 'move-closer');
  assert.equal(output.phrase, '한 걸음 앞으로');
  assert.equal(output.ready, false);
});

test('초록불은 "지금 찍어요"가 0.7초 이어져야 켜진다', () => {
  const session = createGuidanceSession(recipe);
  const outputs = feed(session, MATCHING, 0, 1000);
  assert.ok(outputs.every((output) => output.instruction === 'hold'));
  assert.deepEqual(
    outputs.map((output) => output.ready),
    [false, false, false, false, false, false, false, true, true, true, true],
  );
});

test('한 장면만 튀는 값에는 안내를 바꾸지 않는다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 1000);
  const glitch = session.update(SHIFTED_RIGHT, 1100);
  assert.equal(glitch.instruction, 'hold');
  assert.equal(glitch.ready, true);
  const after = feed(session, MATCHING, 1200, 2000);
  assert.ok(after.every((output) => output.instruction === 'hold' && output.ready));
});

test('달라진 상태가 계속 이어지면 0.35초 뒤에 안내를 바꾼다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 1000);
  const outputs = feed(session, SHIFTED_RIGHT, 1100, 1600);
  assert.deepEqual(
    outputs.map((output) => output.instruction),
    ['hold', 'hold', 'hold', 'hold', 'pan-camera-right', 'pan-camera-right'],
  );
  assert.equal(outputs.at(-1)!.ready, false);
});

test('사람을 잠깐 놓쳐도 0.6초 동안은 직전 안내를 그대로 둔다', () => {
  const session = createGuidanceSession(recipe);
  const before = feed(session, MATCHING, 0, 1000).at(-1)!;
  assert.equal(before.ready, true);

  const during = feed(session, NOBODY, 1100, 1500);
  assert.ok(during.every((output) => output === before));

  const gone = session.update(NOBODY, 1600);
  assert.equal(gone.instruction, 'no-person');
  assert.equal(gone.phrase, '사람이 화면에 안 보여요');
  assert.equal(gone.ready, false);
  assert.equal(gone.matchPercent, null);
});

test('사람이 다시 나타나면 바로 안내한다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 500);
  feed(session, NOBODY, 600, 1500);
  const back = session.update(fakeObservation({ box: scaledBox(0.8) }), 1600);
  assert.equal(back.instruction, 'move-closer');
});

test('처음부터 사람이 없으면 없다고 한다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(session.update(NOBODY, 0).instruction, 'no-person');
});

test('합격선 근처에서 숫자가 떨려도 안내가 깜빡이지 않는다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 1000);
  const a = fakeObservation({ box: scaledBox(0.885) });
  const b = fakeObservation({ box: scaledBox(0.905) });
  const instructions: string[] = [];
  for (let now = 1100; now <= 5000; now += 100) {
    instructions.push(session.update(now % 200 === 0 ? a : b, now).instruction);
  }
  const changes = instructions.filter((instruction, index) => index > 0 && instruction !== instructions[index - 1]).length;
  assert.ok(changes <= 1, `안내가 ${changes}번 바뀜: ${instructions.join(',')}`);
  assert.equal(instructions.at(-1), 'move-closer');
});

test('완충: 앞으로 가라는 안내는 충분히 가까워져야 꺼진다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, fakeObservation({ box: scaledBox(0.8) }), 0, 1000);

  // 합격선(10%) 안쪽인 8% 차이까지 왔지만, 떠 있던 안내는 5% 안으로 들어와야 꺼진다.
  const almost = feed(session, fakeObservation({ box: scaledBox(0.92) }), 1100, 3000);
  assert.equal(almost.at(-1)!.instruction, 'move-closer');

  const closeEnough = feed(session, fakeObservation({ box: scaledBox(0.97) }), 3100, 5000);
  assert.equal(closeEnough.at(-1)!.instruction, 'hold');
  assert.equal(closeEnough.at(-1)!.ready, true);
});

test('같은 안내가 이어지는 동안 문장은 "많이"에서 "살짝"으로만 바뀐다', () => {
  const session = createGuidanceSession(recipe);
  const veryFar = fakeObservation({ box: scaledBox(0.5) });
  const far = fakeObservation({ box: scaledBox(0.8) });

  assert.equal(session.update(veryFar, 0).phrase, '훨씬 가까이 가요');
  assert.equal(feed(session, far, 100, 2000).at(-1)!.phrase, '한 걸음 앞으로');
  assert.equal(feed(session, veryFar, 2100, 4000).at(-1)!.phrase, '한 걸음 앞으로');
});

test('일치도와 측정값은 떨림을 편 값으로 나온다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 500);
  const output = session.update(SHIFTED_RIGHT, 600);
  assert.equal(output.measurement.status, 'measured');
  if (output.measurement.status !== 'measured') return;
  // 실제로는 0.3만큼 옮겨졌지만 한 장면만으로는 3분의 1쯤만 반영된다.
  assert.ok(output.measurement.horizontalOffset > 0.05 && output.measurement.horizontalOffset < 0.15);
  assert.ok(output.matchPercent != null && output.matchPercent < 100);
});

test('다시 시작하면 이전 상태가 남지 않는다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, MATCHING, 0, 2000);
  session.reset();
  const output = session.update(fakeObservation({ box: scaledBox(0.8) }), 2100);
  assert.equal(output.instruction, 'move-closer');
  assert.equal(output.ready, false);
});

test('시각이 뒤로 가도 멈추지 않는다', () => {
  const session = createGuidanceSession(recipe);
  session.update(MATCHING, 1000);
  assert.equal(session.update(MATCHING, 500).instruction, 'hold');
});

const LEFT_ARM_UP = { ...STANDING, leftElbow: ARMS_UP.leftElbow, leftWrist: ARMS_UP.leftWrist };
const RIGHT_ARM_UP = { ...STANDING, rightElbow: ARMS_UP.rightElbow, rightWrist: ARMS_UP.rightWrist };

test('너무 가까이 와서 사람을 놓치면 "안 보여요" 대신 뒤로 가라고 한다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, fakeObservation({ box: scaledBox(1.4) }), 0, 1000);
  const lost = { ...fakeObservation({ box: REF_BOX }), person: null, landmarks: {} } as Observation;
  const output = feed(session, lost, 1100, 3000).at(-1)!;
  assert.equal(output.instruction, 'move-back');
  assert.equal(output.ready, false);
  // 멀리서 놓친 것은 그대로 "안 보여요"다.
  const far = createGuidanceSession(recipe);
  feed(far, fakeObservation({ box: scaledBox(0.8) }), 0, 1000);
  assert.equal(feed(far, lost, 1100, 3000).at(-1)!.instruction, 'no-person');
});

test('포즈 안내를 끄면 포즈가 달라도 구도만 맞으면 초록불이 켜진다', () => {
  const session = createGuidanceSession(recipe, { ...DEFAULT_GUIDANCE_CONFIG, checkPose: false });
  const output = feed(session, fakeObservation({ box: REF_BOX, pose: LEFT_ARM_UP }), 0, 1000).at(-1)!;
  assert.equal(output.instruction, 'hold');
  assert.equal(output.poseFocus, null);
  assert.equal(output.ready, true);
});

test('포즈 안내는 어느 쪽 어느 부위인지까지 말하고, 그 부위를 함께 내놓는다', () => {
  const session = createGuidanceSession(recipe);
  const output = feed(session, fakeObservation({ box: REF_BOX, pose: LEFT_ARM_UP }), 0, 1000).at(-1)!;
  assert.equal(output.instruction, 'adjust-pose');
  assert.match(output.phrase, /^왼(팔|손)을 더 내려 주세요$/);
  assert.match(output.poseFocus!.limb, /^left(UpperArm|Forearm)$/);
  assert.equal(output.ready, false);
});

test('포즈 안내가 아닐 때는 가리키는 부위가 없다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(feed(session, MATCHING, 0, 1000).at(-1)!.poseFocus, null);
  assert.equal(session.update(NOBODY, 5000).poseFocus, null);
});

test('두 팔이 다 다를 때 더 많이 다른 쪽이 장면마다 바뀌어도 말하는 부위는 그대로다', () => {
  const session = createGuidanceSession(recipe);
  // 두 팔을 다 들었는데, 짝수 장면에서는 왼쪽이 조금 더, 홀수 장면에서는 오른쪽이 조금 더 다르다.
  const leftWorse = fakeObservation({ box: REF_BOX, pose: { ...ARMS_UP, leftWrist: { x: 0.1, y: -0.02 }, rightWrist: { x: 0.99, y: 0.06 } } });
  const rightWorse = fakeObservation({ box: REF_BOX, pose: { ...ARMS_UP, rightWrist: { x: 0.9, y: -0.02 }, leftWrist: { x: 0.01, y: 0.06 } } });
  const phrases = new Set<string>();
  const sides = new Set<string>();
  for (let now = 0; now <= 4000; now += 100) {
    const output = session.update(now % 200 === 0 ? leftWorse : rightWorse, now);
    assert.equal(output.instruction, 'adjust-pose');
    phrases.add(output.phrase);
    sides.add(output.poseFocus!.screenSide!);
  }
  assert.equal(sides.size, 1, `말하는 쪽이 바뀜: ${[...phrases].join(' / ')}`);
});

test('말하던 부위를 고치면 아직 다른 부위로 넘어간다', () => {
  const session = createGuidanceSession(recipe);
  const both = fakeObservation({ box: REF_BOX, pose: ARMS_UP });
  const first = feed(session, both, 0, 1000).at(-1)!;
  const firstSide = first.poseFocus!.screenSide!;

  // 처음 말한 쪽 팔만 내렸다. 반대쪽 팔은 아직 들고 있다.
  const fixedOne = fakeObservation({ box: REF_BOX, pose: firstSide === 'left' ? RIGHT_ARM_UP : LEFT_ARM_UP });
  const outputs = feed(session, fixedOne, 1100, 2500);
  // 바로 바뀌지 않고 잠깐(0.35초) 이어진 뒤에 바뀐다.
  assert.equal(outputs[0].poseFocus!.screenSide, firstSide);
  const last = outputs.at(-1)!;
  assert.equal(last.instruction, 'adjust-pose');
  assert.notEqual(last.poseFocus!.screenSide, firstSide);
  assert.match(last.phrase, firstSide === 'left' ? /^오른/ : /^왼/);
});

test('포즈를 다 맞추면 포즈 안내가 꺼지고 초록불이 켜진다', () => {
  const session = createGuidanceSession(recipe);
  feed(session, fakeObservation({ box: REF_BOX, pose: ARMS_UP }), 0, 1000);
  const done = feed(session, MATCHING, 1100, 4000).at(-1)!;
  assert.equal(done.instruction, 'hold');
  assert.equal(done.poseFocus, null);
  assert.equal(done.ready, true);
});

test('장면이 한동안 끊겼다 돌아오면 옛 초록불을 이어 가지 않는다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(feed(session, MATCHING, 0, 2000).at(-1)!.ready, true);
  const back = session.update(fakeObservation({ box: { ...REF_BOX, x: REF_BOX.x + 0.25 } }), 62000);
  assert.equal(back.ready, false);
  assert.equal(back.instruction, 'pan-camera-right');
});

test('관절이 잠깐 흐려져도 사람 틀로 갈아타서 초록불을 켜지 않는다', () => {
  const session = createGuidanceSession(recipe);
  const far = fakeObservation({ box: { x: 0.34, y: 0.18, width: 0.32, height: 0.64 } });
  // 모자와 가방 때문에 틀은 레퍼런스만큼 크다.
  const clear = { ...far, person: REF_BOX };
  const blurry = { frameAspect: far.frameAspect, person: REF_BOX, landmarks: {} };
  for (let now = 0; now <= 12000; now += 100) {
    const output = session.update(now % 1000 < 600 ? clear : blurry, now);
    assert.equal(output.ready, false, `${now}ms`);
    assert.equal(output.instruction, 'move-closer', `${now}ms`);
  }
});

test('구도가 맞아도 흐리면 초점 안내가 뜨고 초록불이 켜지지 않는다', () => {
  const session = createGuidanceSession(recipe);
  const outputs = feed(session, { ...MATCHING, blur: 0.77 }, 0, 3000);
  assert.ok(outputs.every((output) => output.instruction === 'refocus' && !output.ready));
});

test('초록불이 켜진 뒤 초점이 나가면 꺼지고, 초점이 돌아오면 다시 켜진다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(feed(session, { ...MATCHING, blur: 0.35 }, 0, 1500).at(-1)!.ready, true);
  assert.equal(feed(session, { ...MATCHING, blur: 0.77 }, 1600, 3000).at(-1)!.instruction, 'refocus');
  assert.equal(feed(session, { ...MATCHING, blur: 0.35 }, 3100, 5500).at(-1)!.ready, true);
});

test('흐려도 구도가 틀렸으면 구도 안내를 먼저 한다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(session.update({ ...SHIFTED_RIGHT, blur: 0.77 }, 0).instruction, 'pan-camera-right');
});

test('흐림을 못 재면 예전처럼 초록불이 켜진다', () => {
  const session = createGuidanceSession(recipe);
  assert.equal(feed(session, MATCHING, 0, 1500).at(-1)!.ready, true);
});

/** 왼팔만 몸에서 degrees만큼 벌린 자세. 사람 틀이 정사각형이 아니라서 가로를 비율로 나눈다. */
function leftArmOut(degrees: number): typeof STANDING {
  const turn = (degrees * Math.PI) / 180;
  const perX = REF_BOX.width * 0.8;
  const perY = REF_BOX.height;
  const from = STANDING.leftShoulder;
  const rotate = (point: { x: number; y: number }) => {
    const dx = (point.x - from.x) * perX;
    const dy = (point.y - from.y) * perY;
    return { x: from.x + (dx * Math.cos(turn) - dy * Math.sin(turn)) / perX, y: from.y + (dx * Math.sin(turn) + dy * Math.cos(turn)) / perY };
  };
  return { ...STANDING, leftElbow: rotate(STANDING.leftElbow), leftWrist: rotate(STANDING.leftWrist) };
}

test('팔 하나가 25도 넘게 다르면 초록불이 켜지지 않고, 15도쯤이면 켜진다', () => {
  const far = feed(createGuidanceSession(recipe), fakeObservation({ box: REF_BOX, pose: leftArmOut(32) }), 0, 2000).at(-1)!;
  assert.equal(far.instruction, 'adjust-pose');
  assert.equal(far.ready, false);
  assert.equal(far.phrase, '왼팔을 조금 더 몸에 붙여 주세요');
  const near = feed(createGuidanceSession(recipe), fakeObservation({ box: REF_BOX, pose: leftArmOut(15) }), 0, 2000).at(-1)!;
  assert.equal(near.ready, true);
});

test('"조금 더"라고 말하기 시작하면 경계에서 떨려도 "더"로 돌아가지 않는다', () => {
  const session = createGuidanceSession(recipe);
  const phrases = new Set<string>();
  for (let now = 0; now <= 4000; now += 100) {
    phrases.add(session.update(fakeObservation({ box: REF_BOX, pose: leftArmOut(now % 400 < 200 ? 41 : 49) }), now).phrase);
  }
  assert.ok(phrases.size <= 2, [...phrases].join(' / '));
});

test('어두워서 초점 안내가 5초 넘게 이어지면 더는 초록불을 막지 않고, 구도가 틀어지면 다시 본다', () => {
  const session = createGuidanceSession(recipe);
  const blurry = { ...MATCHING, blur: 0.77 };
  assert.ok(feed(session, blurry, 0, 4800).every((output) => !output.ready));
  assert.equal(feed(session, blurry, 4900, 7000).at(-1)!.ready, true);
  feed(session, { ...SHIFTED_RIGHT, blur: 0.77 }, 7100, 8000);
  assert.equal(feed(session, blurry, 8100, 9500).at(-1)!.instruction, 'refocus');
});

test('"앉아 주세요"를 10초 말해도 그대로면 그만 말하고 나머지를 맞춘다', () => {
  const sitting = { ...STANDING, leftKnee: { x: 0.38, y: 0.53 }, rightKnee: { x: 0.62, y: 0.53 } };
  const box = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
  const made = buildRecipe(fakeObservation({ box, pose: sitting }));
  assert.ok(made.ok);
  if (!made.ok) return;
  const session = createGuidanceSession(made.recipe, { ...DEFAULT_GUIDANCE_CONFIG, checkPose: false });
  const said = new Map<number, string>();
  for (let at = 0; at <= 14000; at += 100) said.set(at, session.update(fakeObservation({ box }), at).instruction);
  assert.equal(said.get(3000), 'sit-down');
  assert.equal(said.get(9000), 'sit-down');
  assert.equal(said.get(12000), 'hold');
});
