import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPOSITION_TABLE } from './composition-table.ts';
import { THEMES } from './theme-table.ts';
import { cardMiddle, cardShapes, cardSubject, figureShapes, framingShapes, placeFigure } from './theme-figure.ts';
import type { ThemeCard } from './themes.ts';

const standing: ThemeCard = {
  id: 'street-1', framing: 'full', side: 'center', count: 5, torso: [0.18, 0.2, 0.22], noseY: [0.33, 0.36, 0.4], centerX: 0.5,
  above: 0.3, below: 3, halfWidth: 0.7, maxPitchDown: 11, light: null,
  figure: {
    nose: [0.05, 0], leftShoulder: [0.28, 0.4], rightShoulder: [-0.28, 0.4], leftElbow: [0.4, 0.9], leftWrist: [0.3, 1.4],
    leftHip: [0.17, 1.4], rightHip: [-0.17, 1.4], leftKnee: [0.15, 2.2], rightKnee: [-0.15, 2.2], leftAnkle: [0.12, 2.95], rightAnkle: [-0.12, 2.95],
  },
};
const cut: ThemeCard = { ...standing, id: 'street-2', framing: 'cut', below: null, figure: { nose: [0, 0], leftShoulder: [0.28, 0.4], rightShoulder: [-0.28, 0.4], leftHip: [0.17, 1.4], rightHip: [-0.17, 1.4], leftKnee: [0.15, 2.2] } };

test('관절을 몸통 가운데와 코를 기준으로 틀 안에 놓는다', () => {
  const joints = placeFigure(standing, { torso: 0.2, noseY: 0.36, centerX: 0.6 });
  assert.ok(Math.abs(joints.nose!.x - (0.6 + 0.05 * 0.2 / 0.75)) < 1e-9);
  assert.equal(joints.nose!.y, 0.36);
  assert.ok(Math.abs(joints.leftAnkle!.y - (0.36 + 2.95 * 0.2)) < 1e-9);
});

test('사람 틀은 추천 구도와 같은 식으로 잡고 화면 밖으로 나가지 않는다', () => {
  const box = cardSubject(standing, cardMiddle(standing));
  assert.ok(Math.abs(box.y - (0.36 - 0.3 * 0.2)) < 1e-9);
  assert.ok(Math.abs(box.y + box.height - (0.36 + 3 * 0.2)) < 1e-9);
  const cutBox = cardSubject(cut, { torso: 0.3, noseY: 0.4, centerX: 0.9 });
  assert.equal(cutBox.y + cutBox.height, 1);
  assert.ok(cutBox.x + cutBox.width <= 1);
});

test('발까지 나오는 구도의 미리 보기는 발이 틀 안에 들어오게 줄인다', () => {
  const tall = { ...standing, torso: [0.2, 0.22, 0.24] as [number, number, number], noseY: [0.36, 0.38, 0.4] as [number, number, number], below: 3.2 };
  const place = cardMiddle(tall);
  assert.ok(place.noseY + 3.2 * place.torso <= 0.97 + 1e-9);
  assert.equal(cardMiddle(standing).torso, 0.2);
  assert.equal(cardMiddle(cut).torso, 0.2);
});

test('선 사람은 머리 하나, 몸통 하나와 보이는 팔다리만 그린다', () => {
  const shapes = cardShapes(standing);
  assert.equal(shapes.filter((shape) => shape.kind === 'head').length, 1);
  // 다리 4, 몸통 1, 왼팔 2. 오른팔은 관절이 없어서 그리지 않는다.
  assert.equal(shapes.filter((shape) => shape.kind === 'limb').length, 6);
  assert.equal(shapes.filter((shape) => shape.kind === 'body').length, 1);
  assert.equal(shapes.at(-1)!.kind, 'head');
});

test('아래가 잘린 구도는 다리를 틀 아래까지 이어 그린다', () => {
  const reachBottom = cardShapes(cut).filter((shape) => shape.kind === 'limb' && shape.to.y > 1);
  // 무릎이 보이는 왼다리는 무릎에서, 무릎도 안 보이는 오른다리는 골반에서 이어진다.
  assert.equal(reachBottom.length, 2);
  // 발까지 나오는 구도에서는 없는 관절을 지어내지 않는다.
  const noAnkle = { ...standing, figure: { ...standing.figure, rightAnkle: undefined } } as unknown as ThemeCard;
  delete noAnkle.figure.rightAnkle;
  assert.equal(cardShapes(noAnkle).filter((shape) => shape.kind !== 'head' && shape.to.y > 1).length, 0);
});

test('옆으로 뻗은 다리는 늘이지 않고, 뒷모습은 어깨 위에 머리를 둔다', () => {
  const sideways = figureShapes({ leftHip: { x: 0.4, y: 0.7 }, leftKnee: { x: 0.7, y: 0.72 } }, 0.2, true);
  assert.equal(sideways.length, 1);
  const back = figureShapes({ leftShoulder: { x: 0.56, y: 0.4 }, rightShoulder: { x: 0.44, y: 0.4 } }, 0.2, true);
  const head = back.find((shape) => shape.kind === 'head')!;
  assert.ok(head.kind === 'head' && head.at.y < 0.4);
  // 골반이 안 보여도 몸통은 그린다.
  assert.equal(back.filter((shape) => shape.kind === 'body').length, 1);
});

test('표에 든 대표 구도는 모두 머리와 몸통이 틀 안에 그려진다', () => {
  for (const theme of THEMES) for (const card of theme.cards) {
    const shapes = cardShapes(card);
    const head = shapes.find((shape) => shape.kind === 'head'), body = shapes.find((shape) => shape.kind === 'body');
    assert.ok(head && head.kind === 'head' && head.at.x > 0 && head.at.x < 1 && head.at.y > 0 && head.at.y < 1, `${card.id} 머리`);
    assert.ok(body, `${card.id} 몸통`);
    for (const shape of shapes) assert.ok(shape.kind === 'head' ? shape.radius > 0 : Number.isFinite(shape.to.x + shape.to.y + shape.from.x + shape.from.y), card.id);
  }
});

test('테마 없는 추천 구도도 표의 평균 몸으로 그림을 그린다', () => {
  const full = framingShapes(COMPOSITION_TABLE, 'full');
  // 다리 4, 몸통 1, 머리 1. 팔은 표에 없다.
  assert.deepEqual([full.filter((shape) => shape.kind === 'limb').length, full.filter((shape) => shape.kind === 'body').length, full.filter((shape) => shape.kind === 'head').length], [4, 1, 1]);
  assert.deepEqual(framingShapes({ ...COMPOSITION_TABLE, framings: {} }, 'full'), []);
});
