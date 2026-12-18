import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMB_NAMES, type LimbAdjustment, type LimbFocus } from './pose-limbs.ts';
import { PHRASES, phraseForGuidance, POSE_PHRASES, posePhraseFor, posePhraseKey, STRONG_PHRASES } from './phrases.ts';

const focus = (partial: Partial<LimbFocus>): LimbFocus => ({
  limb: 'leftUpperArm',
  differenceDegrees: 60,
  adjustment: 'raise',
  screenSide: 'left',
  ...partial,
});

test('포즈 안내는 어느 쪽 어느 부위를 어떻게 할지까지 말한다', () => {
  assert.equal(posePhraseFor(focus({})), '화면 왼쪽 팔을 더 올려 달라고 해요');
  assert.equal(posePhraseFor(focus({ limb: 'rightForearm', adjustment: 'lower', screenSide: 'right' })), '화면 오른쪽 손을 더 내려 달라고 해요');
  assert.equal(posePhraseFor(focus({ limb: 'leftThigh', adjustment: 'match', screenSide: 'right' })), '화면 오른쪽 다리 모양을 레퍼런스처럼');
  assert.equal(posePhraseFor(focus({ limb: 'rightShin', adjustment: 'match', screenSide: 'left' })), '화면 왼쪽 발 위치를 레퍼런스처럼');
  assert.equal(posePhraseFor(focus({ limb: 'torso', adjustment: 'lean-left', screenSide: null })), '몸을 화면 왼쪽으로 기울여요');
  assert.equal(posePhraseFor(focus({ limb: 'head', adjustment: 'lean-right', screenSide: null })), '고개를 화면 오른쪽으로 기울여요');
});

test('어느 쪽인지 모르면 쪽을 빼고 말한다', () => {
  assert.equal(posePhraseFor(focus({ screenSide: null })), '팔을 더 올려 달라고 해요');
});

test('어느 부위인지 모르면 기본 포즈 문장을 쓴다', () => {
  assert.equal(posePhraseFor(null), PHRASES['adjust-pose']);
  // 팔다리에 "기울여요"처럼 맞는 문장이 없는 조합도 기본 문장으로 돌아간다.
  assert.equal(posePhraseFor(focus({ adjustment: 'lean-left' })), PHRASES['adjust-pose']);
});

test('비교기가 내놓을 수 있는 모든 부위와 방향에 문장이 있다', () => {
  const adjustments = (limb: string): LimbAdjustment[] => {
    if (limb === 'torso' || limb === 'head') return ['lean-left', 'lean-right'];
    if (limb.endsWith('Arm') || limb.endsWith('Forearm')) return ['raise', 'lower', 'match'];
    return ['match'];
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
  assert.equal(phraseForGuidance('move-closer', 'small', focus({})), '한 걸음 앞으로');
  assert.equal(phraseForGuidance('move-closer', 'large', focus({})), '훨씬 가까이 가요');
  assert.equal(phraseForGuidance('adjust-pose', 'small', focus({})), '화면 왼쪽 팔을 더 올려 달라고 해요');
  assert.equal(phraseForGuidance('adjust-pose'), PHRASES['adjust-pose']);
});

test('화면에 큰 글씨 한 줄로 들어가도록 모든 문장이 띄어쓰기 빼고 16자 이하다', () => {
  const all = [
    ...Object.values(PHRASES),
    ...Object.values(STRONG_PHRASES),
    ...Object.values(POSE_PHRASES).map((text) => text.replace('{쪽}', '화면 오른쪽')),
  ];
  for (const text of all) {
    const letters = text.replace(/\s/g, '').length;
    assert.ok(letters <= 16, `"${text}"는 ${letters}자`);
  }
});
