/**
 * 폰 기울기 센서 값을 "얼마나 기울었나"로 바꾼다. AI가 아니라 단순 계산이다.
 * 센서는 중력 방향을 알려 준다: 폰을 똑바로 세우면 (0, -1), 오른쪽 옆면이 바닥이면 (1, 0).
 */
export type Tilt = {
  /** 장면 기준 좌우 기울기(도). 양수는 폰 윗부분이 오른쪽으로 기운 상태. 잴 수 없으면 null. */
  rollDegrees: number | null;
  /** 안내 그림과 글자가 똑바로 보이게 하려고 화면에서 돌려야 하는 각도. 폰을 가로로 들면 90도나 -90도, 거꾸로 들면 180도. */
  screenRotation: ScreenRotation;
  /** 뒤 카메라가 수평보다 아래를 얼마나 내려다보는지(도). 똑바로 세우면 0, 바닥을 향하면 90, 올려다보면 음수. 잴 수 없으면 null. */
  pitchDownDegrees: number | null;
};

export type ScreenRotation = 0 | 90 | -90 | 180;

/** 폰을 바닥이나 하늘로 향하면 좌우 기울기를 믿을 수 없다. */
const MIN_IN_PLANE_GRAVITY = 0.5;
const MAX_ROLL = 60;
/** 이보다 작으면 어느 쪽으로 눕혔는지 센서 떨림과 구분이 안 된다. 그때는 직전 방향을 그대로 쓴다. */
const CLEAR_SIDE = 0.3;
/** 폰을 대각선으로 들었을 때 세로와 가로를 오가지 않게 하는 여유. */
const DIAGONAL_MARGIN = 0.15;

/**
 * frameAspect는 지금 들어오는 카메라 장면의 가로 ÷ 세로. 장면이 안 들어올 때(앞 카메라)는 null이고, 센서만으로 정한다.
 * previous는 직전에 쓰던 회전. 폰을 눕혀서 방향을 알 수 없을 때 안내가 뒤집히지 않게 한다.
 */
export function readTilt(gravityX: number, gravityY: number, frameAspect: number | null, previous: ScreenRotation = 0, gravityZ = 0): Tilt {
  const known = Number.isFinite(gravityX) && Number.isFinite(gravityY);
  const reliable = known && Math.hypot(gravityX, gravityY) >= MIN_IN_PLANE_GRAVITY;
  const wasSideways = previous === 90 || previous === -90;
  const sideways = frameAspect != null ? frameAspect > 1
    : reliable ? Math.abs(gravityX) > Math.abs(gravityY) + (wasSideways ? -DIAGONAL_MARGIN : DIAGONAL_MARGIN) : wasSideways;

  let screenRotation: ScreenRotation;
  if (sideways) {
    screenRotation = known && (Math.abs(gravityX) >= CLEAR_SIDE || !wasSideways) ? (gravityX >= 0 ? -90 : 90) : wasSideways ? previous : -90;
  } else {
    // 카메라 장면도 폰이 누운 것보다 선 쪽에 가까울 때만 뒤집힌다. 같은 기준을 써야 그림과 장면이 어긋나지 않는다.
    screenRotation = known && Math.abs(gravityY) >= CLEAR_SIDE && Math.abs(gravityY) > Math.abs(gravityZ) ? (gravityY > 0 ? 180 : 0) : wasSideways ? 0 : previous;
  }

  // 화면을 돌린 만큼은 일부러 그렇게 든 것이니 빼고, 남은 만큼만 기울기로 본다.
  let roll = known ? Math.atan2(gravityX, -gravityY) * 180 / Math.PI + screenRotation : 0;
  if (roll > 180) roll -= 360;
  if (roll < -180) roll += 360;
  const strength = Math.hypot(gravityX, gravityY, gravityZ);
  const pitchDownDegrees = known && Number.isFinite(gravityZ) && strength > 0 ? Math.asin(-gravityZ / strength) * 180 / Math.PI : null;
  return { rollDegrees: reliable && Math.abs(roll) <= MAX_ROLL ? roll : null, screenRotation, pitchDownDegrees };
}
