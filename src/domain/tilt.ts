/**
 * 폰 기울기 센서 값을 "얼마나 기울었나"로 바꾼다. AI가 아니라 단순 계산이다.
 * 센서는 중력 방향을 알려 준다: 폰을 똑바로 세우면 (0, -1), 오른쪽 옆면이 바닥이면 (1, 0).
 */
export type Tilt = {
  /** 장면 기준 좌우 기울기(도). 양수는 폰 윗부분이 오른쪽으로 기운 상태. 잴 수 없으면 null. */
  rollDegrees: number | null;
  /** 안내 그림과 글자가 똑바로 보이게 하려고 화면에서 돌려야 하는 각도. 폰을 가로로 들면 90도나 -90도. */
  screenRotation: 0 | 90 | -90;
};

/** 폰을 바닥이나 하늘로 향하면 좌우 기울기를 믿을 수 없다. */
const MIN_IN_PLANE_GRAVITY = 0.5;
const MAX_ROLL = 60;

export function readTilt(gravityX: number, gravityY: number, frameAspect: number): Tilt {
  const reliable = Number.isFinite(gravityX) && Number.isFinite(gravityY)
    && Math.hypot(gravityX, gravityY) >= MIN_IN_PLANE_GRAVITY;
  const angle = reliable ? Math.atan2(gravityX, -gravityY) * 180 / Math.PI : 0;
  // 카메라 장면이 가로로 들어오면 폰을 가로로 든 것이다. 어느 쪽으로 눕혔는지는 센서가 안다.
  const quarter = frameAspect > 1 ? (angle >= 0 ? 90 : -90) : 0;
  const roll = angle - quarter;
  return {
    rollDegrees: reliable && Math.abs(roll) <= MAX_ROLL ? roll : null,
    screenRotation: quarter === 90 ? -90 : quarter === -90 ? 90 : 0,
  };
}
