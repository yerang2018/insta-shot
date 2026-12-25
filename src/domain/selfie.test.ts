import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Observation } from './observation.ts';
import {
  chooseSelfieInstruction, createSelfieSession, flipSpot, FRONT_HALF_LONG_SIDE, heldSideways, KIND_LIFT, outside, rankSpots, readSelfie, selfieScoreParts, selfieTarget, spotGap,
  type SelfieOutput, type SelfieReading, type SelfieSpot, type SelfieTable,
} from './selfie.ts';
import { SELFIES } from './selfie-table.ts';
import { SELFIE_PHRASES, SELFIE_STRONG_PHRASES, selfieBasis, selfiePhrase, selfieTableBasis } from './phrases.ts';
import { learnSelfies, learnSpot, measureSelfie, selfiesSource, splitBySize, type SelfiePhoto } from '../../scripts/learn-selfies.ts';

type Hold = { lift?: number; size?: number; x?: number; y?: number; roll?: number; yaw?: number; phoneRoll?: number; light?: number; aspect?: number; lower?: number };

/** 앞 카메라에 비친 얼굴. lift는 폰이 눈보다 몇 도 위에 있는지, size는 얼굴 틀 높이, x·y는 얼굴 틀 가운데. */
function selfie({ lift = 8, size = 0.36, x = 0.62, y = 0.36, roll = 5, yaw = 20, phoneRoll = 0, light, aspect = 0.75, lower }: Hold = {}): Observation {
  const eyeBelow = Math.atan((y - size * 0.1 - 0.5) * 2 * FRONT_HALF_LONG_SIDE) * 180 / Math.PI;
  const face: NonNullable<Observation['face']> = { box: { x: x - size / 2, y: y - size / 2, width: size, height: size }, roll, yaw, pitch: 10 };
  if (light != null) face.light = { face: light, frame: 0.5 };
  if (lower != null) face.shape = { lower, side: 0, wide: 1.25 };
  return { frameAspect: aspect, person: null, landmarks: {}, rollDegrees: phoneRoll, pitchDownDegrees: eyeBelow - lift, face };
}
const reading = (hold: Hold = {}) => readSelfie(selfie(hold))!;

function spot(id: string, over: Partial<SelfieSpot> = {}): SelfieSpot {
  return { id, kind: 'eye', count: 3, faceHeight: [0.32, 0.36, 0.39], faceX: [0.55, 0.62, 0.68], faceY: [0.31, 0.36, 0.41], roll: [-6, 7, 17], yaw: [-6, 24, 36], lower: null, ...over };
}
const table = (...spots: SelfieSpot[]): SelfieTable => ({ photos: spots.reduce((sum, item) => sum + item.count, 0), faceLight: [0.37, 0.48, 0.65], spots });

/** 같은 자세를 ms 동안 100ms마다 보여 주고 마지막 결과를 돌려준다. */
function run(session: ReturnType<typeof createSelfieSession>, hold: Hold | null, fromMs: number, ms: number): SelfieOutput {
  let out!: SelfieOutput;
  for (let t = fromMs; t <= fromMs + ms; t += 100) out = session.update(hold ? selfie(hold) : { frameAspect: 0.75, person: null, landmarks: {} }, t);
  return out;
}

test('얼굴이 없으면 읽지 않고, 있으면 크기와 자리와 폰 높이를 읽는다', () => {
  assert.equal(readSelfie({ frameAspect: 0.75, person: null, landmarks: {} }), null);
  const now = reading({ lift: 12, size: 0.3, x: 0.4, y: 0.45, roll: -9, yaw: 14, light: 0.44 });
  assert.ok(Math.abs(now.lift! - 12) < 1e-9);
  assert.ok(Math.abs(now.faceHeight - 0.3) < 1e-9 && Math.abs(now.faceX - 0.4) < 1e-9 && Math.abs(now.faceY - 0.45) < 1e-9);
  assert.deepEqual([now.roll, now.yaw, now.light, now.scale, now.lower], [-9, 14, 0.44, 1, null]);
  assert.equal(reading({ lower: 0.61 }).lower, 0.61);
});

test('폰을 크게 기울였거나 눕혀 들면 폰 높이는 모른다고 한다', () => {
  assert.equal(reading({ phoneRoll: 45 }).lift, null);
  assert.equal(readSelfie({ ...selfie(), pitchDownDegrees: 75 })!.lift, null);
  assert.equal(readSelfie({ ...selfie(), pitchDownDegrees: undefined })!.lift, null);
  assert.equal(heldSideways(selfie({ phoneRoll: 80 })), true);
  assert.equal(heldSideways(selfie({ phoneRoll: 50 })), false);
});

test('4:5 화면의 얼굴은 3:4 기준으로 옮겨 읽고, 목표 틀은 다시 화면 기준으로 돌려준다', () => {
  const now = reading({ aspect: 0.8, size: 0.32, y: 0.4 });
  assert.ok(Math.abs(now.faceHeight - 0.3) < 1e-9, '4:5의 0.32는 3:4의 0.30');
  assert.ok(Math.abs(now.faceY - (0.5 - 0.1 * 0.9375)) < 1e-9);
  const box = selfieTarget(now, spot('a', { faceHeight: [0.28, 0.3, 0.32], faceY: [0.3, 0.4, 0.5] }));
  assert.ok(Math.abs(box.height - 0.32) < 1e-9 && Math.abs(box.y + box.height / 2 - 0.4) < 1e-9, '이미 맞는 얼굴이면 목표 틀이 지금 얼굴과 같다');
});

test('범위 밖으로 나간 만큼만 센다', () => {
  assert.equal(outside(5, [0, 4, 10]), 0);
  assert.equal(outside(-3, [0, 4, 10]), -3);
  assert.equal(outside(12, [0, 4, 10]), 2);
});

test('좌우로 뒤집은 자리는 가로 자리와 기울기, 돌린 방향만 반대다', () => {
  const flipped = flipSpot(spot('a'));
  assert.deepEqual(flipped.faceX.map((value) => Math.round(value * 100) / 100), [0.32, 0.38, 0.45]);
  assert.deepEqual([flipped.roll, flipped.yaw], [[-17, -7, 6], [-36, -24, 6]]);
  assert.deepEqual([flipped.faceHeight, flipped.faceY, flipped.count], [spot('a').faceHeight, spot('a').faceY, 3]);
});

test('지금 자세에서 덜 움직여도 되는 자리가 가깝다', () => {
  const near = spot('near'), high = spot('high', { kind: 'high', faceHeight: [0.16, 0.18, 0.2] });
  assert.equal(spotGap(reading(), near), 0);
  assert.ok(spotGap(reading(), high) > 2, '폰을 20도 가까이 더 올리고 멀리 떨어져야 한다');
  assert.equal(rankSpots(reading(), table(high, near))[0]!.spot.id, 'near');
  assert.equal(rankSpots(reading({ lift: 30, size: 0.18 }), table(high, near))[0]!.spot.id, 'high');
});

test('얼굴을 반대쪽으로 돌려도 같은 자리로 본다', () => {
  const [choice] = rankSpots(reading({ x: 0.38, roll: -5, yaw: -20 }), table(spot('a')));
  assert.equal(choice!.flipped, true);
  assert.equal(Math.min(...choice!.gaps), 0);
  assert.ok(choice!.gaps[0] > choice!.gaps[1]);
});

test('사진이 많이 몰린 자리는 더 멀어도 고르고, 아주 멀면 가까운 자리를 고른다', () => {
  const many = spot('many', { count: 13 }), few = spot('few', { count: 3, kind: 'low' });
  // 폰이 눈보다 12도 아래: 아래에서 찍는 자리까지 6도, 눈높이 살짝 위 자리까지 16도.
  const mild = reading({ lift: -12 });
  assert.ok(spotGap(mild, few) < spotGap(mild, many));
  assert.equal(rankSpots(mild, table(few, many))[0]!.spot.id, 'many', '조금 낮게 든 정도면 사진이 많은 눈높이 살짝 위로 이끈다');
  assert.equal(rankSpots(reading({ lift: -25 }), table(few, many))[0]!.spot.id, 'few', '훨씬 낮게 들었으면 아래에서 찍는 셀카로 본다');
});

test('이미 어떤 자리의 사진들처럼 들고 있으면 사진이 더 많은 자리로 끌고 가지 않는다', () => {
  const many = spot('many', { count: 19 }), high = spot('high', { count: 2, kind: 'high' });
  const [first, second] = rankSpots(reading({ lift: 22 }), table(many, high));
  assert.deepEqual([first!.spot.id, first!.inside, second!.inside], ['high', true, false]);
  assert.ok(second!.score < first!.score, '점수만 보면 사진이 많은 쪽이 앞선다');
  assert.equal(rankSpots(reading({ lift: 17 }), table(many, high))[0]!.spot.id, 'many', '두 자리 사이에 있으면 사진이 많은 쪽으로');
  assert.equal(rankSpots(reading({ lift: 17 }), table(many, high), 'high')[0]!.spot.id, 'high', '이끌던 자리는 조금 벗어나도 그대로 둔다');
  assert.equal(rankSpots(reading({ lift: 17 }), table(many, high), 'many')[0]!.spot.id, 'many');
  // 폰을 눕히듯 기울여 든 사람은 기울여 찍은 사진의 자리로 본다(사진이 훨씬 많은 눈높이 자리로 끌고 가지 않는다).
  const tilted = spot('tilted', { count: 7, kind: 'tilted', roll: [28, 38, 56] });
  assert.equal(rankSpots(reading({ roll: 34 }), table(spot('many', { count: 23 }), tilted))[0]!.spot.id, 'tilted');
  assert.equal(rankSpots(reading({ roll: 12 }), table(spot('many', { count: 23 }), tilted))[0]!.spot.id, 'many');
});

test('폰 높이부터, 그다음 거리, 얼굴 자리, 기울기, 돌리기, 밝기 순으로 하나만 말한다', () => {
  const eye = spot('a');
  assert.deepEqual(chooseSelfieInstruction(reading({ lift: -10, size: 0.2, x: 0.3 }), eye), { instruction: 'raise-phone', strength: 'small' });
  assert.deepEqual(chooseSelfieInstruction(reading({ lift: -20 }), eye), { instruction: 'raise-phone', strength: 'large' });
  assert.equal(chooseSelfieInstruction(reading({ lift: 25 }), eye).instruction, 'lower-phone');
  assert.deepEqual(chooseSelfieInstruction(reading({ size: 0.2, x: 0.3 }), eye), { instruction: 'phone-closer', strength: 'large' });
  assert.deepEqual(chooseSelfieInstruction(reading({ size: 0.48 }), eye), { instruction: 'phone-farther', strength: 'small' });
  assert.equal(chooseSelfieInstruction(reading({ x: 0.8, roll: 60, phoneRoll: 28 }), eye).instruction, 'face-left');
  assert.equal(chooseSelfieInstruction(reading({ x: 0.45 }), eye).instruction, 'face-right');
  assert.equal(chooseSelfieInstruction(reading({ y: 0.5 }), eye).instruction, 'face-up');
  assert.equal(chooseSelfieInstruction(reading({ y: 0.2 }), eye).instruction, 'face-down');
  assert.equal(chooseSelfieInstruction(reading({ roll: 40, yaw: 70, phoneRoll: 28 }), eye).instruction, 'tilt-phone-less');
  assert.equal(chooseSelfieInstruction(reading({ roll: 40, yaw: 70 }), eye).instruction, 'tilt-head-less', '폰이 똑바로면 고개를 세우라고 한다');
  assert.equal(chooseSelfieInstruction(reading({ yaw: 65 }), eye).instruction, 'turn-less');
  assert.equal(chooseSelfieInstruction(reading({ yaw: 65 }), eye, null, undefined, false).instruction, 'hold', '각도를 안 보기로 하면 넘어간다');
  assert.equal(chooseSelfieInstruction(reading({ light: 0.2 }), eye, null, undefined, true, [0.37, 0.48, 0.65]).instruction, 'face-dark');
  assert.equal(chooseSelfieInstruction(reading({ light: 0.8 }), eye, null, undefined, true, [0.37, 0.48, 0.65]).instruction, 'face-bright');
  assert.equal(chooseSelfieInstruction(reading({ light: 0.32 }), eye, null, undefined, true, [0.37, 0.48, 0.65]).instruction, 'hold', '사진들보다 조금 어두운 정도는 말하지 않는다');
  assert.equal(chooseSelfieInstruction(reading(), eye).instruction, 'hold');
});

test('고개를 기울여 찍은 자리는 고개로, 폰을 기울여 찍은 자리는 폰으로 말한다', () => {
  const head = spot('head', { roll: [20, 24, 28] }), phone = spot('phone', { kind: 'tilted', roll: [42, 60, 78] });
  assert.equal(chooseSelfieInstruction(reading({ roll: 0 }), head).instruction, 'tilt-head-more');
  assert.equal(chooseSelfieInstruction(reading({ roll: 0 }), phone).instruction, 'tilt-phone-more');
  assert.equal(chooseSelfieInstruction(reading({ roll: 20, yaw: 20 }), spot('up', { roll: [-10, 0, 0] })).instruction, 'tilt-head-less');
  assert.equal(chooseSelfieInstruction(reading({ yaw: 0 }), spot('turn', { kind: 'turn', yaw: [28, 49, 70] })).instruction, 'turn-more');
});

test('턱이 사진들보다 길어 보이면 폰만 더 올리게 하고, 더 올릴 데가 없으면 턱을 당기게 한다', () => {
  const eye = spot('a', { lower: [0.44, 0.54, 0.65] });
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8 }), eye).instruction, 'angle-up');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8, lift: 14 }), eye).instruction, 'chin-down', '눈높이 살짝 위 범위(15도)의 끝이면 폰 대신 턱');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.3 }), eye).instruction, 'angle-down');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.3, lift: 5 }), eye).instruction, 'chin-up');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8, phoneRoll: 45 }), eye).instruction, 'chin-down', '폰 높이를 모르면 턱으로 말한다');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.72 }), eye).instruction, 'hold', '0.07까지는 재는 값이 흔들려서 말하지 않는다');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.72 }), eye, 'angle-up').instruction, 'angle-up');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.69 }), eye, 'angle-up').instruction, 'hold');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8, x: 0.3 }), eye).instruction, 'face-right', '얼굴 자리를 먼저 맞춘다');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8 }), spot('none')).instruction, 'hold', '자리에 턱 쪽 값이 없으면 보지 않는다');
  assert.equal(chooseSelfieInstruction(reading({}), eye).instruction, 'hold', '윤곽 점을 못 읽은 장면은 넘어간다');
  assert.equal(chooseSelfieInstruction(reading({ lower: 0.8 }), eye, null, undefined, false).instruction, 'hold');
});

test('폰을 기울여 찍는 자리는 폰 높이를 따지지 않는다', () => {
  assert.equal(KIND_LIFT.tilted, null);
  assert.equal(chooseSelfieInstruction(reading({ lift: -30, roll: 60 }), spot('phone', { kind: 'tilted', roll: [42, 60, 78] })).instruction, 'hold');
});

test('말을 꺼내는 선과 거두는 선이 달라서 경계에서 깜빡이지 않는다', () => {
  const eye = spot('a');
  assert.equal(chooseSelfieInstruction(reading({ size: 0.285 }), eye).instruction, 'hold', '11% 작은 것은 말하지 않는다');
  assert.equal(chooseSelfieInstruction(reading({ size: 0.285 }), eye, 'phone-closer').instruction, 'phone-closer', '이미 말하던 중이면 8% 안으로 올 때까지 말한다');
  assert.equal(chooseSelfieInstruction(reading({ size: 0.3 }), eye, 'phone-closer').instruction, 'hold');
  assert.equal(chooseSelfieInstruction(reading({ lift: 2 }), eye).instruction, 'hold');
  assert.equal(chooseSelfieInstruction(reading({ lift: 2 }), eye, 'raise-phone').instruction, 'raise-phone', '폰 높이는 범위 안으로 거의 들어올 때까지 이끈다');
});

test('딱 눈높이나 그 아래로 들면 살짝 위로 올리게 한다', () => {
  assert.equal(chooseSelfieInstruction(reading({ lift: 0 }), spot('a')).instruction, 'raise-phone');
  assert.equal(chooseSelfieInstruction(reading({ lift: 4 }), spot('a')).instruction, 'hold');
});

test('안내는 처음 0.5초 지켜본 뒤 자리를 고르고, 맞으면 잠시 뒤 초록불을 켠다', () => {
  const session = createSelfieSession(table(spot('a')));
  assert.equal(run(session, {}, 0, 300).instruction, 'picking');
  const picked = run(session, {}, 400, 300);
  assert.deepEqual([picked.instruction, picked.ready, picked.spot?.id], ['hold', false, 'a']);
  assert.ok(picked.target && Math.abs(picked.target.height - 0.36) < 0.01);
  assert.equal(run(session, {}, 800, 800).ready, true);
});

test('턱이 길어 보이면 폰만 올리라고 하고, 비율이 사진들 안으로 들어오면 초록불을 켠다', () => {
  const session = createSelfieSession(table(spot('a', { lower: [0.44, 0.54, 0.65] })));
  assert.equal(run(session, { lower: 0.82 }, 0, 1500).instruction, 'angle-up');
  const done = run(session, { lower: 0.6, lift: 12 }, 1600, 3000);
  assert.deepEqual([done.instruction, done.ready], ['hold', true]);
});

test('조금과 훨씬 사이를 오가도 문장이 깜빡이지 않는다', () => {
  const session = createSelfieSession(table(spot('a')));
  const seen: string[] = [];
  for (let t = 0; t <= 3000; t += 100) {
    const out = session.update(selfie({ size: t % 200 === 0 ? 0.211 : 0.216 }), t);
    if (t > 600 && seen[seen.length - 1] !== out.strength) seen.push(out.strength);
  }
  assert.equal(seen.length, 1);
});

test('폰을 올리라는 말을 따라 하면 말이 걷히고 초록불이 켜진다', () => {
  const session = createSelfieSession(table(spot('a')));
  assert.equal(run(session, { lift: -8 }, 0, 1000).instruction, 'raise-phone');
  assert.equal(run(session, { lift: -8 }, 1100, 300).ready, false);
  const done = run(session, { lift: 8 }, 1500, 2500);
  assert.deepEqual([done.instruction, done.ready], ['hold', true]);
});

test('얼굴이 한가운데 있어도 왼쪽과 오른쪽 안내가 번갈아 뜨지 않는다', () => {
  const session = createSelfieSession(table(spot('a', { faceX: [0.6, 0.65, 0.7] })));
  const seen = new Set<string>();
  for (let t = 0; t <= 5000; t += 100) {
    const out = session.update(selfie({ x: 0.5 + (t % 200 === 0 ? 0.004 : -0.004), roll: 0, yaw: t % 200 === 0 ? 2 : -2 }), t);
    if (t > 600) seen.add(out.instruction);
  }
  assert.equal(seen.size, 1);
  assert.ok(seen.has('face-right') || seen.has('face-left'));
});

test('자세를 크게 바꾸면 조금 뒤 다른 자리로 갈아타고, 잠깐 스친 것으로는 안 바꾼다', () => {
  const near = spot('near'), high = spot('high', { kind: 'high', count: 1, faceHeight: [0.16, 0.18, 0.2] });
  const session = createSelfieSession(table(near, high));
  assert.equal(run(session, {}, 0, 1000).spot?.id, 'near');
  assert.equal(run(session, { lift: 30, size: 0.18 }, 1100, 300).spot?.id, 'near');
  assert.equal(run(session, {}, 1500, 500).spot?.id, 'near');
  assert.equal(run(session, { lift: 30, size: 0.18 }, 2100, 2500).spot?.id, 'high');
  // 어느 자리의 사진과도 다르게 들면(두 자리 사이) 더 오래 지켜본 뒤에 바꾼다.
  const between = createSelfieSession(table(spot('many', { count: 19 }), spot('few', { count: 3, kind: 'low' })));
  assert.equal(run(between, { lift: -25 }, 0, 1000).spot?.id, 'few');
  assert.equal(run(between, { lift: -9 }, 1100, 1200).spot?.id, 'few');
  assert.equal(run(between, { lift: -9 }, 2400, 1500).spot?.id, 'many');
});

test('얼굴 각도 안내는 맞을 때까지 말하고, 밝기 안내만 8초 뒤에 그만한다', () => {
  const session = createSelfieSession(table(spot('turn', { kind: 'turn', yaw: [28, 49, 70] })));
  assert.equal(run(session, { yaw: 0 }, 0, 3000).instruction, 'turn-more');
  const later = run(session, { yaw: 0 }, 3100, 17000);
  assert.deepEqual([later.instruction, later.ready], ['turn-more', false], '기준 셀카와 각도가 다르면 20초가 지나도 초록불을 주지 않는다');
  assert.ok(later.score! < 95);
  // 각도를 하나 고친 뒤 다른 각도 안내가 나와도 앞의 시간과 합쳐 세지 않는다.
  const fixed = run(session, { yaw: 45 }, 20200, 2500);
  assert.deepEqual([fixed.instruction, fixed.ready], ['hold', true]);
  assert.equal(run(session, { yaw: 45, roll: 40 }, 22800, 3000).instruction, 'tilt-head-less');

  const dark = createSelfieSession({ ...table(spot('a')), faceLight: [0.3, 0.5, 0.7] });
  assert.equal(run(dark, { light: 0.05 }, 0, 3000).instruction, 'face-dark');
  const waived = run(dark, { light: 0.05 }, 3100, 7000);
  assert.deepEqual([waived.instruction, waived.ready], ['hold', true], '빛은 못 바꾸는 곳이 있어 8초 뒤에는 그만 말한다');
  assert.ok(waived.score! >= 95);
  // 폰을 옮기라는 말이 나온 뒤에는 밝기를 다시 본다.
  run(dark, { light: 0.05, lift: -8 }, 10200, 1500);
  assert.equal(run(dark, { light: 0.05 }, 11800, 2500).instruction, 'face-dark');
});

test('얼굴을 잠깐 놓치면 직전 안내를 두고, 계속 안 보이면 얼굴을 넣으라고 한다', () => {
  const session = createSelfieSession(table(spot('a')));
  run(session, { lift: -8 }, 0, 1000);
  assert.equal(run(session, null, 1100, 300).instruction, 'raise-phone');
  const lost = run(session, null, 1500, 1000);
  assert.deepEqual([lost.instruction, lost.ready, lost.target], ['no-face', false, null]);
});

test('폰을 가로로 눕혀 들면 안내가 없다고 알린다', () => {
  const session = createSelfieSession(table(spot('a')));
  assert.equal(run(session, { phoneRoll: 85 }, 0, 1000).instruction, 'sideways');
});

test('읽은 값은 3:4 기준으로 옮기고, 돌리거나 기울인 쪽이 +가 되게 좌우를 맞춘다', () => {
  const photo: SelfiePhoto = { kind: 'eye', a: 0.8, face: [0.2, 0.3, 0.3, 0.32], roll: 4, yaw: -30, light: [0.5, 0.4] };
  const measured = measureSelfie(photo)!;
  assert.ok(Math.abs(measured.faceHeight - 0.3) < 1e-9);
  assert.ok(Math.abs(measured.faceX - 0.65) < 1e-9, '코가 왼쪽을 보는 사진이라 좌우를 뒤집는다');
  assert.deepEqual([measured.roll, measured.yaw, measured.light], [-4, 30, 0.5]);
  assert.equal(measureSelfie({ ...photo, skip: 'mirror' }), null);
  assert.equal(measureSelfie({ ...photo, a: 1.33 }), null, '가로 사진은 쓰지 않는다');
});

test('같은 방법으로 찍었어도 가까이 찍은 사진과 멀리 찍은 사진은 두 자리로 나눈다', () => {
  const photo = (height: number): SelfiePhoto => ({ kind: 'eye', a: 0.75, face: [0.4, 0.2, height, height], roll: 5, yaw: 10 });
  const measured = [0.2, 0.21, 0.3, 0.33, 0.36].map((height) => measureSelfie(photo(height))!);
  assert.deepEqual(splitBySize(measured).map((group) => group.length), [2, 3]);
  assert.deepEqual(splitBySize(measured.slice(2)).map((group) => group.length), [3], '멀리 찍은 사진이 없으면 한 자리');
  const learned = learnSelfies([0.2, 0.21, 0.3, 0.33, 0.36].map(photo));
  assert.deepEqual(learned.spots.map((item) => [item.id, item.count]), [['eye-1', 3], ['eye-2', 2]]);
  assert.equal(learned.photos, 5);
});

test('사진이 적은 자리는 얼굴 각도 범위를 넓게 둔다', () => {
  const one = measureSelfie({ kind: 'high', a: 0.75, face: [0.4, 0.2, 0.2, 0.2], roll: 40, yaw: 6 })!;
  const single = learnSpot('high-1', 'high', [one]), triple = learnSpot('high-1', 'high', [one, one, one]);
  assert.deepEqual([single.roll, single.yaw], [[15, 40, 65], [-24, 6, 36]]);
  assert.deepEqual([triple.roll, triple.yaw], [[30, 40, 50], [-6, 6, 18]]);
  assert.deepEqual(single.faceHeight, [0.182, 0.2, 0.22]);
  assert.equal(single.lower, null, '윤곽 점을 못 잰 자리는 턱 쪽 비율을 비워 둔다');
  const shaped = learnSpot('eye-1', 'eye', [0.44, 0.5, 0.52, 0.7].map((lower) => ({ ...one, kind: 'eye' as const, lower })));
  assert.deepEqual(shaped.lower, [0.43, 0.51, 0.7], '기준 셀카가 없는 자리의 각도와 비율은 그 자리 사진 전부를 덮는다');
  // 얼굴 각도는 맞을 때까지 말하므로, 다른 셀카 몇 장이 근거인 자리에서는 가장 작은 값부터 가장 큰 값까지를 범위로 둔다. 크기와 자리는 가운데 절반 그대로다.
  const loose = learnSpot('eye-2', 'eye', [-30, 0, 5, 10, 48].map((yaw, index) => ({ ...one, kind: 'eye' as const, yaw, faceHeight: 0.16 + index * 0.02 })));
  assert.deepEqual(loose.yaw, [-30, 5, 48]);
  assert.deepEqual([loose.faceHeight[0], loose.faceHeight[2]], [0.18, 0.22]);
});

test('셀카 표는 숫자만 담고, 자리마다 가운데 자세로 들면 바로 맞는다', () => {
  assert.ok(SELFIES.spots.length >= 3);
  assert.equal(SELFIES.spots.reduce((sum, item) => sum + item.count, 0), SELFIES.photos);
  assert.equal(new Set(SELFIES.spots.map((item) => item.id)).size, SELFIES.spots.length);
  assert.ok(!/instagram|@|https?:/i.test(selfiesSource(SELFIES)), '계정 이름이나 주소가 없다');
  for (const item of SELFIES.spots) {
    for (const range of [item.faceHeight, item.faceX, item.faceY, item.roll, item.yaw, ...(item.lower ? [item.lower] : [])]) assert.ok(range[0] <= range[1] && range[1] <= range[2], item.id);
    const lift = KIND_LIFT[item.kind];
    const now: SelfieReading = { faceHeight: item.faceHeight[1], faceWidth: item.faceHeight[1], faceX: item.faceX[1], faceY: item.faceY[1], roll: item.roll[1], yaw: item.yaw[1], scale: 1, light: null, lower: item.lower ? item.lower[1] : null, look: item.look ? item.look[1] : null, lift: lift ? lift[1] : null, phoneRoll: 0 };
    assert.equal(chooseSelfieInstruction(now, item).instruction, 'hold', item.id);
    assert.equal(rankSpots(now, SELFIES)[0]!.spot.id, item.id, `${item.id}의 가운데 자세는 그 자리로 고른다`);
  }
});

test('셀카 문장은 한 줄에 들어가게 짧고, 차이가 크면 센 문장을 쓴다', () => {
  for (const phrase of [...Object.values(SELFIE_PHRASES), ...Object.values(SELFIE_STRONG_PHRASES)]) {
    assert.ok(phrase.replace(/[ ,]/g, '').length <= 12, phrase);
    assert.ok(!/AI|인공지능/.test(phrase), phrase);
  }
  assert.equal(selfiePhrase('raise-phone'), '폰을 조금 더 올려요');
  assert.equal(selfiePhrase('raise-phone', 'large'), '폰을 훨씬 높이 들어요');
  assert.equal(selfiePhrase('face-left', 'large'), SELFIE_PHRASES['face-left']);
  assert.equal(selfieBasis({ kind: 'eye', count: 19 }), '눈높이보다 살짝 위 · 셀카 19장 기준');
  assert.equal(selfieBasis({ kind: 'eye', count: 39, standard: 23 }), '눈높이보다 살짝 위 · 기준 셀카 23장', '기준 셀카만으로 낸 자리는 그 수를 적는다');
  assert.equal(selfieBasis({ kind: 'turn', count: 2, standard: 1 }), '고개 돌린 옆얼굴 · 셀카 2장 기준');
  assert.equal(selfieTableBasis(76, 41), '기준 셀카 41장을 포함해 잘 찍은 셀카 76장을 재서 만든 기준이에요');
  assert.equal(selfieTableBasis(43), '잘 찍은 셀카 43장을 재서 만든 기준이에요');
});

test('얼굴을 위아래로 옮기는 문장은 자리가 아니라 폰으로 할 동작을 말한다', () => {
  // 예랑님(2026-12-26): "얼굴을 화면 위쪽으로 조금"이 무슨 말인지 모르겠다. 무엇을 하라는 말이 있어야 한다.
  for (const instruction of ['face-up', 'face-down'] as const) {
    assert.ok(selfiePhrase(instruction).startsWith('폰 윗부분을'), selfiePhrase(instruction));
    assert.ok(!selfiePhrase(instruction).includes('화면'), selfiePhrase(instruction));
  }
  assert.notEqual(selfiePhrase('face-up'), selfiePhrase('face-down'));
});

test('자리의 기준은 예랑님이 기준으로 고른 사진에서 낸다. 한 자리에 3장이 안 되면 그 자리의 사진 전부에서 낸다', () => {
  // 예랑님(2026-12-26): "기준 셀카들의 비율, 각도를 최대한 정확하게 학습해서 그 사진들과 최대한 비슷하게 나오게 하는 게 최우선".
  const photo = (lower: number, standard: boolean, over: Partial<SelfiePhoto> = {}): SelfiePhoto =>
    ({ kind: 'eye', a: 0.75, face: standard ? [0.4, 0.2, 0.45, 0.34] : [0.3, 0.3, 0.6, 0.45], roll: standard ? 3 : 15, yaw: standard ? 10 : 30, pitch: standard ? 14 : 2, lower, jaw: 0.7, noseL: 0.38, eyeMouth: 0.53, quality: 0.6, standard, ...over });
  const others = [photo(0.7, false), photo(0.72, false), photo(0.74, false)];
  const chosen = learnSelfies([...others, photo(0.44, true), photo(0.45, true), photo(0.46, true)]);
  assert.deepEqual([chosen.photos, chosen.standard, chosen.spots[0]!.count, chosen.spots[0]!.standard], [6, 3, 6, 3]);
  assert.equal(chosen.spots[0]!.lower![1], 0.45);
  assert.deepEqual([chosen.spots[0]!.faceHeight[1], chosen.spots[0]!.roll[1], chosen.spots[0]!.yaw[1], chosen.spots[0]!.pitch![1]], [0.34, 3, 10, 14], '크기, 기울기, 돌림, 위아래 각도도 기준 사진에서만 낸다');
  assert.ok(chosen.look!.pitch![1] > 0, '세로 인상의 눈금에 얼굴 각도가 들어간다');
  const mixed = learnSelfies([...others, photo(0.44, true), photo(0.46, true)]);
  assert.equal(mixed.spots[0]!.lower![1], 0.7, '기준 사진이 2장뿐이면 다섯 장의 가운데');
  assert.ok(chosen.spots[0]!.look![1] > mixed.spots[0]!.look![1], '턱이 짧게 찍힌 기준 사진 쪽이 더 위에서 찍힌 모습');
  assert.ok(SELFIES.standard! >= 20 && SELFIES.standard! < SELFIES.photos);
  assert.match(selfiesSource(SELFIES), /standard: \d+/);

  // 기준 사진만으로 낸 범위는 그 사진들의 가운데 80%를 덮는다(그 사진처럼 들었는데 아니라고 하면 안 된다). 섞인 범위는 가운데 절반.
  const sizes = [0.30, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.40, 0.44, 0.48, 0.52];
  const wide = learnSelfies(sizes.map((size) => photo(0.45, true, { face: [0.3, 0.2, size * 0.9, size] })));
  const narrow = learnSelfies(sizes.map((size) => photo(0.45, false, { face: [0.3, 0.2, size * 0.9, size] })));
  assert.deepEqual([wide.spots[0]!.faceHeight[0], wide.spots[0]!.faceHeight[2]], [0.31, 0.48]);
  assert.ok(narrow.spots[0]!.faceHeight[2] < 0.48 && narrow.spots[0]!.faceHeight[0] > 0.31);

  // 같은 종류에 기준 사진으로 선 자리가 있으면 기준 사진이 한 장도 없는 자리는 뺀다(그렇게 든 사람도 기준 사진의 자리로 이끈다). 뺀 사진은 사진 수에 세지 않는다.
  const far = [0.16, 0.18, 0.2].map((size) => photo(0.5, false, { face: [0.4, 0.3, size * 0.9, size] }));
  const near = (count: number) => [0.34, 0.36, 0.38].slice(0, count).map((size) => photo(0.45, true, { face: [0.3, 0.2, size * 0.9, size] }));
  const backed = learnSelfies([...far, ...near(3)]), unbacked = learnSelfies([...far, ...near(2)]);
  assert.deepEqual([backed.spots.map((item) => item.id), backed.photos, backed.standard], [['eye-1'], 3, 3]);
  assert.equal(backed.spots[0]!.faceHeight[1], 0.36);
  assert.equal(unbacked.spots.length, 2, '기준 사진으로 선 자리가 없으면 그대로 둔다');

  // 기준 사진이 한두 장뿐인 자리는 사진 전부에서 내되, 그 기준 사진은 범위 안에 들게 넓힌다: 기준 사진과 똑같이 들었는데 범위 밖이면 안 된다.
  const covered = learnSelfies(sizes.map((size, index) => photo(0.45, index === 0 || index === 10, { face: [0.3, 0.2, size * 0.9, size], roll: index === 10 ? 40 : 15 })));
  assert.deepEqual([covered.spots[0]!.faceHeight[0], covered.spots[0]!.faceHeight[1], covered.spots[0]!.faceHeight[2]], [0.3, narrow.spots[0]!.faceHeight[1], 0.52], '가운데는 그대로 두고 양 끝만 넓힌다');
  assert.equal(covered.spots[0]!.roll[2], 40);
  assert.equal(covered.spots[0]!.standard, 2);
});

test('내 얼굴을 알려 주지 않은 사람은 얼굴의 위아래 각도를 기준 셀카의 각도와 바로 견준다', () => {
  // 기준 셀카는 거의 다 카메라가 얼굴을 10~20도 위에서 본다. 그 각도에서 7도 넘게 벗어나면 말한다.
  const eye = spot('eye', { pitch: [10, 15, 20], lower: [0.4, 0.45, 0.5] });
  const seen = (pitch: number, hold: Hold = {}) => { const scene = selfie(hold); return readSelfie({ ...scene, face: { ...scene.face!, pitch } })!; };
  assert.equal(chooseSelfieInstruction(seen(14), eye).instruction, 'hold');
  assert.equal(chooseSelfieInstruction(seen(5), eye).instruction, 'hold', '범위에서 5도 벗어난 것은 재는 값의 흔들림 안이다');
  assert.equal(chooseSelfieInstruction(seen(1, { lift: 8 }), eye).instruction, 'angle-up', '카메라가 얼굴을 너무 아래에서 보고, 폰을 더 올릴 여유(15도까지)가 있다');
  assert.equal(chooseSelfieInstruction(seen(1, { lift: 14 }), eye).instruction, 'chin-down', '폰을 더 올릴 여유가 없으면 턱을 당기게 한다');
  assert.equal(chooseSelfieInstruction(seen(29, { lift: 12 }), eye).instruction, 'angle-down');
  assert.equal(chooseSelfieInstruction(seen(29, { lift: 5 }), eye).instruction, 'chin-up');
  assert.equal(chooseSelfieInstruction(seen(5, { lift: 14 }), eye, 'chin-down').instruction, 'chin-down', '말하는 중에는 거두는 선(4도)까지 이끈다');
  assert.equal(chooseSelfieInstruction(seen(1), eye, null, undefined, false).instruction, 'hold', '그만 말하기로 했으면 보지 않는다');
  // 각도를 못 잰 장면(0)은 턱 쪽 비율로 본다.
  assert.equal(chooseSelfieInstruction(seen(0, { lower: 0.7, lift: 14 }), eye).instruction, 'chin-down');
  assert.equal(seen(0).pitch, null);
  // 점수에서도 같은 값을 본다: 각도가 한가운데면 깎이지 않고, 말을 꺼내는 선이면 1이다.
  assert.ok(Math.abs(selfieScoreParts(seen(27), eye).chin - 1) < 1e-9 && selfieScoreParts(seen(15), eye).chin === 0);
});

test('얼굴이 화면을 꽉 채우거나 잘린 사진, 가로 사진은 크기와 자리 기준에서만 빼고 각도와 비율 기준에는 넣는다', () => {
  const photo = (over: Partial<SelfiePhoto> = {}): SelfiePhoto =>
    ({ kind: 'eye', a: 0.75, face: [0.4, 0.2, 0.45, 0.34], roll: 2, yaw: 10, pitch: 14, lower: 0.45, jaw: 0.66, noseL: 0.39, eyeMouth: 0.53, quality: 0.6, standard: true, ...over });
  assert.equal(measureSelfie(photo({ a: 1.33 })), null, '가로 사진은 그냥은 쓰지 않는다');
  const loose = measureSelfie(photo({ a: 1.33, noPlace: 'landscape', pitch: 20 }))!;
  assert.deepEqual([loose.place, loose.pitch, loose.shape!.pitch], [false, 20, 20]);
  assert.equal(measureSelfie(photo({ pitch: 0 }))!.pitch, null, '각도 0은 못 잰 것');
  const base = [photo(), photo({ pitch: 13 }), photo({ pitch: 15 })];
  const withLoose = learnSelfies([...base, photo({ face: [0.02, 0.0, 0.9, 0.66], noPlace: 'face fills the frame', pitch: 22, roll: 2 }), photo({ face: [0.02, 0.0, 0.9, 0.66], noPlace: 'face fills the frame', pitch: 24 })]);
  assert.equal(withLoose.spots.length, 1, '크기를 못 믿는 사진은 가까이 찍은 자리에 넣는다');
  const only = withLoose.spots[0]!;
  assert.deepEqual([only.count, only.faceHeight[1], only.faceHeight[2] < 0.4], [5, 0.34, true], '얼굴 크기 범위는 그대로');
  assert.ok(only.pitch![2] >= 22, '위아래 각도 범위에는 들어간다');
  assert.equal(learnSelfies([photo({ noPlace: 'landscape', a: 1.33 })]).spots.length, 0, '크기를 잰 사진이 하나도 없으면 자리가 되지 못한다');
});
