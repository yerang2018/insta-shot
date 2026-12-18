import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidanceSession, type GuidanceOutput, type GuidanceSession } from './guidance-session.ts';
import type { Observation } from './observation.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { buildRecipe } from './recipe.ts';
import { fakeObservation } from './test-observations.ts';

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

  // 합격선(10%) 안쪽인 8% 차이까지 왔지만, 떠 있던 안내는 7% 안으로 들어와야 꺼진다.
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
