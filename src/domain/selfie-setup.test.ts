import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Observation } from './observation.ts';
import { lookIndex, type LookScale } from './selfie-look.ts';
import {
  chooseSelfieInstruction, createSelfieSession, FRONT_HALF_LONG_SIDE, pitchOf, readSelfie, SCORE_OK, selfieScore, selfieScoreParts,
  type SelfieOutput, type SelfieSpot, type SelfieTable,
} from './selfie.ts';
import {
  createSelfieSetup, DEFAULT_SETUP_CONFIG, emptySide, fitProfile, parseProfile, personalPitch, personalPitches, PROFILE_VERSION, RING_SECTORS, SETUP_WINDOW, setupSummary,
  type SelfieProfile, type SetupOutput, type SetupSample,
} from './selfie-setup.ts';
import { SELFIES } from './selfie-table.ts';
import { SELFIE_PHRASES, SETUP_NOTE, SETUP_PHRASES, SETUP_SUMMARIES, selfieProfileNote, selfieScoreLabel, setupPhrase, setupProgressLabel } from './phrases.ts';

const SCALE: LookScale = { lower: [-0.6, 0.25], jaw: [0.77, 0.1], noseL: [0.36, 0.06], eyeMouth: [0.51, 0.05] };
/** 세로 인상이 look이 되는 네 비율. */
const shapeFor = (look: number) => ({ lower: Math.exp(-0.6 - 0.25 * look), jaw: 0.77 - 0.1 * look, noseL: 0.36 + 0.06 * look, eyeMouth: 0.51 + 0.05 * look, side: 0, wide: 1.25 });

type Hold = { lift?: number; size?: number; x?: number; y?: number; roll?: number; yaw?: number; phoneRoll?: number; look?: number | null; pitch?: number };
/** 앞 카메라에 비친 얼굴. lift는 폰이 눈보다 몇 도 위에 있는지, pitch는 얼굴의 위아래 각도, look은 그때 찍힌 세로 인상(null이면 얼굴 점을 못 읽은 장면). */
function selfie({ lift = 8, size = 0.36, x = 0.62, y = 0.36, roll = 5, yaw = 20, phoneRoll = 0, look = 0, pitch = 10 }: Hold = {}): Observation {
  const eyeBelow = Math.atan((y - size * 0.1 - 0.5) * 2 * FRONT_HALF_LONG_SIDE) * 180 / Math.PI;
  const face: NonNullable<Observation['face']> = { box: { x: x - size / 2, y: y - size / 2, width: size, height: size }, roll, yaw, pitch };
  if (look != null) face.shape = shapeFor(look);
  return { frameAspect: 0.75, person: null, landmarks: {}, rollDegrees: phoneRoll, pitchDownDegrees: eyeBelow - lift, face };
}

/**
 * 한 사람: 카메라가 얼굴을 pitch도 위에서 보면 세로 인상이 base + perPitch × pitch가 된다. 고개를 돌리면 perTurn만큼 더 바뀐다.
 * front는 폰을 편하게 들고 정면을 볼 때의 위아래 각도.
 */
type Person = { base: number; perPitch: number; perTurn?: number; noise?: number; front?: number };
const lookOf = (who: Person, pitch: number, yaw: number, at = 0) =>
  who.base + who.perPitch * pitch + (who.perTurn ?? 0) * Math.abs(yaw) + (who.noise ?? 0) * Math.sin(at * 12.9898);
/** 동그란 창 한가운데에 얼굴을 두고, 고개를 (yaw, pitch)로 둔 장면. */
const seen = (who: Person, pitch: number, yaw = 0, at = 0, over: Hold = {}) =>
  selfie({ x: SETUP_WINDOW.x, y: SETUP_WINDOW.y, roll: 0, yaw, pitch, look: lookOf(who, pitch, yaw, at), ...over });

function spot(id: string, over: Partial<SelfieSpot> = {}): SelfieSpot {
  return { id, kind: 'eye', count: 3, faceHeight: [0.32, 0.36, 0.39], faceX: [0.55, 0.62, 0.68], faceY: [0.31, 0.36, 0.41], roll: [-6, 7, 17], yaw: [-6, 20, 36], lower: null, look: [-0.3, 0.2, 0.7], ...over };
}
const table = (...spots: SelfieSpot[]): SelfieTable => ({ photos: spots.reduce((sum, item) => sum + item.count, 0), faceLight: [0.37, 0.48, 0.65], look: SCALE, spots });

type Move = { pitch?: number; yaw?: number; ms: number; over?: Hold };
const AVERAGE: Person = { base: -0.4, perPitch: 0.06, front: 8 };
const FRONT = AVERAGE.front!;
/** 알려 주기를 차례대로 밟는다. 자세마다 ms 동안 100ms 간격으로 보여 준다. pitch를 안 적으면 정면 각도다. */
function walk(setup: ReturnType<typeof createSelfieSetup>, who: Person, moves: Move[], fromMs = 0): { out: SetupOutput; at: number } {
  let out!: SetupOutput, at = fromMs;
  for (const move of moves) for (let t = 0; t < move.ms; t += 100, at += 100) out = setup.update(seen(who, move.pitch ?? who.front ?? FRONT, move.yaw ?? 0, at, move.over), at);
  return { out, at };
}
/** 고개로 원을 한 바퀴 그린다: 오른쪽에서 시작해 위, 왼쪽, 아래로. 턱을 들면 위아래 각도가 작아진다. */
function circle(who: Person, seconds = 6, turn = 18, nod = 13): Move[] {
  const steps = seconds * 10, front = who.front ?? FRONT;
  return Array.from({ length: steps + 3 }, (_, index) => {
    const angle = index / steps * 2 * Math.PI;
    return { yaw: turn * Math.cos(angle), pitch: front - nod * Math.sin(angle), ms: 100 };
  });
}
const CENTER: Move = { ms: 1000 };
function profileOf(who: Person): SelfieProfile {
  const { out } = walk(createSelfieSetup(table(spot('a'))), who, [CENTER, ...circle(who)]);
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

test('얼굴을 원 안에 맞추고 고개를 한 바퀴 돌리면 원이 차고 그 사람의 직선을 얻는다', () => {
  const who: Person = { base: -0.4, perPitch: 0.06, perTurn: -0.004, front: 8 };
  const setup = createSelfieSetup(table(spot('a')));
  let step = walk(setup, who, [{ ms: 300 }]);
  assert.deepEqual([step.out.step, step.out.hint], ['center', null]);
  assert.ok(step.out.progress > 0 && step.out.progress < 1);
  assert.equal(setupPhrase(step.out), SETUP_PHRASES.center);
  step = walk(setup, who, [{ ms: 700 }], step.at);
  assert.deepEqual([step.out.step, step.out.progress], ['circle', 0], '1초쯤 그대로 있으면 그때의 고개를 정면으로 삼고 넘어간다');
  assert.equal(setupPhrase(step.out), SETUP_PHRASES.circle);
  assert.equal(step.out.ring.length, RING_SECTORS);

  // 반 바퀴(오른쪽 → 위 → 왼쪽)만 돌면 위쪽 절반만 찬다.
  const turns = circle(who);
  step = walk(setup, who, turns.slice(0, 31), step.at);
  assert.equal(step.out.step, 'circle');
  assert.ok(step.out.progress > 0.4 && step.out.progress < 0.7, String(step.out.progress));
  assert.equal(step.out.ring[3], 1, '위쪽 칸');
  assert.equal(step.out.ring[9], 0, '아래쪽 칸은 아직');
  step = walk(setup, who, turns.slice(31), step.at);
  assert.equal(step.out.step, 'done');
  assert.deepEqual([step.out.progress, step.out.ring.every((fill) => fill === 1)], [1, true]);
  assert.equal(setupPhrase(step.out), SETUP_PHRASES.done);

  const made = step.out.profile!;
  assert.equal(made.fitted, true);
  assert.equal(made.version, PROFILE_VERSION);
  assert.ok(Math.abs(made.perPitch - 0.06) < 0.003 && Math.abs(made.base + 0.4) < 0.03 && Math.abs(made.perTurn + 0.004) < 0.002, JSON.stringify(made));
  assert.ok(made.pitchSpan >= 24 && made.turnSpan >= 15 && made.samples >= 60);
  // 끝난 뒤에는 더 모으지 않는다.
  assert.equal(setup.update(seen(who, 30), step.at + 100).profile, made);
  setup.reset();
  assert.equal(setup.update(seen(who, 8), 0).step, 'center');
});

test('고개가 향한 쪽의 눈금이 찬다: 코가 화면 오른쪽이면 오른쪽, 턱을 들면 위', () => {
  const start = () => { const setup = createSelfieSetup(table(spot('a'))); return { setup, at: walk(setup, AVERAGE, [CENTER]).at }; };
  const fills = (move: Move) => { const { setup, at } = start(); return walk(setup, AVERAGE, [move], at).out.ring; };
  // 0번 칸이 화면 오른쪽이고 시계 반대 방향으로 센다.
  const right = fills({ yaw: 18, ms: 600 });
  assert.equal(right[0], 1);
  assert.ok(right[1]! > 0.4 && right[1]! < 1 && right[11] === right[1], '양옆 칸은 절반 빠르기로 찬다');
  assert.deepEqual(right.slice(2, 11), Array.from({ length: 9 }, () => 0));
  assert.equal(fills({ pitch: FRONT - 13, ms: 600 })[3], 1, '턱을 들면(위아래 각도가 작아지면) 위쪽');
  assert.equal(fills({ yaw: -18, ms: 600 })[6], 1, '코가 화면 왼쪽이면 왼쪽');
  assert.equal(fills({ pitch: FRONT + 13, ms: 600 })[9], 1, '턱을 당기면 아래쪽');
  const diagonal = fills({ yaw: 13, pitch: FRONT - 9, ms: 600 });
  assert.ok(diagonal[1] === 1 || diagonal[2] === 1, '좌우와 위아래를 합쳐 선을 넘으면 대각선 칸이 찬다');

  // 원을 그리지 않고 위, 아래, 왼쪽, 오른쪽으로만 움직여도 다 찬다.
  const { setup, at } = start();
  const cross = walk(setup, AVERAGE, [{ yaw: 18, ms: 900 }, { ms: 300 }, { pitch: FRONT - 13, ms: 900 }, { ms: 300 }, { yaw: -18, ms: 900 }, { ms: 300 }, { pitch: FRONT + 13, ms: 900 }], at);
  assert.equal(cross.out.step, 'done');
  assert.equal(cross.out.profile!.fitted, true);
});

test('조금만 움직이거나 한 장면만 튄 것으로는 차지 않는다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  let step = walk(setup, AVERAGE, [CENTER, { yaw: 9, ms: 1000 }, { pitch: FRONT - 6, ms: 1000 }, { yaw: -8, pitch: FRONT + 5, ms: 1000 }]);
  assert.deepEqual([step.out.step, step.out.progress], ['circle', 0]);
  step = walk(setup, AVERAGE, [{ yaw: 25, ms: 100 }, { ms: 300 }, { yaw: 25, ms: 100 }, { ms: 300 }], step.at);
  assert.equal(step.out.progress, 0, '바로 앞 장면도 선을 넘었어야 채운다');
  // 정면은 처음에 맞춘 고개가 기준이다: 처음부터 고개를 8도 돌리고 있던 사람은 거기서부터 잰다.
  const tilted = createSelfieSetup(table(spot('a')));
  const from = walk(tilted, AVERAGE, [{ yaw: 8, ms: 1000 }]);
  assert.equal(from.out.step, 'circle');
  assert.equal(walk(tilted, AVERAGE, [{ yaw: 18, ms: 600 }], from.at).out.progress, 0, '정면에서 10도만 더 돌린 것');
  assert.equal(walk(tilted, AVERAGE, [{ yaw: 26, ms: 600 }], from.at + 600).out.ring[0], 1);
});

test('얼굴이 원 밖이거나 멀거나 가깝거나 돌아가 있으면 시작하지 않고, 무엇을 할지 말한다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  const at = (over: Hold, yaw = 0) => walk(setup, AVERAGE, [{ yaw, ms: 1500, over }]).out;
  for (const [over, hint, phrase] of [
    [{ x: 0.25 }, 'off-center', SETUP_PHRASES.center], [{ y: 0.7 }, 'off-center', SETUP_PHRASES.center],
    [{ size: 0.15 }, 'far', SETUP_PHRASES.far], [{ size: 0.6 }, 'near', SETUP_PHRASES.near],
  ] as const) {
    const out = at(over);
    assert.deepEqual([out.step, out.progress, out.hint], ['center', 0, hint]);
    assert.equal(setupPhrase(out), phrase);
  }
  const turned = at({}, 25);
  assert.deepEqual([turned.step, turned.hint, setupPhrase(turned)], ['center', 'turned', SETUP_PHRASES.turned]);
  // 얼굴이 안 보이거나 폰을 눕혀 들면 그렇게 알린다. 고개를 돌리는 중에도 같다.
  const none = setup.update({ frameAspect: 0.75, person: null, landmarks: {}, rollDegrees: 0, pitchDownDegrees: 0 }, 9000);
  assert.deepEqual([none.hint, setupPhrase(none)], ['no-face', SELFIE_PHRASES['no-face']]);
  const sideways = setup.update(seen(AVERAGE, 8, 0, 0, { phoneRoll: 80 }), 9100);
  assert.deepEqual([sideways.hint, setupPhrase(sideways)], ['sideways', SELFIE_PHRASES.sideways]);
  // 맞추다가 벗어나면 처음부터 다시 센다.
  const again = createSelfieSetup(table(spot('a')));
  const part = walk(again, AVERAGE, [{ ms: 600 }, { ms: 200, over: { x: 0.2 } }, { ms: 600 }]);
  assert.equal(part.out.step, 'center');
  assert.equal(walk(again, AVERAGE, [{ ms: 400 }], part.at).out.step, 'circle');
});

test('위아래 각도를 못 읽는 폰에서도 막히지 않는다: 좌우로만 돌려도 끝나고, 기준 셀카의 각도로 안내한다', () => {
  // 각도가 딱 0이면 못 잰 것이다. 그런 폰에서 "얼굴이 안 보여요"만 뜨며 첫 걸음에 갇히면 안 된다.
  const setup = createSelfieSetup(table(spot('a')));
  let step = walk(setup, AVERAGE, [{ pitch: 0, ms: 1000 }]);
  assert.deepEqual([step.out.step, step.out.hint], ['circle', null]);
  step = walk(setup, AVERAGE, [{ pitch: 0, yaw: 18, ms: 1500 }], step.at);
  assert.equal(step.out.step, 'circle');
  assert.ok(step.out.progress > 0.4 && step.out.progress < 0.7, String(step.out.progress));
  assert.deepEqual([step.out.ring[3], step.out.ring[9], step.out.ring[6]], [1, 1, 0], '오른쪽으로 돌리면 위아래 칸까지 차고, 왼쪽 칸은 아직이다');
  step = walk(setup, AVERAGE, [{ pitch: 0, ms: 300 }, { pitch: 0, yaw: -18, ms: 1500 }], step.at);
  assert.equal(step.out.step, 'done');
  assert.equal(step.out.profile!.fitted, false);
  assert.equal(step.out.profile!.samples, 0);
  // 정면을 맞추는 동안 한두 장면만 각도를 놓친 것이면 읽힌 장면으로 정면을 삼고 평소대로 한다.
  const mixed = createSelfieSetup(table(spot('a')));
  const from = walk(mixed, AVERAGE, [{ ms: 400 }, { pitch: 0, ms: 200 }, { ms: 400 }]);
  assert.equal(from.out.step, 'circle');
  const up = walk(mixed, AVERAGE, [{ pitch: FRONT - 13, ms: 600 }], from.at).out.ring;
  assert.deepEqual([up[3], up[0]], [1, 0]);
});

test('한동안 안 차면 비어 있는 쪽을 말하고, 오래 걸리면 모은 것만으로 끝낼 수 있다', () => {
  const setup = createSelfieSetup(table(spot('a')));
  let step = walk(setup, AVERAGE, [CENTER, { yaw: 18, ms: 800 }, { ms: 2000 }]);
  assert.deepEqual([step.out.toward, step.out.stuck], [null, false], '3초가 안 됐으면 그냥 기다린다');
  step = walk(setup, AVERAGE, [{ ms: 1200 }], step.at);
  assert.equal(step.out.toward, 'left', '오른쪽만 찼으니 빈 곳의 가운데는 왼쪽이다');
  assert.equal(setupPhrase(step.out), SETUP_PHRASES.left);
  // 그쪽으로 돌려 칸이 차기 시작하면 말을 거둔다.
  step = walk(setup, AVERAGE, [{ yaw: -18, ms: 800 }], step.at);
  assert.equal(step.out.toward, null);
  step = walk(setup, AVERAGE, [{ ms: 3200 }], step.at);
  assert.ok(step.out.toward === 'up' || step.out.toward === 'down', String(step.out.toward));
  assert.equal(step.out.stuck, false);
  step = walk(setup, AVERAGE, [{ ms: 13000 }], step.at);
  assert.equal(step.out.stuck, true, '20초 머물면 "여기까지만"을 보여 준다');
  const ended = setup.finish(step.at);
  assert.equal(ended.step, 'done');
  assert.equal(ended.profile!.fitted, false, '위아래로는 움직이지 않아서 직선을 믿지 않는다');
  assert.equal(personalPitches(table(spot('a', { pitch: [10, 15, 20] })), ended.profile), null);

  assert.equal(emptySide(Array.from({ length: 12 }, () => 1)), null);
  assert.equal(emptySide(Array.from({ length: 12 }, () => 0)), 'up');
  const ring = (open: number[]) => Array.from({ length: 12 }, (_, index) => open.includes(index) ? 0.5 : 1);
  assert.equal(emptySide(ring([2, 3, 4])), 'up');
  assert.equal(emptySide(ring([5, 6, 7])), 'left');
  assert.equal(emptySide(ring([8, 9, 10])), 'down');
  assert.equal(emptySide(ring([11, 0, 1])), 'right', '0번 칸을 걸쳐 이어진 빈 곳');
  assert.equal(emptySide(ring([1, 5, 6, 7, 8])), 'left', '가장 길게 비어 있는 곳을 말한다');
});

test('직선은 값이 조금 흔들려도 맞추고, 거꾸로 나오거나 흩어지거나 비율이 안 따라오면 믿지 않는다', () => {
  const noisy = profileOf({ base: -0.4, perPitch: 0.06, noise: 0.12, front: 8 });
  assert.equal(noisy.fitted, true);
  assert.ok(Math.abs(noisy.perPitch - 0.06) < 0.012, String(noisy.perPitch));
  const line = (per: number, wobble = 0, span = 26): SetupSample[] => Array.from({ length: 80 }, (_, i) => {
    const pitch = -5 + i * span / 80;
    return { pitch, turn: Math.abs(Math.sin(i) * 16), look: per * pitch + wobble * Math.sin(i * 12.9898) };
  });
  assert.equal(fitProfile(line(0.06), 1).fitted, true);
  assert.equal(fitProfile(line(-0.06), 1).fitted, false, '위에서 볼수록 세로 인상이 작아지는 것은 잘못 읽은 것이다');
  assert.equal(fitProfile(line(0.06, 1.5), 1).fitted, false, '너무 흩어져 있다');
  assert.equal(fitProfile(line(0.06, 0, 8), 1).fitted, false, '위아래로 움직인 폭이 좁다');
  assert.equal(fitProfile(line(0.06).slice(0, 12), 1).fitted, false, '장면이 모자라다');
  // 세로 인상에는 위아래 각도 자체가 들어 있어서 얼굴 비율이 안 움직여도 도당 0.02쯤은 나온다. 그것만으로는 믿지 않는다.
  assert.equal(fitProfile(line(0.021), 1).fitted, false);
  assert.equal(fitProfile([], 1).fitted, false);
});

test('내 얼굴에 맞는 각도는 기준 셀카의 각도 범위 안에서 고른다 (보정된 기준 사진을 감안)', () => {
  const eye = spot('eye', { pitch: [10, 15, 20], yaw: [-5, 0, 5] });
  const mine = (base: number, perPitch = 0.06) => personalPitch(profileOf({ base, perPitch, front: 8 }), eye)!;
  // 세로 인상 가운데값 0.2가 되는 각도: (0.2 - base) ÷ 0.06.
  assert.deepEqual(mine(-0.7), [12, 15, 18], '기준 한가운데와 같은 얼굴');
  assert.deepEqual(mine(-0.88), [15, 18, 20], '위에서 봐야 기준처럼 찍히는 얼굴은 더 큰 각도. 범위 끝에서 자른다');
  assert.deepEqual(mine(-0.52), [10, 12, 15], '덜 위에서 봐도 되는 얼굴은 더 작은 각도');
  // 보정된 기준 사진은 턱이 짧고 갸름하게 찍혀 있어서, 실제 얼굴로 그 비율을 따라가려면 범위 밖 각도가 나온다. 그래도 기준 셀카가 찍힌 각도 안에 머문다.
  assert.deepEqual(mine(-2.5), [17, 20, 20]);
  assert.deepEqual(mine(1.5), [10, 10, 13]);
  // 직선을 못 믿거나, 그 자리에 각도나 세로 인상 기준이 없으면 내 각도를 만들지 않는다.
  const made = profileOf(AVERAGE);
  assert.equal(personalPitch({ ...made, fitted: false }, eye), null);
  assert.equal(personalPitch(null, eye), null);
  assert.equal(personalPitch(made, spot('plain')), null);
  assert.equal(personalPitch(made, spot('nolook', { pitch: [10, 15, 20], look: null })), null);
  const set = table(eye, spot('plain'));
  assert.deepEqual(Object.keys(personalPitches(set, made)!), ['eye']);
  assert.deepEqual(pitchOf(eye, personalPitches(set, made)), personalPitch(made, eye));
  assert.deepEqual(pitchOf(eye, null), [10, 15, 20]);
  assert.equal(pitchOf(spot('plain'), personalPitches(set, made)), null);
});

test('끝나면 기준 셀카보다 더 위에서 볼 때 맞는 얼굴인지 한 줄로 말한다', () => {
  const set = table(spot('eye', { count: 19, pitch: [10, 15, 20], yaw: [-5, 0, 5] }), spot('low', { kind: 'low', count: 4, pitch: [-5, 0, 5] }));
  const summary = (base: number) => setupSummary(set, profileOf({ base, perPitch: 0.06, front: 8 }));
  assert.equal(summary(-0.88), 'higher');
  assert.equal(summary(-0.52), 'lower');
  assert.equal(summary(-0.7), 'usual');
  assert.equal(setupSummary(set, { ...profileOf(AVERAGE), fitted: false }), 'unfit');
  assert.equal(setupSummary(set, null), 'unfit');
});

test('저장한 기록은 형식이 맞을 때만 다시 쓴다', () => {
  const made = profileOf(AVERAGE);
  assert.deepEqual(parseProfile(JSON.parse(JSON.stringify(made))), made);
  assert.equal(parseProfile({ ...made, version: 2 }), null, '폰을 위아래로 움직여 만든 옛 기록은 다시 만든다');
  assert.equal(parseProfile({ ...made, version: PROFILE_VERSION + 1 }), null);
  assert.equal(parseProfile({ ...made, perPitch: 'x' }), null);
  assert.equal(parseProfile({ ...made, base: null }), null);
  assert.equal(parseProfile({ version: 2, base: 0, perLift: 0.04, perTurn: 0, fitted: true, samples: 80, liftSpan: 40, turnSpan: 30, spread: 0.1, madeAt: 1 }), null);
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

test('얼굴을 알려 준 사람은 그 얼굴에 맞는 각도로 이끌고, 맞으면 95 이상과 초록불을 준다', () => {
  const set = table(spot('eye', { count: 19, pitch: [10, 15, 20] }));
  const who: Person = { base: -0.88, perPitch: 0.06, front: 8 };
  const pitches = personalPitches(set, profileOf(who))!;
  assert.deepEqual(pitches.eye, [15, 18, 20]);

  // 알려 주기 전에는 기준 셀카의 범위(10~20도)에서 7도 안쪽이면 맞다고 한다.
  const plain = createSelfieSession(set);
  const before = run(plain, { pitch: 6 }, 0, 2500);
  assert.deepEqual([before.instruction, before.ready, before.personal], ['hold', true, false]);
  assert.ok(before.score! >= SCORE_OK);

  const session = createSelfieSession(set, undefined, undefined, pitches);
  const low = run(session, { pitch: 6 }, 0, 2500);
  assert.deepEqual([low.instruction, low.ready, low.personal], ['angle-up', false, true], '폰을 더 올릴 여유가 있으면 폰으로');
  assert.ok(low.score! < SCORE_OK && low.score! >= 85, String(low.score));
  const noRoom = run(session, { pitch: 6, lift: 14 }, 2600, 2500);
  assert.equal(noRoom.instruction, 'chin-down', '폰이 이미 높으면 턱으로');
  const right = run(session, { pitch: 18 }, 5200, 3000);
  assert.deepEqual([right.instruction, right.ready], ['hold', true]);
  assert.equal(right.score, 100, '내 각도의 한가운데');
  assert.equal(selfieScoreLabel(right.score!), `OK ${right.score}%`);
  assert.equal(selfieScoreLabel(88), '88%');
  const over = run(session, { pitch: 28 }, 8300, 2500);
  assert.equal(over.instruction, 'angle-down');

  // 내 각도를 빼면 다시 기준 셀카의 범위로 본다.
  session.setPitches(null);
  const back = run(session, { pitch: 6 }, 11000, 2500);
  assert.deepEqual([back.instruction, back.personal], ['hold', false]);
});

test('얼굴형 숫자(세로 인상)가 기준 범위 밖이어도 각도, 크기, 자리가 맞으면 OK다', () => {
  // 기준 셀카에는 얼굴형 보정이 들어간 사진이 많다. 실제 얼굴로 닿지 못하는 턱선 숫자 때문에 OK가 막히면 안 된다(예랑님 2026-12-26).
  const eye = spot('eye', { pitch: [10, 15, 20] }), mine = [15, 18, 20] as [number, number, number];
  const now = (look: number, pitch = 18) => readSelfie(selfie({ lift: 8, roll: 7, look, pitch }), SCALE)!;
  for (const look of [-2.5, -1, 0.2, 2]) {
    assert.equal(chooseSelfieInstruction(now(look), eye, null, undefined, true, null, undefined, mine).instruction, 'hold', String(look));
    assert.equal(selfieScore(now(look), eye, undefined, true, null, undefined, mine), 100);
    assert.equal(chooseSelfieInstruction(now(look, 15), eye).instruction, 'hold');
    assert.equal(selfieScore(now(look, 15), eye), 100);
  }
  // 각도는 그대로 본다: 내 각도에서 벗어나면 말하고, 말하던 것은 더 안쪽으로 들어와야 거둔다.
  const say = (pitch: number, saying: Parameters<typeof chooseSelfieInstruction>[2] = null) => chooseSelfieInstruction(now(0.2, pitch), eye, saying, undefined, true, null, undefined, mine).instruction;
  assert.equal(say(9), 'hold', '범위(15~20)에서 7도 안쪽');
  assert.equal(say(7), 'angle-up');
  assert.equal(say(28), 'angle-down');
  assert.equal(say(10, 'angle-up'), 'angle-up', '말하던 것은 4도 안으로 들어와야 거둔다');
  assert.equal(say(12, 'angle-up'), 'hold');
  const score = (pitch: number) => selfieScore(now(0.2, pitch), eye, undefined, true, null, undefined, mine);
  assert.ok(score(7) < SCORE_OK && score(28) < SCORE_OK && score(9) >= SCORE_OK);
  assert.ok(score(18) > score(13), '내 각도의 가운데에 가까울수록 높다');
  assert.equal(chooseSelfieInstruction(now(0.2, 7), eye, null, undefined, false, null, undefined, mine).instruction, 'hold', '그만 말하기로 했으면 안 한다');
  // 각도를 못 잰 장면(0)이나 각도 기준이 없는 자리에서는 각도를 묻지 않는다.
  assert.equal(say(0), 'hold');
  assert.equal(chooseSelfieInstruction(now(0.2, 2), spot('plain')).instruction, 'hold');
});

test('지금 표로 고개를 한 바퀴 돌리면 자리마다 기준 셀카의 각도 범위 안에서 내 각도가 나온다', () => {
  assert.ok(SELFIES.look, '표에 세로 인상 눈금이 있다');
  for (const base of [-2, -0.9, -0.4, 0.5]) {
    const made = fitProfile(Array.from({ length: 80 }, (_, i) => ({ pitch: -6 + i * 0.4, turn: Math.abs(Math.sin(i) * 16), look: base + 0.07 * (-6 + i * 0.4) })), 1);
    assert.equal(made.fitted, true);
    const pitches = personalPitches(SELFIES, made)!;
    for (const item of SELFIES.spots) {
      const mine = pitches[item.id];
      if (!item.pitch || !item.look) { assert.equal(mine, undefined, item.id); continue; }
      assert.ok(mine && mine[0] >= item.pitch[0] && mine[2] <= item.pitch[2] && mine[0] <= mine[1] && mine[1] <= mine[2], `${item.id} ${mine}`);
      assert.ok(mine[2] - mine[0] >= 2.9, `${item.id} ${mine}`);
    }
  }
});

test('알려 주기 문장은 어느 쪽으로 움직일지 말하고, 사진을 안 찍는다는 말을 같이 띄운다', () => {
  for (const phrase of Object.values(SETUP_PHRASES)) {
    assert.ok(phrase.replace(/[ ,]/g, '').length <= 14, phrase);
    assert.ok(!/AI|인공지능/.test(phrase), phrase);
    assert.ok(!/한쪽|반대쪽/.test(phrase), `어느 쪽인지 모르는 말은 쓰지 않는다(예랑님 2026-12-26): ${phrase}`);
  }
  for (const side of ['up', 'down', 'left', 'right'] as const) {
    assert.equal(setupPhrase({ step: 'circle', hint: null, toward: side }), SETUP_PHRASES[side]);
    assert.match(SETUP_PHRASES[side], /위로|아래로|왼쪽으로|오른쪽으로/);
  }
  assert.equal(setupPhrase({ step: 'circle', hint: null, toward: null }), SETUP_PHRASES.circle);
  assert.equal(setupPhrase({ step: 'circle', hint: 'no-face', toward: 'up' }), SELFIE_PHRASES['no-face']);
  assert.equal(SETUP_NOTE, '사진은 안 찍어요');
  assert.equal(setupProgressLabel(0.42), '얼굴 알려 주기 42%');
  assert.equal(setupProgressLabel(0), '얼굴 알려 주기 0%');
  for (const line of [...Object.values(SETUP_SUMMARIES), selfieProfileNote(null), selfieProfileNote({ fitted: true }), selfieProfileNote({ fitted: false })]) {
    assert.ok(!/AI|인공지능|예쁜|못생|점수/.test(line), line);
  }
  assert.equal(DEFAULT_SETUP_CONFIG.frontMs < 2000, true);
});
