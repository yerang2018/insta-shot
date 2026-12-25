import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Observation } from './observation.ts';
import { lookIndex, type LookScale } from './selfie-look.ts';
import {
  chooseSelfieInstruction, createSelfieSession, FRONT_HALF_LONG_SIDE, heightOf, KIND_LIFT, rankSpots, readSelfie, SCORE_OK, selfieScore, selfieScoreParts,
  type SelfieOutput, type SelfieSpot, type SelfieTable,
} from './selfie.ts';
import {
  createSelfieSetup, DEFAULT_SETUP_CONFIG, fitProfile, parseProfile, personalHeight, personalHeights, PROFILE_VERSION, SETUP_STEPS, setupSummary,
  type SelfieProfile, type SetupOutput, type SetupSample,
} from './selfie-setup.ts';
import { SELFIES } from './selfie-table.ts';
import { SELFIE_PHRASES, SETUP_PHRASES, SETUP_SUMMARIES, selfieProfileNote, selfieScoreLabel, setupPhrase, setupProgressLabel } from './phrases.ts';

const SCALE: LookScale = { lower: [-0.6, 0.25], jaw: [0.77, 0.1], noseL: [0.36, 0.06], eyeMouth: [0.51, 0.05] };
/** 세로 인상이 look이 되는 네 비율. */
const shapeFor = (look: number) => ({ lower: Math.exp(-0.6 - 0.25 * look), jaw: 0.77 - 0.1 * look, noseL: 0.36 + 0.06 * look, eyeMouth: 0.51 + 0.05 * look, side: 0, wide: 1.25 });

type Hold = { lift?: number; size?: number; x?: number; y?: number; roll?: number; yaw?: number; phoneRoll?: number; look?: number | null; pitch?: number };
/** 앞 카메라에 비친 얼굴. lift는 폰이 눈보다 몇 도 위에 있는지, look은 그때 찍힌 세로 인상(null이면 얼굴 점을 못 읽은 장면). */
function selfie({ lift = 8, size = 0.36, x = 0.62, y = 0.36, roll = 5, yaw = 20, phoneRoll = 0, look = 0, pitch = 10 }: Hold = {}): Observation {
  const eyeBelow = Math.atan((y - size * 0.1 - 0.5) * 2 * FRONT_HALF_LONG_SIDE) * 180 / Math.PI;
  const face: NonNullable<Observation['face']> = { box: { x: x - size / 2, y: y - size / 2, width: size, height: size }, roll, yaw, pitch };
  if (look != null) face.shape = shapeFor(look);
  return { frameAspect: 0.75, person: null, landmarks: {}, rollDegrees: phoneRoll, pitchDownDegrees: eyeBelow - lift, face };
}

/** 한 사람: 고개를 반듯이 두고 폰을 lift도 올리면 세로 인상이 base + perLift × lift가 된다. 고개를 돌리면 perTurn만큼 더 바뀐다. */
type Person = { base: number; perLift: number; perTurn?: number; noise?: number };
const lookOf = (who: Person, lift: number, yaw: number, at = 0) =>
  who.base + who.perLift * lift + (who.perTurn ?? 0) * Math.abs(yaw) + (who.noise ?? 0) * Math.sin(at * 12.9898) ;
const seen = (who: Person, lift: number, yaw = 0, at = 0) => selfie({ lift, yaw, look: lookOf(who, lift, yaw, at) });

function spot(id: string, over: Partial<SelfieSpot> = {}): SelfieSpot {
  return { id, kind: 'eye', count: 3, faceHeight: [0.32, 0.36, 0.39], faceX: [0.55, 0.62, 0.68], faceY: [0.31, 0.36, 0.41], roll: [-6, 7, 17], yaw: [-6, 20, 36], lower: null, look: [-0.3, 0.2, 0.7], ...over };
}
const table = (...spots: SelfieSpot[]): SelfieTable => ({ photos: spots.reduce((sum, item) => sum + item.count, 0), faceLight: [0.37, 0.48, 0.65], look: SCALE, spots });

/** 내 얼굴 알려 주기를 차례대로 밟는다. 자세마다 ms 동안 100ms 간격으로 보여 준다. */
function walk(setup: ReturnType<typeof createSelfieSetup>, who: Person, moves: { lift: number; yaw?: number; ms: number }[], fromMs = 0): { out: SetupOutput; at: number } {
  let out!: SetupOutput, at = fromMs;
  for (const move of moves) for (let t = 0; t < move.ms; t += 100, at += 100) out = setup.update(seen(who, move.lift, move.yaw ?? 0, at), at);
  return { out, at };
}
const AVERAGE: Person = { base: 0, perLift: 0.035 };
const FIVE = [{ lift: 6, ms: 1200 }, { lift: 28, ms: 1500 }, { lift: -14, ms: 1500 }, { lift: 6, yaw: 26, ms: 1500 }, { lift: 6, yaw: -26, ms: 1500 }];
function profileOf(who: Person): SelfieProfile {
  const { out } = walk(createSelfieSetup(table(spot('a'))), who, FIVE);
  assert.equal(out.step, 'done');
  return out.profile!;
}
function run(session: ReturnType<typeof createSelfieSession>, hold: Hold, fromMs: number, ms: number): SelfieOutput {
  let out!: SelfieOutput;
  for (let t = fromMs; t <= fromMs + ms; t += 100) out = session.update(selfie(hold), t);
  return out;
}

test('세로 인상은 기준 평균이면 0이고, 위에서 찍힌 모습일수록 커진다', () => {
  assert.ok(Math.abs(lookIndex(shapeFor(0), SCALE)!) < 1e-9);
  assert.ok(Math.abs(lookIndex(shapeFor(1.2), SCALE)! - 1.2) < 1e-9);
  assert.ok(lookIndex({ lower: 0.4 }, SCALE)! > 0 && lookIndex({ lower: 0.9 }, SCALE)! < 0, '턱 쪽이 짧게 찍히면 위에서 찍힌 모습');
  assert.equal(lookIndex({ jaw: 0.7, noseL: 0.4, eyeMouth: 0.5 }, SCALE), null, '턱 쪽 비율이 없으면 재지 않는다');
  assert.equal(lookIndex(null, SCALE), null);
  assert.ok(lookIndex({ lower: 0.55, jaw: 5 }, SCALE)! > -2, '한 값이 튀어도 끝까지 끌려가지 않는다');
});

test('세로 인상은 눈금을 줄 때만 읽고, 고개를 많이 돌리거나 기울인 장면에서는 읽지 않는다', () => {
  assert.equal(readSelfie(selfie({ look: 0.8 }))!.look, null);
  assert.ok(Math.abs(readSelfie(selfie({ look: 0.8 }), SCALE)!.look! - 0.8) < 1e-9);
  assert.equal(readSelfie(selfie({ look: 0.8, yaw: 50 }), SCALE)!.look, null);
  assert.equal(readSelfie(selfie({ look: 0.8, roll: -48 }), SCALE)!.look, null);
  assert.equal(readSelfie(selfie({ look: null }), SCALE)!.look, null);
});

test('다섯 걸음을 밟으면 그 사람의 직선을 얻는다: 정면, 위, 아래, 한쪽, 반대쪽', () => {
  const setup = createSelfieSetup(table(spot('a')));
  const who: Person = { base: -0.4, perLift: 0.04, perTurn: 0.005 };
  let step = walk(setup, who, [{ lift: 6, ms: 500 }]);
  assert.deepEqual([step.out.step, step.out.number, step.out.profile], ['front', 1, null]);
  assert.ok(step.out.progress > 0.4 && step.out.progress < 1);
  step = walk(setup, who, [{ lift: 6, ms: 600 }], step.at);
  assert.equal(step.out.step, 'up');
  step = walk(setup, who, [{ lift: 15, ms: 800 }], step.at);
  assert.equal(step.out.step, 'up', '9도만 올려서는 안 넘어간다');
  assert.ok(Math.abs(step.out.progress - 0.5) < 0.01);
  step = walk(setup, who, [{ lift: 27, ms: 500 }], step.at);
  assert.deepEqual([step.out.step, step.out.reversed], ['down', false]);
  step = walk(setup, who, [{ lift: 6, ms: 500 }], step.at);
  assert.equal(step.out.step, 'down', '제자리로 돌아온 것으로는 안 넘어간다');
  step = walk(setup, who, [{ lift: -11, ms: 500 }], step.at);
  assert.equal(step.out.step, 'turn');
  step = walk(setup, who, [{ lift: 6, yaw: 25, ms: 500 }], step.at);
  assert.equal(step.out.step, 'turn-back');
  step = walk(setup, who, [{ lift: 6, yaw: 25, ms: 500 }], step.at);
  assert.equal(step.out.step, 'turn-back', '같은 쪽으로 다시 돌린 것은 안 센다');
  step = walk(setup, who, [{ lift: 6, yaw: -24, ms: 500 }], step.at);
  assert.deepEqual([step.out.step, step.out.number, step.out.progress], ['done', SETUP_STEPS.length, 1]);
  const made = step.out.profile!;
  assert.equal(made.fitted, true);
  assert.ok(Math.abs(made.perLift - 0.04) < 0.002 && Math.abs(made.base + 0.4) < 0.05 && Math.abs(made.perTurn - 0.005) < 0.002, JSON.stringify(made));
  assert.ok(made.liftSpan >= 38 && made.turnSpan >= 24 && made.samples > 40, JSON.stringify(made));
  assert.equal(walk(setup, who, [{ lift: 40, ms: 300 }], step.at).out.profile, made, '끝난 뒤에는 그대로다');
});

test('폰을 아래로 먼저 움직여도 받아 주고, 다음에는 위로 올리라고 말한다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  let step = walk(setup, AVERAGE, [{ lift: 6, ms: 1200 }, { lift: -14, ms: 500 }]);
  assert.deepEqual([step.out.step, step.out.reversed], ['down', true]);
  assert.equal(setupPhrase(step.out), SETUP_PHRASES['down-reversed']);
  step = walk(setup, AVERAGE, [{ lift: -30, ms: 500 }], step.at);
  assert.equal(step.out.step, 'down', '더 아래로 간 것은 반대쪽이 아니다');
  step = walk(setup, AVERAGE, [{ lift: 22, ms: 500 }], step.at);
  assert.equal(step.out.step, 'turn');
});

test('한 장면만 튄 것에는 넘어가지 않고, 얼굴이 안 보이거나 폰을 눕히면 그렇게 알린다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  let { out, at } = walk(setup, AVERAGE, [{ lift: 6, ms: 1200 }, { lift: 30, ms: 200 }, { lift: 6, ms: 300 }]);
  assert.equal(out.step, 'up');
  out = setup.update({ frameAspect: 0.75, person: null, landmarks: {} }, at);
  assert.deepEqual([out.step, out.hint, setupPhrase(out)], ['up', 'no-face', SELFIE_PHRASES['no-face']]);
  out = setup.update(selfie({ phoneRoll: 85 }), at + 100);
  assert.deepEqual([out.hint, setupPhrase(out)], ['sideways', SELFIE_PHRASES.sideways]);
  // 정면 걸음에서 고개를 돌리고 있으면 처음부터 다시 센다.
  const again = createSelfieSetup(table(spot('a')));
  const turned = walk(again, AVERAGE, [{ lift: 6, ms: 500 }, { lift: 6, yaw: 30, ms: 300 }, { lift: 6, ms: 500 }]);
  assert.equal(turned.out.step, 'front');
  assert.equal(walk(again, AVERAGE, [{ lift: 6, ms: 500 }], turned.at).out.step, 'up');
});

test('한 걸음에 오래 머물면 건너뛰기를 보여 주고, 건너뛰면 모은 것만으로 끝낸다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  let { out, at } = walk(setup, AVERAGE, [{ lift: 6, ms: 1200 }, { lift: 8, ms: 19000 }]);
  assert.deepEqual([out.step, out.stuck], ['up', false]);
  ({ out, at } = walk(setup, AVERAGE, [{ lift: 8, ms: 2000 }], at));
  assert.equal(out.stuck, true);
  out = setup.finish(at);
  assert.equal(out.step, 'done');
  assert.equal(out.profile!.fitted, false, '폰을 거의 안 움직였으면 직선을 믿지 않는다');
  assert.equal(personalHeights(table(spot('a')), out.profile), null);
  assert.equal(setupSummary(table(spot('a')), out.profile), 'unfit');
  setup.reset();
  assert.equal(setup.update(seen(AVERAGE, 6), at + 100).step, 'front');
});

test('직선은 값이 조금 흔들려도 맞추고, 거꾸로 나오거나 흩어지면 믿지 않는다', () => {
  const noisy = profileOf({ base: 0.3, perLift: 0.035, noise: 0.25 });
  assert.equal(noisy.fitted, true);
  assert.ok(Math.abs(noisy.perLift - 0.035) < 0.008, String(noisy.perLift));
  const samples = (slope: number, noise: number): SetupSample[] => Array.from({ length: 60 }, (_, i) => ({ lift: -15 + i, turn: 0, look: slope * (-15 + i) + noise * Math.sin(i * 7.3) }));
  assert.equal(fitProfile(samples(-0.03, 0), 1).fitted, false, '폰을 올릴수록 아래에서 찍힌 모습이 되는 것은 잘못 읽은 것');
  assert.equal(fitProfile(samples(0.012, 2), 1).fitted, false, '흩어진 값');
  assert.equal(fitProfile(samples(0.035, 0).slice(0, 15), 1).fitted, false, '장면이 적고 움직인 폭이 좁다');
  assert.equal(fitProfile([], 1).fitted, false);
  assert.equal(fitProfile(samples(0.035, 0), 77).madeAt, 77);
});

test('내 얼굴에 맞춘 폰 높이: 아래에서 찍힌 것처럼 나오는 얼굴은 더 높이, 위에서 찍힌 것처럼 나오는 얼굴은 더 낮게', () => {
  const eye = spot('eye'), usual = KIND_LIFT.eye!;
  const average = personalHeight(profileOf(AVERAGE), eye)!;
  assert.deepEqual(average, [2, 6, 10], '세로 인상 0.2는 0.035로 나누면 6도쯤');
  const long = personalHeight(profileOf({ base: -0.4, perLift: 0.035 }), eye)!;
  const short = personalHeight(profileOf({ base: 0.5, perLift: 0.035 }), eye)!;
  assert.ok(long[1] > average[1] && short[1] < average[1], `${short} < ${average} < ${long}`);
  assert.deepEqual(long, [13, 17, 21]);
  assert.equal(short[1], usual[0] - 4, '종류의 범위에서 4도까지만 내려간다');
  assert.equal(personalHeight(profileOf({ base: -2, perLift: 0.035 }), eye)![1], usual[2] + 8, '8도까지만 올라간다');
  // 고개를 돌린 자리는 돌린 만큼을 빼고 구한다.
  const turning = profileOf({ base: 0, perLift: 0.04, perTurn: 0.01 });
  assert.equal(personalHeight(turning, spot('t', { yaw: [10, 20, 30], look: [0, 0.6, 1.2] }))![1], 10);
  assert.equal(personalHeight(turning, spot('f', { yaw: [-5, 0, 5], look: [0, 0.6, 1.2] }))![1], 15);
});

test('높이를 따지지 않는 자리, 기준이 없는 자리, 믿을 수 없는 기록에는 내 높이를 만들지 않는다', () => {
  const made = profileOf(AVERAGE);
  assert.equal(personalHeight(made, spot('tilted', { kind: 'tilted' })), null);
  assert.equal(personalHeight(made, spot('none', { look: null })), null);
  assert.equal(personalHeight({ ...made, fitted: false }, spot('a')), null);
  assert.equal(personalHeight(null, spot('a')), null);
  const heights = personalHeights(table(spot('a'), spot('tilted', { kind: 'tilted' }), spot('low', { kind: 'low', look: [-1.6, -1.1, -0.6] })), made)!;
  assert.deepEqual(Object.keys(heights), ['a', 'low']);
  assert.ok(heights.low![1] <= -22 && heights.low![1] >= -49, String(heights.low));
});

test('끝나면 보통보다 높이 드는 얼굴인지 낮게 드는 얼굴인지 한 줄로 말한다', () => {
  const set = table(spot('a', { count: 19 }), spot('b', { kind: 'high', count: 3 }));
  assert.equal(setupSummary(set, profileOf({ base: -0.4, perLift: 0.035 })), 'higher');
  assert.equal(setupSummary(set, profileOf({ base: 0.45, perLift: 0.035 })), 'lower');
  assert.equal(setupSummary(set, profileOf({ base: -0.08, perLift: 0.035 })), 'usual');
  assert.equal(setupSummary(set, null), 'unfit');
});

test('저장한 기록은 형식이 맞을 때만 다시 쓴다', () => {
  const made = profileOf(AVERAGE);
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(made))), made);
  assert.equal(parseProfile({ ...made, version: 1 }), null, '세로 인상에 얼굴 각도가 들어가기 전의 기록은 다시 만든다');
  assert.equal(parseProfile({ ...made, version: PROFILE_VERSION + 1 }), null);
  assert.equal(parseProfile({ ...made, perLift: 'x' }), null);
  assert.equal(parseProfile({ ...made, base: null }), null);
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile('profile'), null);
});

test('점수는 기준 사진들의 한가운데면 100이고, 가장 벗어난 것 하나가 말을 꺼내는 선에 걸리면 95다', () => {
  const eye = spot('eye');
  const at = (hold: Hold) => selfieScore(readSelfie(selfie(hold), SCALE)!, eye);
  assert.equal(at({ lift: 8, roll: 7, look: 0.2 }), 100, '모두 사진들의 한가운데');
  assert.equal(at({ lift: 18 }), SCORE_OK, '폰 높이가 범위(4~15)에서 3도 벗어남');
  assert.equal(at({ lift: 28 }), 90, '그 두 배만큼 벗어남');
  assert.ok(at({ lift: 14 }) > SCORE_OK && at({ lift: 14 }) < at({ lift: 10 }), 'OK 안에서도 한가운데에 가까울수록 높다');
  assert.equal(at({ lift: 21, size: 0.5 }), at({ lift: 8, size: 0.5 }), '가장 많이 벗어난 것 하나가 점수를 정한다');
  assert.ok(at({ lift: 8, size: 0.2 }) < at({ lift: 8, size: 0.3 }) && at({ lift: 8, size: 0.3 }) < 100);
  assert.equal(at({ lift: 8, roll: 27 }), SCORE_OK, '고개 기울기도 범위(-6~17)에서 10도 벗어나면 말을 꺼내는 선이다');
  assert.ok(at({ lift: 8, roll: 35 }) < SCORE_OK, '기울기와 돌림도 다른 것과 똑같이 깎는다(기준 셀카의 각도를 따르게 하려는 것)');
  assert.equal(selfieScore(readSelfie(selfie({ lift: 8, roll: 35 }), SCALE)!, eye, undefined, false), 100, '그만 말하기로 한 것은 점수에서도 뺀다');
  assert.ok(at({ lift: 40, size: 0.9, x: 0.05, y: 0.9 }) < 80, '많이 어긋나면 크게 떨어진다');
  assert.ok(at({ lift: 55, size: 1.6, x: 0.05, y: 0.95 }) >= 0, '0 아래로는 내려가지 않는다');
  const parts = selfieScoreParts(readSelfie(selfie({ lift: 18, size: 0.36 }), SCALE)!, eye);
  assert.ok(Math.abs(parts.lift - 1) < 1e-9 && parts.size < 1e-9, '몫은 한가운데가 0, 말을 꺼내는 선이 1');
});

test('세로 인상에는 얼굴의 위아래 각도도 들어간다. 못 잰 각도(0)는 빼고 잰다', () => {
  const scale: LookScale = { ...SCALE, pitch: [12, 8] };
  const even = lookIndex({ ...shapeFor(0), pitch: 12 }, scale)!;
  assert.ok(Math.abs(even) < 1e-9, '비율도 각도도 평균이면 0');
  assert.ok(lookIndex({ ...shapeFor(0), pitch: 20 }, scale)! > even, '카메라가 얼굴을 더 위에서 보면 커진다');
  assert.ok(lookIndex({ ...shapeFor(0), pitch: -4 }, scale)! < even, '음수 각도(아래에서 봄)도 잰 값으로 쓴다');
  assert.ok(Math.abs(lookIndex({ ...shapeFor(0), pitch: 20 }, scale)! - 0.2) < 1e-9, '다섯 값 가운데 하나라 20도면 (20-12)/8 ÷ 5');
  assert.equal(lookIndex({ ...shapeFor(0), pitch: 0 }, scale), lookIndex(shapeFor(0), scale), '딱 0은 못 잰 것이다');
  assert.equal(lookIndex({ ...shapeFor(1), pitch: 30 }, SCALE), lookIndex(shapeFor(1), SCALE), '눈금에 각도가 없으면 네 비율만 쓴다');
  // 앱에서 읽을 때도 얼굴 각도가 들어간다.
  const above = readSelfie({ ...selfie({ look: 0 }), face: { ...selfie({ look: 0 }).face!, pitch: 20 } }, scale)!;
  const level = readSelfie({ ...selfie({ look: 0 }), face: { ...selfie({ look: 0 }).face!, pitch: 12 } }, scale)!;
  assert.ok(above.look! > level.look! && Math.abs(level.look!) < 1e-9);
});

test('얼굴을 알려 준 사람은 그 얼굴에 맞는 높이로 이끌고, 맞으면 95 이상과 초록불을 준다', () => {
  const set = table(spot('eye', { count: 19 }));
  const who: Person = { base: -0.4, perLift: 0.035 };
  const heights = personalHeights(set, profileOf(who))!;
  assert.deepEqual(heights.eye, [13, 17, 21]);

  // 알려 주기 전에는 보통 높이(8도)에서 맞다고 한다.
  const plain = createSelfieSession(set);
  const before = run(plain, { lift: 8, look: lookOf(who, 8, 20) }, 0, 2500);
  assert.deepEqual([before.instruction, before.ready, before.personal], ['hold', true, false]);
  assert.ok(before.score! >= SCORE_OK);

  const session = createSelfieSession(set, undefined, undefined, heights);
  const low = run(session, { lift: 8, look: lookOf(who, 8, 20) }, 0, 2500);
  assert.deepEqual([low.instruction, low.ready, low.personal], ['raise-phone', false, true]);
  assert.ok(low.score! < SCORE_OK && low.score! >= 85, String(low.score));
  const right = run(session, { lift: 17, look: lookOf(who, 17, 20) }, 2600, 3000);
  assert.deepEqual([right.instruction, right.ready], ['hold', true]);
  assert.ok(right.score! >= SCORE_OK);
  assert.equal(selfieScoreLabel(right.score!), `OK ${right.score}%`);
  assert.equal(selfieScoreLabel(88), '88%');

  // 높이를 빼면 다시 보통 높이로 본다.
  session.setHeights(null);
  const back = run(session, { lift: 20, look: lookOf(who, 20, 20) }, 6000, 2500);
  assert.deepEqual([back.instruction, back.personal], ['lower-phone', false]);
});

test('내 높이에 맞췄는데도 턱이 길게 찍히면 턱을 당기라고 하고, 폰을 더 움직이라고는 하지 않는다', () => {
  const eye = spot('eye'), height = [13, 17, 21] as [number, number, number];
  const now = (look: number) => readSelfie(selfie({ lift: 17, look }), SCALE)!;
  assert.equal(chooseSelfieInstruction(now(0.2), eye, null, undefined, true, null, height, true).instruction, 'hold');
  assert.equal(chooseSelfieInstruction(now(-1.2), eye, null, undefined, true, null, height, true).instruction, 'chin-down');
  assert.equal(chooseSelfieInstruction(now(1.6), eye, null, undefined, true, null, height, true).instruction, 'chin-up');
  assert.equal(chooseSelfieInstruction(now(-0.7), eye, null, undefined, true, null, height, true).instruction, 'hold', '0.45 넘게 벗어나야 말한다');
  assert.equal(chooseSelfieInstruction(now(-0.7), eye, 'chin-down', undefined, true, null, height, true).instruction, 'chin-down', '말하던 것은 0.25 안으로 들어와야 거둔다');
  assert.equal(chooseSelfieInstruction(now(-1.2), eye, null, undefined, false, null, height, true).instruction, 'hold', '그만 말하기로 했으면 안 한다');
  assert.ok(selfieScore(now(-1.2), eye, undefined, true, null, height, true) < selfieScore(now(0.2), eye, undefined, true, null, height, true));
});

test('내 높이에 맞췄어도 얼굴의 위아래 각도가 기준 셀카와 크게 다르면 턱으로 맞추게 한다', () => {
  // 내 얼굴 맞춤은 비율로 한 것이라, 맞춤이 틀리면 각도가 기준 셀카와 다른 채로 OK가 뜰 수 있다. 사진에서 바로 잰 각도로 한 번 더 본다.
  const eye = spot('eye', { pitch: [10, 15, 20] }), height = [13, 17, 21] as [number, number, number];
  const now = (pitch: number, look = 0.2) => readSelfie(selfie({ lift: 17, look, pitch }), SCALE)!;
  const say = (pitch: number, look = 0.2, saying: Parameters<typeof chooseSelfieInstruction>[2] = null) => chooseSelfieInstruction(now(pitch, look), eye, saying, undefined, true, null, height, true).instruction;
  assert.equal(say(15), 'hold');
  assert.equal(say(4), 'hold', '범위에서 7도 안쪽이면 두고');
  assert.equal(say(2), 'chin-down', '카메라가 얼굴을 기준보다 아래에서 보면 턱을 당기게 한다. 폰을 더 올리라고는 하지 않는다');
  assert.equal(say(28), 'chin-up');
  assert.equal(say(5, 0.2, 'chin-down'), 'chin-down', '말하던 것은 4도 안으로 들어와야 거둔다');
  assert.equal(say(7, 0.2, 'chin-down'), 'hold');
  // 턱을 당기면 세로 인상도 커진다. 세로 인상이 이미 범위 위에 있으면 더 당기라고 하지 않는다(둘이 반대로 말하면 끝이 안 난다).
  assert.equal(say(2, 0.9), 'hold');
  assert.equal(say(28, -0.5), 'hold');
  assert.equal(say(2, 1.4), 'chin-up', '세로 인상이 말할 만큼 벗어났으면 그쪽을 따른다');
  // 점수도 같은 것을 본다: 말이 나오는 각도는 95 아래, 말이 안 나오면 95 이상.
  const score = (pitch: number, look = 0.2) => selfieScore(now(pitch, look), eye, undefined, true, null, height, true);
  assert.ok(score(2) < SCORE_OK && score(28) < SCORE_OK);
  assert.ok(score(4) >= SCORE_OK && score(2, 0.9) >= SCORE_OK);
  assert.ok(score(15) > score(8), '기준 셀카의 가운데 각도에 가까울수록 높다');
  // 각도를 못 잰 장면(0)과 각도 범위가 없는 자리는 세로 인상만 본다.
  assert.equal(say(0), 'hold');
  assert.equal(chooseSelfieInstruction(now(2), spot('plain'), null, undefined, true, null, height, true).instruction, 'hold');
});

test('자리를 고를 때도 내 높이를 쓴다', () => {
  const set = table(spot('eye', { count: 3 }), spot('high', { kind: 'high', count: 3, faceHeight: [0.3, 0.34, 0.38], look: [0.2, 0.7, 1.2] }));
  const now = readSelfie(selfie({ lift: 19 }), SCALE)!;
  assert.equal(rankSpots(now, set)[0]!.spot.id, 'high');
  assert.equal(rankSpots(now, set, null, { eye: [15, 19, 23] })[0]!.spot.id, 'eye');
  assert.deepEqual(heightOf(set.spots[0]!, { eye: [15, 19, 23] }), [15, 19, 23]);
  assert.deepEqual(heightOf(set.spots[1]!, { eye: [15, 19, 23] }), KIND_LIFT.high);
});

test('지금 표로 다섯 걸음을 밟으면 자리마다 그 종류다운 높이가 나온다', () => {
  assert.ok(SELFIES.look, '표에 세로 인상 눈금이 있다');
  const made = fitProfile(Array.from({ length: 80 }, (_, i) => ({ lift: -20 + i * 0.6, turn: 0, look: 0.035 * (-20 + i * 0.6) })), 1);
  assert.equal(made.fitted, true);
  const heights = personalHeights(SELFIES, made)!;
  for (const item of SELFIES.spots) {
    const usual = KIND_LIFT[item.kind], mine = heights[item.id];
    if (!usual || !item.look) { assert.equal(mine, undefined, item.id); continue; }
    assert.ok(mine && mine[1] >= usual[0] - 4 && mine[1] <= usual[2] + 8, `${item.id} ${mine}`);
    assert.ok(mine[0] < mine[1] && mine[1] < mine[2]);
  }
});

test('알려 주기 문장도 한 줄에 들어가게 짧고, 사진을 안 찍는다는 말을 같이 띄운다', () => {
  for (const phrase of Object.values(SETUP_PHRASES)) {
    assert.ok(phrase.replace(/[ ,]/g, '').length <= 12, phrase);
    assert.ok(!/AI|인공지능/.test(phrase), phrase);
  }
  assert.equal(setupProgressLabel(2, 5), '얼굴 알려 주기 2/5 · 사진은 안 찍어요');
  for (const line of [...Object.values(SETUP_SUMMARIES), selfieProfileNote(null), selfieProfileNote({ fitted: true }), selfieProfileNote({ fitted: false })]) {
    assert.ok(!/AI|인공지능|예쁜|못생|점수/.test(line), line);
  }
  assert.equal(DEFAULT_SETUP_CONFIG.frontMs < 2000, true);
});
