import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Observation } from './observation.ts';
import { createThemeRecommender, rankCards, themeRecipe, type Theme, type ThemeCard } from './themes.ts';
import { THEMES } from './theme-table.ts';
import { groupCards, learnTheme, MIN_THEME_PHOTOS, readCard } from '../../scripts/learn-themes.ts';

/** 마주 보고 선 사람. torso는 몸통 길이(사진 높이 대비), cx는 몸통 가운데, noseY는 코 높이. */
function standing(torso: number, cx: number, noseY = 0.3, feet = true): Observation {
  const a = 0.75, w = torso * 0.3 / a;
  const at = (dx: number, dy: number) => ({ x: cx + dx, y: noseY + dy * torso, confidence: 0.9 });
  const landmarks: Observation['landmarks'] = {
    nose: at(0, 0), leftShoulder: at(w, 0.4), rightShoulder: at(-w, 0.4), leftHip: at(w * 0.7, 1.4), rightHip: at(-w * 0.7, 1.4),
    leftKnee: at(w * 0.7, 2.4), rightKnee: at(-w * 0.7, 2.4),
  };
  if (feet) { landmarks.leftAnkle = at(w * 0.7, 3.4); landmarks.rightAnkle = at(-w * 0.7, 3.4); }
  const bottom = feet ? noseY + 3.55 * torso : 1;
  return { frameAspect: a, person: { x: cx - w * 1.6, y: noseY - 0.35 * torso, width: w * 3.2, height: Math.min(1, bottom) - (noseY - 0.35 * torso) }, landmarks };
}

function card(id: string, over: Partial<ThemeCard>): ThemeCard {
  return { id, framing: 'full', side: 'center', count: 3, torso: [0.18, 0.2, 0.22], noseY: [0.26, 0.3, 0.34], centerX: 0.5, above: 0.4, below: 3.5, halfWidth: 0.5, maxPitchDown: 11, figure: { nose: [0, 0] }, light: null, ...over };
}
const theme: Theme = { id: 't', photos: 9, cards: [card('t-1', {}), card('t-2', { side: 'left', centerX: 0.3 }), card('t-3', { framing: 'cut', torso: [0.3, 0.33, 0.36], below: null })] };

test('rankCards puts the card that needs the least moving first', () => {
  assert.equal(rankCards(standing(0.2, 0.5), theme)[0]!.id, 't-1');
  assert.equal(rankCards(standing(0.2, 0.31), theme)[0]!.id, 't-2');
  assert.equal(rankCards(standing(0.33, 0.5, 0.2, false), theme)[0]!.id, 't-3');
  // 사람이 없으면 표 순서 그대로.
  assert.deepEqual(rankCards({ frameAspect: 0.75, person: null, landmarks: {} }, theme).map((c) => c.id), ['t-1', 't-2', 't-3']);
});

test('the recommender waits half a second, then holds its card against small changes', () => {
  const r = createThemeRecommender(theme, { cardId: null });
  assert.equal(r.update(standing(0.2, 0.5), 0), null);
  assert.equal(r.update(standing(0.2, 0.5), 600)?.cardId, 't-1');
  // 잠깐 왼쪽으로 가도 3초가 안 되면 그대로다.
  assert.equal(r.update(standing(0.2, 0.3), 1000)?.cardId, 't-1');
  assert.equal(r.update(standing(0.2, 0.3), 3000)?.cardId, 't-1');
  assert.equal(r.update(standing(0.2, 0.3), 4100)?.cardId, 't-2');
});

test('a chosen card stays fixed, with size and place clamped to its range', () => {
  const r = createThemeRecommender(theme, { cardId: 't-3' });
  r.update(standing(0.2, 0.5), 0);
  const pick = r.update(standing(0.2, 0.5), 600)!;
  assert.equal(pick.cardId, 't-3');
  assert.equal(pick.torso, 0.3);
  assert.equal(pick.themeId, 't');
});

test('themeRecipe keeps the feet in frame and uses the symmetric average body', () => {
  const r = createThemeRecommender(theme, { cardId: 't-1' });
  r.update(standing(0.2, 0.5), 0);
  const pick = r.update(standing(0.2, 0.5), 600)!;
  const recipe = themeRecipe(pick, theme)!;
  assert.equal(recipe.source, 'curated');
  assert.equal(recipe.crop, 'full-body');
  assert.ok(recipe.subject.y + recipe.subject.height <= 1);
  const l = recipe.landmarks.leftShoulder, rr = recipe.landmarks.rightShoulder;
  assert.ok(l && rr && Math.abs((l.x - 0.5) + (rr.x - 0.5)) < 1e-9);
  assert.equal(themeRecipe({ ...pick, themeId: 'other' }, theme), null);
});

test('learning makes one card per photo and groups by framing and side', () => {
  const photos = [0.18, 0.2, 0.22].map((t) => standing(t, 0.5, 0.15)).concat([standing(0.2, 0.3, 0.15), standing(0.34, 0.5, 0.2, false)]);
  const learned = learnTheme('x', photos.map((read) => ({ read, sitting: false, light: 0.1 })))!;
  assert.equal(learned.photos, 5);
  assert.deepEqual(learned.cards.map((c) => [c.framing, c.side, c.count]), [['full', 'center', 3], ['full', 'left', 1], ['cut', 'center', 1]]);
  const one = learned.cards[1]!;
  assert.ok(one.torso[2] - one.torso[0] > 0.04, 'a one-photo card still has a range');
  assert.equal(learned.cards[0]!.light, 0.1);
  assert.equal(learned.cards[0]!.figure.nose?.[0], 0);
  assert.equal(learnTheme('y', photos.slice(0, MIN_THEME_PHOTOS - 1).map((read) => ({ read, sitting: false, light: null }))), null);
});

test('a single big group is split by size so a theme still offers several cards', () => {
  const cards = [0.15, 0.16, 0.18, 0.19, 0.21, 0.22].map((t) => readCard(standing(t, 0.5, 0.1), false, null)!);
  assert.equal(groupCards(cards).length, 3);
});

test('the built table has the street theme first, 3 to 5 cards each, and no raw photo numbers beyond two decimals in poses', () => {
  assert.equal(THEMES[0]?.id, 'street');
  for (const t of THEMES) {
    assert.ok(t.cards.length >= 3 && t.cards.length <= 5, t.id);
    for (const c of t.cards) for (const [x, y] of Object.values(c.figure)) { assert.equal(Math.round(x! * 100) / 100, x); assert.equal(Math.round(y! * 100) / 100, y); }
  }
});

test('a pick made while the feet were out of view shrinks once to fit this person\'s legs', () => {
  // 다리가 긴 사람: 발끝이 코에서 몸통의 4.1배 아래에 있다(카드의 사진들은 3.5배).
  const longLegs = (torso: number, feet: boolean): Observation => {
    const seen = standing(torso, 0.5, 0.3, feet);
    seen.landmarks.leftKnee!.y = seen.landmarks.rightKnee!.y = 0.3 + 2.65 * torso;
    if (feet) { seen.landmarks.leftAnkle!.y = seen.landmarks.rightAnkle!.y = 0.3 + 3.95 * torso; seen.person!.height = 0.3 + 4.1 * torso - seen.person!.y; }
    return seen;
  };
  for (const cardId of [null, 't-1']) {
    const r = createThemeRecommender(theme, { cardId });
    r.update(longLegs(0.21, false), 0);
    const first = r.update(longLegs(0.21, false), 600)!;
    assert.equal(first.cardId, 't-1');
    // 발이 안 보일 때는 카드의 다리 길이로 잡는다.
    assert.ok(Math.abs(first.torso - (1 - 0.03 - first.noseY) / 3.5) < 1e-9);
    const fitted = r.update(longLegs(0.15, true), 1200)!;
    assert.ok(fitted.torso < first.torso * 0.97);
    // 발끝이 화면 아래 여백(3%) 안쪽에 들어온다. 사람 틀로 잰 다리 길이라 0.5%쯤은 어긋날 수 있다.
    assert.ok(fitted.noseY + 4.1 * fitted.torso <= 0.975);
    // 한 번만 맞춘다. 그 뒤로는 그대로 둬서 안내가 흔들리지 않는다.
    assert.equal(r.update(longLegs(0.16, true), 1800), fitted);
  }
});
