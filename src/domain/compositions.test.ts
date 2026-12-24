import assert from 'node:assert/strict';
import test from 'node:test';
import { learnCompositions } from '../../scripts/learn-compositions.ts';
import { COMPOSITION_TABLE } from './composition-table.ts';
import { COMPOSITION_CONFIG, compositionRecipe, createRecommender, pickComposition, type CompositionPick, type CompositionWish } from './compositions.ts';
import { evaluateOnce } from './guidance.ts';
import { createGuidanceSession } from './guidance-session.ts';
import type { Observation } from './observation.ts';
import { RECOMMEND_PHRASES, reviewTextFor } from './phrases.ts';
import { reviewShot } from './shot-review.ts';

const table = COMPOSITION_TABLE;
const config = COMPOSITION_CONFIG;

/** 표의 평균 몸을 화면에 세운다. 구도 자체에서 만든 장면이라 옮기거나 키워 가며 시험하기 좋다. */
function person({ x = 0.5, noseY = 0.36, torso = 0.19, feet = true, confidence = 0.8 } = {}): Observation {
  const at = (dx: number, dy: number) => ({ x: x + dx * torso / 0.75, y: noseY + dy * torso, confidence });
  const landmarks: Observation['landmarks'] = {};
  const put = (name: string, dx: number, dy: number) => {
    for (const [side, sign] of [['left', 1], ['right', -1]] as const) {
      const point = at(dx * sign, dy);
      if (point.y <= 1) landmarks[`${side}${name}` as 'leftHip'] = point;
    }
  };
  landmarks.nose = at(0, 0);
  put('Shoulder', 0.3, 0.37); put('Hip', 0.17, 1.37);
  if (feet) { put('Knee', 0.15, 2.15); put('Ankle', 0.12, 2.9); }
  const top = Math.max(0, noseY - 0.33 * torso), bottom = Math.min(1, noseY + 3.05 * torso), half = 0.65 * torso / 0.75;
  return { frameAspect: 0.75, person: { x: x - half, y: top, width: half * 2, height: bottom - top }, landmarks };
}
const follow = (observation: Observation) => {
  const pick = pickComposition(observation, table)!;
  return { pick, ...evaluateOnce(compositionRecipe(pick, table)!, observation, config) };
};

test('표에는 여러 장을 합친 구도만 있고, 숫자가 사진 안에 있다', () => {
  assert.ok(table.photos >= 20);
  for (const framing of Object.values(table.framings)) {
    assert.ok(framing!.count >= 4);
    assert.ok(framing!.torso[0] <= framing!.torso[1] && framing!.torso[1] <= framing!.torso[2]);
    assert.ok(framing!.noseY[0] > 0.2 && framing!.noseY[0] <= framing!.noseY[1] && framing!.noseY[1] <= framing!.noseY[2] && framing!.noseY[2] < 0.6);
  }
});

test('추천 구도대로 선 사람은 바로 초록불이다', () => {
  for (const framing of ['full', 'cut'] as const) for (const side of ['left', 'center', 'right'] as const) {
    const recipe = compositionRecipe({
      framing, side, torso: table.framings[framing]!.torso[framing === 'full' ? 0 : 1], noseY: table.framings[framing]!.noseY[1],
      centerX: side === 'center' ? table.centerX : 0.5 + (side === 'left' ? -1 : 1) * table.sideShift![1],
    }, table)!;
    const now: Observation = { frameAspect: 0.75, person: recipe.subject, landmarks: recipe.landmarks };
    const result = follow(now);
    assert.deepEqual([result.pick.framing, result.pick.side, result.instruction], [framing, side, 'hold']);
  }
});

test('흔한 실수를 고쳐 준다: 머리 위가 좁으면 카메라를 위로, 너무 작으면 앞으로, 너무 크면 뒤로', () => {
  assert.equal(follow(person({ noseY: 0.22 })).instruction, 'tilt-camera-up');
  assert.equal(follow(person({ torso: 0.1 })).instruction, 'move-closer');
  assert.equal(follow(person({ torso: 0.42, feet: false })).instruction, 'move-back');
});

test('사진들이 쓴 범위 안이면 크기와 높이를 더 움직이게 하지 않는다', () => {
  const full = table.framings.full!;
  for (const noseY of [full.noseY[0], full.noseY[2]]) {
    const pick = pickComposition(person({ noseY, torso: full.torso[0] }), table)!;
    assert.ok(Math.abs(pick.noseY - noseY) < 1e-9);
    assert.equal(follow(person({ noseY, torso: full.torso[0] })).instruction, 'hold');
  }
  // 범위 밖이면 가장 가까운 끝까지만 권한다.
  assert.equal(pickComposition(person({ noseY: 0.2, torso: full.torso[0] }), table)!.noseY, full.noseY[0]);
});

test('지금 화면에서 가까운 구도를 고른다', () => {
  assert.equal(pickComposition(person({ torso: 0.15 }), table)!.framing, 'full');
  assert.equal(pickComposition(person({ torso: 0.3, feet: false }), table)!.framing, 'cut');
  assert.equal(pickComposition(person({ x: 0.36 }), table)!.side, 'left');
  assert.equal(pickComposition(person({ x: 0.64 }), table)!.side, 'right');
  assert.equal(pickComposition({ frameAspect: 0.75, person: null, landmarks: {} }, table), null);
});

test('전신 구도는 발이 들어가는 크기까지만 권한다', () => {
  const recipe = compositionRecipe(pickComposition(person({ torso: 0.22 }), table)!, table)!;
  if (recipe.crop === 'full-body') assert.ok(recipe.subject.y + recipe.subject.height <= 0.98);
});

test('앉은 사람에게 일어서라고 하지 않는다', () => {
  const seated = person({ torso: 0.2, noseY: 0.42, feet: false });
  for (const side of ['left', 'right'] as const) {
    const hip = seated.landmarks[`${side}Hip`]!;
    seated.landmarks[`${side}Knee`] = { x: hip.x + 0.1, y: hip.y - 0.02, confidence: 0.8 };
  }
  const result = follow(seated);
  assert.equal(result.pick.framing, 'sitting');
  assert.notEqual(result.instruction, 'stand-up');
});

test('추천은 0.5초 지켜본 뒤 정하고, 잠깐 흔들려도 바뀌지 않는다', () => {
  const recommender = createRecommender(table);
  assert.equal(recommender.update(person(), 0), null);
  assert.equal(recommender.update(person(), 300), null);
  const first = recommender.update(person(), 600)!;
  assert.equal(first.framing, 'full');
  // 한 걸음 옆으로 가거나 1초 가까이 와도 그대로 둔다. 목표가 따라 움직이면 맞출 수 없다.
  assert.equal(recommender.update(person({ x: 0.7 }), 700), first);
  for (let at = 800; at < 1800; at += 100) assert.equal(recommender.update(person({ torso: 0.32, feet: false }), at), first);
  assert.equal(recommender.update(person(), 1900), first);
  // 3초 넘게 가까이 있으면 그쪽을 찍으려는 것으로 본다.
  let last: CompositionPick | null = first;
  for (let at = 2000; at <= 5200; at += 100) last = recommender.update(person({ torso: 0.32, feet: false }), at);
  assert.equal(last!.framing, 'cut');
});

test('사람이 3초 넘게 없다가 돌아오면 다시 고른다', () => {
  const recommender = createRecommender(table);
  for (let at = 0; at <= 600; at += 100) recommender.update(person(), at);
  const empty: Observation = { frameAspect: 0.75, person: null, landmarks: {} };
  assert.equal(recommender.update(empty, 1000)!.side, 'center');
  recommender.update(person({ x: 0.64 }), 5000);
  assert.equal(recommender.update(person({ x: 0.64 }), 5600)!.side, 'right');
});

test('표는 사진들의 가운데 값이고, 네 장이 안 되는 구도는 만들지 않는다', () => {
  const full = [0.14, 0.16, 0.18, 0.2, 0.22].map((torso, index) => person({ torso, noseY: 0.26 + index * 0.02 }));
  const cut = [0.28, 0.3].map((torso) => person({ torso, noseY: 0.42, feet: false }));
  const learned = learnCompositions([...full, ...cut]);
  assert.equal(learned.photos, 7);
  assert.equal(learned.framings.full!.count, 5);
  assert.ok(Math.abs(learned.framings.full!.torso[1] - 0.18) < 0.003 && Math.abs(learned.framings.full!.noseY[1] - 0.3) < 0.002);
  assert.equal(learned.framings.cut, undefined);
  assert.equal(learned.sideShift, null);
  // 가로 사진은 세지 않는다.
  assert.equal(learnCompositions([{ ...person(), frameAspect: 1.33 }]).photos, 0);
});

test('직접 고른 구도와 자리는 지켜지고, 안 고른 쪽만 앱이 정한다', () => {
  const settle = (wish: CompositionWish, observation: Observation) => {
    const recommender = createRecommender(table, wish);
    let pick: CompositionPick | null = null;
    for (let at = 0; at <= 6000; at += 100) pick = recommender.update(observation, at);
    return pick!;
  };
  const far = person({ x: 0.64 }), near = person({ torso: 0.32, feet: false });
  assert.deepEqual([settle({ framing: 'cut', side: null }, far).framing, settle({ framing: 'cut', side: null }, far).side], ['cut', 'right']);
  assert.deepEqual([settle({ framing: null, side: 'left' }, near).framing, settle({ framing: null, side: 'left' }, near).side], ['cut', 'left']);
  assert.equal(settle({ framing: 'full', side: 'center' }, near).framing, 'full');
});

test('추천 안내는 "사진처럼"이라고 하지 않고, 카메라를 올릴 때는 머리 위를 비우라고 말한다', () => {
  const pick = pickComposition(person({ noseY: 0.2 }), table)!;
  const session = createGuidanceSession(compositionRecipe(pick, table)!, config);
  assert.equal(session.update(person({ noseY: 0.2 }), 0).phrase, RECOMMEND_PHRASES['tilt-camera-up']);
  for (const phrase of Object.values(RECOMMEND_PHRASES)) {
    assert.ok(!phrase.includes('사진'));
    assert.ok(phrase.replaceAll(' ', '').length <= 16, phrase);
  }
  const review = reviewTextFor(reviewShot(compositionRecipe(pick, table)!, person({ noseY: 0.2 }), config), 2, true);
  assert.ok(![review.headline, ...review.points, review.next].join(' ').includes('레퍼런스'), JSON.stringify(review));
});

test('긴 외투에 골반이 가려지고 몸을 돌려 어깨가 좁아 보여도 크기를 제대로 잰다', () => {
  // 골반과 무릎이 안 보이고, 외투와 가방 때문에 사람 틀이 넓고, 비스듬히 서서 어깨너비가 60%로 보인다.
  const coat = (torso: number): Observation => {
    const seen = person({ torso, noseY: 0.41, feet: false });
    delete seen.landmarks.leftHip; delete seen.landmarks.rightHip;
    for (const name of ['leftShoulder', 'rightShoulder'] as const) seen.landmarks[name] = { ...seen.landmarks[name]!, x: 0.5 + (seen.landmarks[name]!.x - 0.5) * 0.6 };
    const box = seen.person!;
    return { ...seen, person: { x: box.x - box.width * 0.25, y: box.y, width: box.width * 1.5, height: 1 - box.y } };
  };
  const recipe = compositionRecipe({ framing: 'cut', side: 'center', torso: 0.29, noseY: 0.41, centerX: 0.5 }, table)!;
  assert.equal(evaluateOnce(recipe, coat(0.29), config).instruction, 'hold');
  assert.equal(evaluateOnce(recipe, coat(0.22), config).instruction, 'move-closer');
  assert.equal(evaluateOnce(recipe, coat(0.38), config).instruction, 'move-back');
});

test('추천 구도는 위에서 내려다본 각도를 더 깐깐하게 보고, 초광각은 1배로 바꾸라고 한다', () => {
  assert.equal(follow({ ...person(), pitchDownDegrees: 6, shownZoom: 1 }).instruction, 'hold');
  assert.equal(follow({ ...person(), pitchDownDegrees: 13, shownZoom: 1 }).instruction, 'lower-phone');
  assert.equal(follow({ ...person(), shownZoom: 0.5, minShownZoom: 0.5 }).instruction, 'switch-lens');
  // 2배로 당겨 찍는 것은 막지 않는다.
  assert.equal(follow({ ...person(), shownZoom: 2, minShownZoom: 0.5 }).instruction, 'hold');
});

test('폰이 얼굴보다 한참 높으면 다리가 선 것처럼 읽혀도 앉은 구도를 고른다', () => {
  assert.equal(pickComposition({ ...person(), pitchDownDegrees: 8 }, table)!.framing, 'full');
  assert.equal(pickComposition({ ...person(), pitchDownDegrees: 28 }, table)!.framing, 'sitting');
});

test('사람이 인플루언서 사진들보다 살짝 아래에 서면 머리 위를 줄이라고 한다', () => {
  const low = follow(person({ torso: 0.3, noseY: table.framings.cut!.noseY[2] + 0.055, feet: false }));
  assert.equal(low.pick.framing, 'cut');
  assert.equal(low.instruction, 'tilt-camera-down');
});
