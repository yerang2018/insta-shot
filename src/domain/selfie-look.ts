/**
 * 세로 인상(DESIGN.md 12-3번 7): 카메라가 얼굴을 얼마나 위에서 보는지에 따라 달라지는 다섯 값을 하나로 묶은 값.
 * 네 비율(턱 쪽 길이, 턱 폭, 코 길이, 눈~입 길이)과 Apple Vision이 재는 얼굴의 위아래 각도(pitch)다.
 * 예랑님이 준 셀카를 재 보니 다섯 값이 같이 움직였다(쓸 수 있는 57장에서 각도와 네 비율의 상관 0.73~0.81).
 * 위에서 찍으면 턱이 짧고 좁게, 코와 눈~입이 길게 찍히고 각도가 커진다. 폰을 올려도, 턱을 당겨도 같은 쪽으로 움직인다.
 * 눈 폭, 코 폭, 입 폭 같은 폭 비율은 절반쯤이 타고난 생김새라 넣지 않는다. 이 값은 얼굴 점수가 아니라 "어떻게 찍혔는지"다.
 */

/** 얼굴 점에서 잰 비율. lower만 있어도 된다. */
export type LookShape = {
  /** (입~턱 끝) ÷ (두 눈 사이~입). */
  lower?: number | null;
  /** 입 높이에서 잰 얼굴 폭 ÷ 가장 넓은 얼굴 폭. */
  jaw?: number | null;
  /** (두 눈 사이~코끝) ÷ (눈썹 위~턱 끝). */
  noseL?: number | null;
  /** (두 눈 사이~입 가운데) ÷ (눈썹 위~턱 끝). */
  eyeMouth?: number | null;
  /** 얼굴의 위아래 각도(도, 카메라가 얼굴을 위에서 보면 +). 못 쟀으면 읽는 쪽이 0을 주므로, 딱 0은 못 잰 것으로 본다. */
  pitch?: number | null;
};

/** 기준 사진들에서 잰 [평균, 퍼진 정도]. lower는 로그 값이다(0.4~1.0으로 한쪽이 길게 퍼져서). pitch가 없는 옛 눈금은 네 비율만 쓴다. */
export type LookScale = { lower: [number, number]; jaw: [number, number]; noseL: [number, number]; eyeMouth: [number, number]; pitch?: [number, number] };

/** 위에서 찍힐수록 커지는 쪽이 +. */
const SIGN = { lower: -1, jaw: -1, noseL: 1, eyeMouth: 1, pitch: 1 } as const;
const KEYS = ['lower', 'jaw', 'noseL', 'eyeMouth', 'pitch'] as const;
/** 세로 인상에 쓸 수 있는 각도인지. 딱 0은 못 잰 것이다. */
export const usablePitch = (pitch: number | null | undefined): pitch is number => typeof pitch === 'number' && Number.isFinite(pitch) && pitch !== 0;
/** 한 값이 터무니없이 튀어도 전체를 끌고 가지 않게 자른다. */
const CLIP = 3.5;

/**
 * 세로 인상. 0이면 기준 사진들의 평균처럼 찍힌 것이고, +면 더 위에서, -면 더 아래에서 찍힌 모습이다. 단위는 기준 사진들의 퍼진 정도다.
 * 턱 쪽 비율(lower)을 못 쟀으면 null. 나머지는 잰 것만 평균에 넣는다(각도도 그중 하나로, 다른 값과 같은 무게다).
 */
export function lookIndex(shape: LookShape | null | undefined, scale: LookScale): number | null {
  if (!shape || !(typeof shape.lower === 'number' && shape.lower > 0)) return null;
  let sum = 0, count = 0;
  for (const key of KEYS) {
    const raw = shape[key];
    if (key === 'pitch' ? !usablePitch(raw) : typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) continue;
    const [mean, spread] = scale[key] ?? [0, 0];
    if (!(spread > 0)) continue;
    const z = SIGN[key] * ((key === 'lower' ? Math.log(raw as number) : raw as number) - mean) / spread;
    sum += Math.max(-CLIP, Math.min(CLIP, z)); count += 1;
  }
  return count ? sum / count : null;
}
