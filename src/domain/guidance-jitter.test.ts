import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuidanceSession, type GuidanceOutput } from './guidance-session.ts';
import type { Observation } from './observation.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { buildRecipe } from './recipe.ts';
import { ARMS_UP, fakeObservation, seededRandom, shaken, type Shake } from './test-observations.ts';

/**
 * 떨림 시험. 실제 카메라에서는 관절 점과 사람 틀이 장면마다 조금씩 떨리고, 폰을 든 손도 흔들리고,
 * 가끔은 사람을 한두 장면 놓친다. 그런 상황을 흉내 내서 20초씩 돌려 보고 안내가 깜빡이지 않는지 본다.
 * 설계도의 통과 기준 "안내가 깜빡이지 않는다"를 지키는 시험이다.
 */

const REF_BOX: NormalizedBox = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
const built = buildRecipe(fakeObservation({ box: REF_BOX }));
if (!built.ok) throw new Error(built.reason);
const recipe = built.recipe;

/** 보통 떨림: 관절 0.6%, 사람 틀 0.8%, 손 흔들림 1%. */
const NORMAL: Shake = { joints: 0.006, box: 0.008, hand: 0.01 };
/** 심한 떨림: 보통의 두 배. 어두운 곳이나 걸으면서 찍는 경우. */
const ROUGH: Shake = { joints: 0.012, box: 0.015, hand: 0.02 };

const NOBODY: Observation = { frameAspect: 0.8, person: null, landmarks: {} };

function scaledBox(ratio: number): NormalizedBox {
  const width = REF_BOX.width * ratio;
  const height = REF_BOX.height * ratio;
  const noseY = REF_BOX.y + 0.08 * REF_BOX.height;
  return { x: 0.5 - width / 2, y: noseY - 0.08 * height, width, height };
}

type Run = { outputs: GuidanceOutput[]; settled: GuidanceOutput[]; changes: number; readyShare: number };

/** 1초에 10장면씩(시각도 조금씩 들쭉날쭉하게) seconds초 동안 돌린다. 처음 2초는 자리 잡는 시간으로 빼고 센다. */
function simulate(
  scene: (nowMs: number) => Observation,
  shake: Shake,
  seed: number,
  options: { seconds?: number; dropRate?: number } = {},
): Run {
  const random = seededRandom(seed);
  const session = createGuidanceSession(recipe);
  const outputs: GuidanceOutput[] = [];
  const frames = (options.seconds ?? 20) * 10;
  for (let frame = 0; frame < frames; frame += 1) {
    const now = Math.round(frame * 100 + (random() - 0.5) * 30);
    const dropped = options.dropRate != null && random() < options.dropRate;
    outputs.push(session.update(dropped ? NOBODY : shaken(scene(now), shake, random, now), now));
  }
  const settled = outputs.slice(20);
  const changes = settled.filter((output, index) => index > 0 && output.instruction !== settled[index - 1].instruction).length;
  const readyShare = settled.filter((output) => output.ready).length / settled.length;
  return { outputs, settled, changes, readyShare };
}

const SEEDS = [1, 2, 3, 4, 5];

test('잘 맞은 상태에서는 심하게 떨리고 열 장면에 한 번씩 사람을 놓쳐도 초록불이 꺼지지 않는다', () => {
  for (const seed of SEEDS) {
    const run = simulate(() => fakeObservation({ box: REF_BOX }), ROUGH, seed, { dropRate: 0.1 });
    assert.equal(run.changes, 0, `seed ${seed}: 안내가 ${run.changes}번 바뀜`);
    assert.ok(run.settled.every((output) => output.ready), `seed ${seed}: 초록불 ${Math.round(run.readyShare * 100)}%`);
  }
});

test('확실히 먼 상태에서는 심하게 떨려도 줄곧 가까이 가라고 한다', () => {
  for (const seed of SEEDS) {
    const run = simulate(() => fakeObservation({ box: scaledBox(0.8) }), ROUGH, seed);
    assert.ok(run.outputs.every((output) => output.instruction === 'move-closer' && !output.ready), `seed ${seed}`);
  }
});

test('합격선 근처에서는 손이 흔들려도 20초 동안 안내가 두세 번 넘게 바뀌지 않는다', () => {
  // 합격선에 딱 걸친 경우와, 합격선 바로 안쪽이라 손이 흔들릴 때마다 선을 넘나드는 경우.
  const scenes: [string, () => Observation][] = [
    ['크기 10% 차이', () => fakeObservation({ box: scaledBox(0.9) })],
    ['크기 8% 차이', () => fakeObservation({ box: scaledBox(0.92) })],
    ['가로 6% 차이', () => fakeObservation({ box: { ...REF_BOX, x: REF_BOX.x + 0.06 } })],
    ['가로 5% 차이', () => fakeObservation({ box: { ...REF_BOX, x: REF_BOX.x + 0.05 } })],
    ['세로 6% 차이', () => fakeObservation({ box: { ...REF_BOX, y: REF_BOX.y + 0.06 } })],
    ['세로 5% 차이', () => fakeObservation({ box: { ...REF_BOX, y: REF_BOX.y + 0.05 } })],
  ];
  for (const [name, scene] of scenes) {
    for (const [shake, limit] of [[NORMAL, 2], [ROUGH, 3]] as const) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const run = simulate(scene, shake, seed);
        assert.ok(run.changes <= limit, `${name}, seed ${seed}: 안내가 ${run.changes}번 바뀜`);
      }
    }
  }
});

test('포즈가 확실히 다르면 떨려도 줄곧 포즈를 말하고, 말하는 쪽이 왔다 갔다 하지 않는다', () => {
  for (const seed of SEEDS) {
    const run = simulate(() => fakeObservation({ box: REF_BOX, pose: ARMS_UP }), NORMAL, seed);
    assert.ok(run.outputs.every((output) => output.instruction === 'adjust-pose'), `seed ${seed}`);
    const sideChanges = run.settled.filter(
      (output, index) => index > 0 && output.poseFocus?.screenSide !== run.settled[index - 1].poseFocus?.screenSide,
    ).length;
    assert.ok(sideChanges <= 1, `seed ${seed}: 말하는 쪽이 ${sideChanges}번 바뀜`);
  }
});

test('포즈가 같으면 관절이 심하게 떨려도 포즈를 고치라고 하지 않는다', () => {
  for (const seed of SEEDS) {
    const run = simulate(() => fakeObservation({ box: REF_BOX }), ROUGH, seed);
    assert.ok(run.outputs.every((output) => output.instruction !== 'adjust-pose'), `seed ${seed}`);
  }
});

test('멀리서 걸어와 자리를 잡으면 안내는 한 번만 바뀌고 곧 초록불이 켜진다', () => {
  // 3초 동안 70% 크기에서 100% 크기까지 다가온 뒤 멈춘다.
  const approach = (nowMs: number) => fakeObservation({ box: scaledBox(Math.min(1, 0.7 + 0.1 * (nowMs / 1000))) });
  for (const seed of SEEDS) {
    const random = seededRandom(seed);
    const session = createGuidanceSession(recipe);
    const outputs: GuidanceOutput[] = [];
    for (let now = 0; now <= 8000; now += 100) outputs.push(session.update(shaken(approach(now), NORMAL, random, now), now));

    const instructions = outputs.map((output) => output.instruction);
    const changes = instructions.filter((instruction, index) => index > 0 && instruction !== instructions[index - 1]).length;
    assert.equal(instructions[0], 'move-closer');
    assert.equal(changes, 1, `seed ${seed}: ${instructions.join(',')}`);
    // 문장은 "훨씬 가까이"에서 "한 걸음 앞으로"로 한 번만 약해진다.
    const phrases = outputs.filter((output) => output.instruction === 'move-closer').map((output) => output.phrase);
    const weakened = phrases.filter((phrase, index) => index > 0 && phrase !== phrases[index - 1]).length;
    assert.ok(weakened <= 1, `seed ${seed}: 문장이 ${weakened}번 바뀜`);
    // 다 온 뒤(3초) 2초 안에 초록불.
    const firstReady = outputs.findIndex((output) => output.ready);
    assert.ok(firstReady > 0 && firstReady * 100 <= 5000, `seed ${seed}: 초록불 ${firstReady * 100}ms`);
    assert.ok(outputs.slice(firstReady).every((output) => output.ready), `seed ${seed}: 초록불이 다시 꺼짐`);
  }
});

test('사람을 열 장면 중 세 장면꼴로 놓쳐도 "사람이 안 보여요"는 거의 뜨지 않는다', () => {
  for (const seed of SEEDS) {
    const run = simulate(() => fakeObservation({ box: REF_BOX }), NORMAL, seed, { dropRate: 0.3 });
    const missing = run.settled.filter((output) => output.instruction === 'no-person').length;
    assert.ok(missing <= 3, `seed ${seed}: ${missing}장면`);
  }
});

test('안내대로 걷고 멈추는 데 0.5초가 걸리는 사람도 지나쳐 갔다 왔다 하지 않고 초록불까지 간다', () => {
  // 안내가 바뀐 것을 보고 0.5초 뒤에 움직임을 바꾸는 촬영자. "많이"면 성큼, "살짝"이면 천천히 움직인다.
  let reversals = 0, runs = 0, slowest = 0;
  for (const start of [0.55, 0.7, 1.4, 1.7]) {
    for (let seed = 1; seed <= 10; seed += 1) {
      const random = seededRandom(seed * 100 + Math.round(start * 10));
      const session = createGuidanceSession(recipe);
      let size = start, shift = (random() - 0.5) * 0.3, readyAt: number | null = null;
      let acting: GuidanceOutput | null = null;
      const seen: GuidanceOutput[] = [], spoken: string[] = [];
      for (let now = 0; now < 30_000; now += 100) {
        const box = scaledBox(size);
        const output = session.update(shaken(fakeObservation({ box: { ...box, x: box.x + shift } }), NORMAL, random, now), now);
        if (output.ready) { readyAt = now; break; }
        if (spoken.at(-1) !== output.instruction) spoken.push(output.instruction);
        seen.push(output);
        acting = seen[seen.length - 6] ?? null;
        const fast = acting?.strength === 'large';
        if (acting?.instruction === 'move-closer') size *= fast ? 1.03 : 1.012;
        if (acting?.instruction === 'move-back') size /= fast ? 1.03 : 1.012;
        if (acting?.instruction === 'pan-camera-right') shift -= fast ? 0.015 : 0.006;
        if (acting?.instruction === 'pan-camera-left') shift += fast ? 0.015 : 0.006;
      }
      assert.ok(readyAt != null, `크기 ${start}, seed ${seed}: 30초 안에 초록불이 안 켜짐 (${spoken.join(' ')})`);
      runs += 1;
      slowest = Math.max(slowest, readyAt);
      if (spoken.includes('move-closer') && spoken.includes('move-back')) reversals += 1;
    }
  }
  assert.ok(reversals <= runs * 0.15, `${runs}번 가운데 ${reversals}번 앞뒤로 왔다 갔다 함`);
  assert.ok(slowest <= 20_000, `가장 오래 걸린 경우 ${slowest / 1000}초`);
});
