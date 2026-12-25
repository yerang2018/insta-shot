import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMB_NAMES, type LimbAdjustment, type LimbFocus } from './pose-limbs.ts';
import type { ThemeCard } from './themes.ts';
import { PHRASES, phraseForGuidance, POSE_PHRASES, posePhraseFor, posePhraseKey, STRONG_PHRASES } from './phrases.ts';

const focus = (partial: Partial<LimbFocus>): LimbFocus => ({
  limb: 'leftUpperArm',
  differenceDegrees: 60,
  adjustment: 'raise',
  side: 'left',
  screenSide: 'right',
  ...partial,
});

test('포즈 안내는 어느 쪽 어느 부위를 어떻게 할지까지 말한다', () => {
  assert.equal(posePhraseFor(focus({})), '왼팔을 더 올려 주세요');
  assert.equal(posePhraseFor(focus({ side: 'right', differenceDegrees: 30 })), '오른팔을 조금 더 올려 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'rightForearm', adjustment: 'in', side: 'right' })), '오른손을 더 몸 쪽으로 해 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'torso', adjustment: 'turn-back', side: null })), '뒤로 돌아서 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'rightForearm', adjustment: 'lower', side: 'right' })), '오른손을 더 내려 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'leftThigh', adjustment: 'out' })), '왼다리를 더 벌려 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'rightShin', adjustment: 'match', side: 'right' })), '오른발을 사진처럼 해 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'torso', adjustment: 'lean-left', side: 'right', differenceDegrees: 30 })), '몸을 오른쪽으로 조금 기울여 주세요');
  assert.equal(posePhraseFor(focus({ limb: 'head', adjustment: 'lean-right', side: null })), '고개를 사진처럼 해 주세요');
});

test('어느 쪽인지 모르면 쪽을 빼고 말한다', () => {
  assert.equal(posePhraseFor(focus({ side: null })), '팔을 더 올려 주세요');
});

test('어느 부위인지 모르면 기본 포즈 문장을 쓴다', () => {
  assert.equal(posePhraseFor(null), PHRASES['adjust-pose']);
  // 팔다리에 "기울여요"처럼 맞는 문장이 없는 조합도 기본 문장으로 돌아간다.
  assert.equal(posePhraseFor(focus({ adjustment: 'lean-left' })), PHRASES['adjust-pose']);
});

test('비교기가 내놓을 수 있는 모든 부위와 방향에 문장이 있다', () => {
  const adjustments = (limb: string): LimbAdjustment[] => {
    if (limb === 'torso') return ['lean-left', 'lean-right', 'turn-front', 'turn-back'];
    if (limb === 'head') return ['lean-left', 'lean-right'];
    return ['raise', 'lower', 'out', 'in', 'match'];
  };
  for (const limb of LIMB_NAMES) {
    for (const adjustment of adjustments(limb)) {
      const key = posePhraseKey(focus({ limb, adjustment }));
      assert.ok(key, `${limb} ${adjustment}에 문장이 없음`);
      assert.ok(POSE_PHRASES[key].length > 0);
    }
  }
});

test('포즈 안내가 아닐 때는 부위 정보가 있어도 원래 문장을 쓴다', () => {
  assert.equal(phraseForGuidance('move-closer', 'small', { poseFocus: focus({}) }), '한 걸음 앞으로');
  assert.equal(phraseForGuidance('move-closer', 'large', { poseFocus: focus({}) }), '훨씬 가까이 가요');
  assert.equal(phraseForGuidance('adjust-pose', 'small', { poseFocus: focus({}) }), '왼팔을 조금 더 올려 주세요');
  assert.equal(phraseForGuidance('adjust-pose'), PHRASES['adjust-pose']);
});

test('화면에 큰 글씨 한 줄로 들어가도록 모든 문장이 띄어쓰기 빼고 16자 이하다', () => {
  const all = [
    ...Object.values(PHRASES),
    ...Object.values(STRONG_PHRASES),
    ...Object.values(POSE_PHRASES).map((text) => text.replace('{쪽}', '오른').replace('{쪽으로}', '오른쪽으로').replace('{조금}', '조금')),
  ];
  for (const text of all) {
    const letters = text.replace(/\s/g, '').length;
    assert.ok(letters <= 16, `"${text}"는 ${letters}자`);
  }
});

test('테마의 대표 구도는 얼마나 나오는지와 자리로 부르고, 겹치면 멀리서와 가까이서로 가른다', async () => {
  const { cardNames, themeBasis, themeName } = await import('./phrases.ts');
  const card = (id: string, framing: ThemeCard['framing'], side: ThemeCard['side'], torso: number): ThemeCard =>
    ({ id, framing, side, count: 2, torso: [torso - 0.02, torso, torso + 0.02], noseY: [0.3, 0.35, 0.4], centerX: 0.5, above: 0.3, below: null, halfWidth: 0.7, maxPitchDown: 11, figure: {}, light: null });
  assert.deepEqual(cardNames([card('a', 'full', 'center', 0.2), card('b', 'cut', 'left', 0.3)]), { a: '전신 · 가운데', b: '무릎 위 · 왼쪽' });
  assert.deepEqual(cardNames([card('a', 'cut', 'center', 0.33), card('b', 'cut', 'center', 0.26)]), { a: '무릎 위 · 가운데 · 가까이서', b: '무릎 위 · 가운데 · 멀리서' });
  assert.deepEqual(cardNames([card('a', 'full', 'center', 0.2), card('b', 'full', 'center', 0.15), card('c', 'full', 'center', 0.25)]), { a: '전신 · 가운데 2', b: '전신 · 가운데 1', c: '전신 · 가운데 3' });
  assert.equal(themeBasis('street', 9), '길거리·야외 사진 9장을 재서 만든 구도예요');
  // 이름을 아직 안 붙인 테마도 화면이 깨지지 않는다.
  assert.equal(themeName('campus'), 'campus');
});
