/**
 * 세로 인상(DESIGN.md 12-3번 7): 폰 높이에 따라 사진에 찍히는 모습이 달라지는 네 비율을 하나로 묶은 값.
 * 예랑님이 준 셀카 72장을 재 보니 네 값이 같이 움직였다. 위에서 찍으면 턱이 짧고 좁게, 코와 눈~입이 길게 찍힌다.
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
};

/** 기준 사진들에서 잰 [평균, 퍼진 정도]. lower는 로그 값이다(0.4~1.0으로 한쪽이 길게 퍼져서). */
export type LookScale = { lower: [number, number]; jaw: [number, number]; noseL: [number, number]; eyeMouth: [number, number] };

/** 위에서 찍힐수록 커지는 쪽이 +. */
const SIGN = { lower: -1, jaw: -1, noseL: 1, eyeMouth: 1 } as const;
const KEYS = ['lower', 'jaw', 'noseL', 'eyeMouth'] as const;
/** 한 값이 터무니없이 튀어도 전체를 끌고 가지 않게 자른다. */
const CLIP = 3.5;

/**
 * 세로 인상. 0이면 기준 사진들의 평균처럼 찍힌 것이고, +면 더 위에서, -면 더 아래에서 찍힌 모습이다. 단위는 기준 사진들의 퍼진 정도다.
 * 턱 쪽 비율(lower)을 못 쟀으면 null. 나머지는 잰 것만 평균에 넣는다.
 */
export function lookIndex(shape: LookShape | null | undefined, scale: LookScale): number | null {
  if (!shape || !(typeof shape.lower === 'number' && shape.lower > 0)) return null;
  let sum = 0, count = 0;
  for (const key of KEYS) {
    const raw = shape[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) continue;
    const [mean, spread] = scale[key];
    if (!(spread > 0)) continue;
    const z = SIGN[key] * ((key === 'lower' ? Math.log(raw) : raw) - mean) / spread;
    sum += Math.max(-CLIP, Math.min(CLIP, z)); count += 1;
  }
  return count ? sum / count : null;
}
