import { COMPOSITION_ASPECT } from './compositions.ts';
import type { NormalizedBox, PoseJoint } from './pose-comparison.ts';
import type { ThemeCard } from './themes.ts';

/**
 * 테마의 제안 포즈를 옅은 사람 그림으로 그리기 위한 계산.
 * 그림은 제안일 뿐이라 초록불과는 상관이 없다(DESIGN.md 12-2번). 여기서는 어디에 무엇을 그릴지만 정하고, 그리는 일은 PoseFigure.tsx가 한다.
 * 좌표는 모두 3:4 틀을 가로 1, 세로 1로 본 값이다.
 */
export type FigurePoint = { x: number; y: number };
export type FigureJoints = Partial<Record<PoseJoint, FigurePoint>>;
/** round는 머리, bar는 몸통과 팔다리. 굵기와 반지름은 틀 높이를 1로 본 값이다. */
export type FigureShape =
  | { kind: 'round'; at: FigurePoint; radius: number }
  | { kind: 'bar'; from: FigurePoint; to: FigurePoint; thickness: number };

/** 사람 크기와 자리. 추천이 고른 값(ThemePick)을 그대로 넣을 수 있다. */
export type FigurePlace = { torso: number; noseY: number; centerX: number };

/** 카드의 가운데 값. 작은 그림(미리 보기)을 그릴 때 쓴다. */
export const cardMiddle = (card: ThemeCard): FigurePlace => ({ torso: card.torso[1], noseY: card.noseY[1], centerX: card.centerX });

/** 카드의 관절(몸통 가운데와 코를 기준으로 몸통 길이의 몇 배인지)을 틀 안의 자리로 옮긴다. */
export function placeFigure(card: ThemeCard, place: FigurePlace): FigureJoints {
  const joints: FigureJoints = {};
  for (const [joint, at] of Object.entries(card.figure) as [PoseJoint, [number, number]][]) {
    joints[joint] = { x: place.centerX + at[0] * place.torso / COMPOSITION_ASPECT, y: place.noseY + at[1] * place.torso };
  }
  return joints;
}

/** 카드의 사람 틀. compositionRecipe와 같은 식이다. */
export function cardSubject(card: ThemeCard, place: FigurePlace): NormalizedBox {
  const top = Math.max(0, place.noseY - card.above * place.torso);
  const bottom = card.below == null ? 1 : Math.min(1, place.noseY + card.below * place.torso);
  const half = card.halfWidth * place.torso / COMPOSITION_ASPECT;
  const left = Math.max(0, place.centerX - half), right = Math.min(1, place.centerX + half);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** 몸통 길이를 1로 본 굵기. 머리 높이는 몸통의 절반쯤이다. */
const HEAD = 0.24, ARM = 0.13, LEG = 0.17, BODY_MIN = 0.42, BODY_MAX = 0.62;
/** 화면 아래에서 잘린 다리는 틀 밖까지 그려서 끝이 둥글게 보이지 않게 한다. */
const BELOW_FRAME = 1.08;

const middle = (a: FigurePoint | undefined, b: FigurePoint | undefined): FigurePoint | null =>
  a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a ?? b ?? null;

/**
 * 관절에서 사람 그림의 조각을 만든다. 뒤에 그릴 것부터 차례로 돌려준다.
 * cutBelow가 true면(무릎 위, 앉은 모습처럼 아래가 잘린 구도) 안 보이는 다리를 틀 아래까지 이어 그린다.
 */
export function figureShapes(joints: FigureJoints, torso: number, cutBelow: boolean): FigureShape[] {
  const shapes: FigureShape[] = [];
  const bar = (from: FigurePoint | undefined | null, to: FigurePoint | undefined | null, thickness: number) => {
    if (from && to) shapes.push({ kind: 'bar', from, to, thickness: thickness * torso });
  };
  /** from에서 to 쪽으로 틀 아래까지 뻗은 점. 거의 옆으로 누운 다리는 늘이지 않는다. */
  const extend = (from: FigurePoint, to: FigurePoint): FigurePoint | null => {
    const down = to.y - from.y;
    if (down < 0.25 * Math.hypot((to.x - from.x) * COMPOSITION_ASPECT, down)) return null;
    const steps = (BELOW_FRAME - from.y) / down;
    return { x: from.x + (to.x - from.x) * steps, y: BELOW_FRAME };
  };
  for (const side of ['left', 'right'] as const) {
    const hip = joints[`${side}Hip`], knee = joints[`${side}Knee`], ankle = joints[`${side}Ankle`];
    bar(hip, knee, LEG);
    if (knee && ankle) bar(knee, ankle, LEG * 0.85);
    else if (cutBelow && hip && knee) bar(knee, extend(hip, knee), LEG * 0.85);
    else if (cutBelow && hip && !knee) bar(hip, { x: hip.x, y: BELOW_FRAME }, LEG);
  }
  const shoulders = middle(joints.leftShoulder, joints.rightShoulder), hips = middle(joints.leftHip, joints.rightHip);
  if (shoulders) {
    const width = joints.leftShoulder && joints.rightShoulder
      ? Math.hypot((joints.leftShoulder.x - joints.rightShoulder.x) * COMPOSITION_ASPECT, joints.leftShoulder.y - joints.rightShoulder.y) / torso : BODY_MIN;
    // 골반이 안 보이면 어깨에서 몸통 길이만큼 아래로 그린다.
    bar(shoulders, hips ?? { x: shoulders.x, y: shoulders.y + torso }, Math.min(BODY_MAX, Math.max(BODY_MIN, width)));
  }
  for (const side of ['left', 'right'] as const) {
    bar(joints[`${side}Shoulder`], joints[`${side}Elbow`], ARM);
    bar(joints[`${side}Elbow`], joints[`${side}Wrist`], ARM * 0.85);
  }
  // 코가 안 보이는 뒷모습은 어깨 위에 머리를 둔다.
  const head = joints.nose ?? (shoulders && { x: shoulders.x, y: shoulders.y - 0.4 * torso });
  if (head) shapes.push({ kind: 'round', at: head, radius: HEAD * torso });
  return shapes;
}

/** 카드를 그 자리에 그릴 조각. 실시간 화면과 미리 보기가 같이 쓴다. */
export const cardShapes = (card: ThemeCard, place: FigurePlace = cardMiddle(card)): FigureShape[] =>
  figureShapes(placeFigure(card, place), place.torso, card.below == null);
