import type { Range } from './compositions.ts';
import type { Observation } from './observation.ts';
import { heldSideways, KIND_LIFT, readSelfie, type SelfieHeights, type SelfieSpot, type SelfieTable } from './selfie.ts';

/**
 * 내 얼굴 알려 주기(DESIGN.md 12-3번 7, 예랑님 2026-12-26: "처음에 얼굴을 왼쪽, 오른쪽, 위아래로 알려 주는 것을 유저들이 먼저 하고,
 * 그다음에 셀카를 추천받는 걸로 하자").
 * 사진은 찍지 않는다. 다섯 걸음 동안 장면에서 읽은 숫자(폰 높이, 고개 돌림, 세로 인상)만 모아서,
 * "이 사람은 폰을 몇 도 올리면 세로 인상이 얼마가 되는지"를 직선으로 맞춘다. 그 직선으로 자리마다 이 얼굴에 맞는 폰 높이를 구한다.
 * 모은 숫자는 폰 안에만 둔다.
 */

/** 걸음 순서. 위·아래와 양옆은 어느 쪽을 먼저 해도 받아 주고, 다음 걸음에서 반대쪽을 본다. */
export const SETUP_STEPS = ['front', 'up', 'down', 'turn', 'turn-back'] as const;
export type SetupStep = typeof SETUP_STEPS[number];

/** 한 장면에서 모은 값. turn은 정면에서 고개를 돌린 정도(도, 부호 없음). */
export type SetupSample = { lift: number; turn: number; look: number };

/**
 * 한 사람의 얼굴 기록. 세로 인상 ≈ base + perLift × 폰 높이(도) + perTurn × 고개 돌림(도).
 * fitted가 false면 직선을 믿을 수 없어(움직인 폭이 좁거나 값이 흩어짐) 종류별 기본 높이를 쓴다.
 */
/**
 * 기록의 판. 세로 인상을 이루는 값이 바뀌면 올린다. 옛 판의 기록은 읽지 않아서 얼굴을 다시 알려 주게 된다.
 * 2: 세로 인상에 얼굴의 위아래 각도가 들어갔다(2026-12-26).
 */
export const PROFILE_VERSION = 2;

export type SelfieProfile = {
  version: typeof PROFILE_VERSION;
  base: number; perLift: number; perTurn: number;
  fitted: boolean;
  /** 모은 장면 수, 폰 높이를 움직인 폭(도), 고개를 돌린 폭(도), 직선에서 벗어난 정도(세로 인상 단위). */
  samples: number; liftSpan: number; turnSpan: number; spread: number;
  madeAt: number;
};

export type SetupConfig = {
  /** 정면에서 모을 장면 수와 그동안 걸려야 하는 시간. */
  frontSamples: number; frontMs: number;
  /** 정면으로 치는 고개 돌림(도). */
  frontYaw: number;
  /** 첫 위아래 걸음에서 움직여야 하는 폭과, 반대쪽 걸음에서 움직여야 하는 폭(도). */
  liftFirst: number; liftSecond: number;
  /** 양옆으로 돌려야 하는 폭(도). */
  turn: number;
  /** 선을 넘은 장면이 이만큼 이어져야 걸음을 넘긴다. 한 장면만 튄 것에 넘어가지 않게 한다. */
  confirm: number;
  /** 한 걸음에 이만큼 머물면 "건너뛰기"를 보여 준다. */
  stuckMs: number;
  /** 직선을 믿는 조건: 장면 수, 폰 높이를 움직인 폭(도), 기울기(도당 세로 인상), 직선이 설명하는 정도(0~1). */
  minSamples: number; minLiftSpan: number; minSlope: number; minFit: number;
};

export const DEFAULT_SETUP_CONFIG: SetupConfig = {
  frontSamples: 8, frontMs: 800, frontYaw: 15,
  liftFirst: 18, liftSecond: 15, turn: 20, confirm: 3, stuckMs: 20000,
  // 기준 사진에서 아래에서 찍은 자리와 위에서 찍은 자리의 세로 인상은 폰 높이 50도쯤에 1.5~2쯤 벌어진다(도당 0.03~0.04).
  minSamples: 30, minLiftSpan: 20, minSlope: 0.01, minFit: 0.25,
};

export type SetupOutput = {
  /** 지금 걸음. 다 끝났으면 'done'. */
  step: SetupStep | 'done';
  /** 몇 번째 걸음인지(1부터). 끝났으면 걸음 수. */
  number: number;
  /** 이 걸음을 얼마나 했는지(0~1). */
  progress: number;
  /** 얼굴을 못 읽고 있으면 'no-face', 폰을 눕혀 들었으면 'sideways'. */
  hint: 'no-face' | 'sideways' | null;
  /** 한 걸음에 오래 머물러서 건너뛰기를 보여 줄 때. */
  stuck: boolean;
  /** 첫 위아래 걸음에서 폰을 아래로 움직였을 때. 그러면 'down' 걸음에서는 위로 올리라고 말해야 한다. */
  reversed: boolean;
  /** 끝났을 때만 들어 있다. */
  profile: SelfieProfile | null;
};

export type SelfieSetup = {
  update(observation: Observation, nowMs: number): SetupOutput;
  /** 남은 걸음을 건너뛰고 지금까지 모은 것으로 끝낸다. */
  finish(nowMs: number): SetupOutput;
  reset(): void;
};

const median = (values: readonly number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };

/**
 * 모은 값에 직선을 맞춘다(최소제곱). 고개를 돌린 장면이 없으면 perTurn은 0으로 둔다.
 * 폰을 올릴수록 세로 인상이 커져야 정상이다. 반대로 나오거나 흩어져 있으면 fitted를 false로 둔다.
 */
export function fitProfile(samples: readonly SetupSample[], madeAt: number, config: SetupConfig = DEFAULT_SETUP_CONFIG): SelfieProfile {
  const count = samples.length;
  const empty: SelfieProfile = { version: PROFILE_VERSION, base: 0, perLift: 0, perTurn: 0, fitted: false, samples: count, liftSpan: 0, turnSpan: 0, spread: 0, madeAt };
  if (count < 3) return empty;
  const lifts = samples.map((sample) => sample.lift), turns = samples.map((sample) => sample.turn), looks = samples.map((sample) => sample.look);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const ml = mean(lifts), mt = mean(turns), my = mean(looks);
  let sll = 0, stt = 0, slt = 0, sly = 0, sty = 0, syy = 0;
  for (let i = 0; i < count; i += 1) {
    const l = lifts[i]! - ml, t = turns[i]! - mt, y = looks[i]! - my;
    sll += l * l; stt += t * t; slt += l * t; sly += l * y; sty += t * y; syy += y * y;
  }
  const liftSpan = Math.max(...lifts) - Math.min(...lifts), turnSpan = Math.max(...turns) - Math.min(...turns);
  if (!(sll > 0)) return { ...empty, liftSpan, turnSpan };
  // 고개를 거의 안 돌렸으면(폭 10도 미만) 돌림은 빼고 맞춘다. 두 값이 함께 움직여 식이 풀리지 않을 때도 그렇게 한다.
  const det = sll * stt - slt * slt;
  const withTurn = turnSpan >= 10 && det > 1e-6 * sll * stt;
  const perLift = withTurn ? (sly * stt - sty * slt) / det : sly / sll;
  const perTurn = withTurn ? (sty * sll - sly * slt) / det : 0;
  const base = my - perLift * ml - perTurn * mt;
  let left = 0;
  for (let i = 0; i < count; i += 1) left += (looks[i]! - base - perLift * lifts[i]! - perTurn * turns[i]!) ** 2;
  const explained = syy > 0 ? 1 - left / syy : 0;
  const fitted = count >= config.minSamples && liftSpan >= config.minLiftSpan && perLift >= config.minSlope && explained >= config.minFit;
  // -0은 저장했다 읽으면 0이 되므로 처음부터 0으로 둔다.
  const round = (value: number) => Math.round(value * 10000) / 10000 || 0;
  return { version: PROFILE_VERSION, base: round(base), perLift: round(perLift), perTurn: round(perTurn), fitted, samples: count, liftSpan: Math.round(liftSpan), turnSpan: Math.round(turnSpan), spread: round(Math.sqrt(left / count)), madeAt };
}

/**
 * 내 얼굴에 맞춘 높이가 종류별 기본 범위에서 벗어나도 되는 폭(도): 아래로, 위로.
 * 더 벗어나야 맞는 얼굴이면 높이는 여기서 멈추고 나머지는 턱으로 맞춘다(세로 인상 안내). 그래야 "위에서 찍는 셀카"가 눈높이까지 내려오지 않는다.
 * 기준 사진을 보면 위에서 찍은 셀카는 고개를 들어 폰을 올려다본 것이 많아서, 고개를 반듯이 둔 채로 맞는 높이는 그 종류의 범위보다 낮게 나온다.
 */
const BELOW = 4, ABOVE = 8;
/** 내 얼굴에 맞춘 높이 앞뒤로 받아 주는 폭(도). */
const HALF = 4;

/**
 * 이 사람 얼굴이 그 자리의 기준 사진들처럼 찍히는 폰 높이. 직선을 못 믿거나, 그 자리에 세로 인상 기준이 없거나, 높이를 따지지 않는 자리면 null.
 * 자리의 세로 인상 가운데값과 고개 돌림 가운데값을 직선에 넣어 거꾸로 푼다.
 */
export function personalHeight(profile: SelfieProfile | null, spot: SelfieSpot): Range | null {
  const usual = KIND_LIFT[spot.kind];
  if (!profile?.fitted || !usual || !spot.look || !(profile.perLift > 0)) return null;
  const wanted = (spot.look[1] - profile.base - profile.perTurn * Math.abs(spot.yaw[1])) / profile.perLift;
  const lift = Math.max(usual[0] - BELOW, Math.min(usual[2] + ABOVE, wanted));
  return [Math.round(lift - HALF), Math.round(lift), Math.round(lift + HALF)];
}

/** 표의 자리마다 내 얼굴에 맞춘 폰 높이를 구한다. 하나도 못 구하면 null. */
export function personalHeights(table: SelfieTable, profile: SelfieProfile | null): SelfieHeights | null {
  const heights: SelfieHeights = {};
  for (const spot of table.spots) { const height = personalHeight(profile, spot); if (height) heights[spot.id] = height; }
  return Object.keys(heights).length ? heights : null;
}

/**
 * 끝난 뒤 한 줄로 알려 줄 것. 사진이 가장 많은 자리에서, 내 얼굴에 맞춘 높이가 보통(종류별 가운데)보다 4도 넘게 높으면 'higher', 낮으면 'lower',
 * 비슷하면 'usual', 직선을 못 믿으면 'unfit'.
 */
export function setupSummary(table: SelfieTable, profile: SelfieProfile | null): 'higher' | 'lower' | 'usual' | 'unfit' {
  const main = [...table.spots].sort((a, b) => b.count - a.count).find((spot) => personalHeight(profile, spot));
  const height = main ? personalHeight(profile, main) : null;
  if (!main || !height) return 'unfit';
  const usual = KIND_LIFT[main.kind]![1];
  return height[1] - usual > HALF ? 'higher' : usual - height[1] > HALF ? 'lower' : 'usual';
}

/** 저장해 둔 기록이 지금 형식과 맞는지 본다. 아니면 null(다시 알려 달라고 한다). */
export function parseProfile(raw: unknown): SelfieProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<SelfieProfile>;
  const numbers = [value.base, value.perLift, value.perTurn, value.samples, value.liftSpan, value.turnSpan, value.spread, value.madeAt];
  if (value.version !== PROFILE_VERSION || typeof value.fitted !== 'boolean' || !numbers.every((item) => typeof item === 'number' && Number.isFinite(item))) return null;
  return { version: PROFILE_VERSION, base: value.base!, perLift: value.perLift!, perTurn: value.perTurn!, fitted: value.fitted, samples: value.samples!, liftSpan: value.liftSpan!, turnSpan: value.turnSpan!, spread: value.spread!, madeAt: value.madeAt! };
}

/** 내 얼굴 알려 주기 한 번. table은 세로 인상 눈금을 읽는 데만 쓴다. */
export function createSelfieSetup(table: SelfieTable, config: SetupConfig = DEFAULT_SETUP_CONFIG): SelfieSetup {
  let index = 0;
  let samples: SetupSample[] = [];
  let front: { lift: number; yaw: number }[] = [];
  let frontSinceMs: number | null = null;
  let origin: { lift: number; yaw: number } | null = null;
  /** 첫 위아래 걸음과 첫 양옆 걸음에서 움직인 쪽(+1 또는 -1). */
  let liftSide = 0, turnSide = 0;
  let beyond = 0, progress = 0;
  let stepSinceMs: number | null = null;
  let done: SelfieProfile | null = null;

  function reset() {
    index = 0; samples = []; front = []; frontSinceMs = null; origin = null; liftSide = 0; turnSide = 0; beyond = 0; progress = 0; stepSinceMs = null; done = null;
  }
  const next = (nowMs: number) => { index += 1; beyond = 0; progress = 0; stepSinceMs = nowMs; };
  const output = (nowMs: number, hint: SetupOutput['hint']): SetupOutput => done
    ? { step: 'done', number: SETUP_STEPS.length, progress: 1, hint: null, stuck: false, reversed: false, profile: done }
    : { step: SETUP_STEPS[index]!, number: index + 1, progress: Math.max(0, Math.min(1, progress)), hint, stuck: stepSinceMs != null && nowMs - stepSinceMs >= config.stuckMs, reversed: liftSide < 0, profile: null };

  function finish(nowMs: number): SetupOutput {
    if (!done) done = fitProfile(samples, nowMs, config);
    return output(nowMs, null);
  }

  function update(observation: Observation, nowMs: number): SetupOutput {
    if (done) return output(nowMs, null);
    if (stepSinceMs == null) stepSinceMs = nowMs;
    if (heldSideways(observation)) return output(nowMs, 'sideways');
    const now = readSelfie(observation, table.look ?? null);
    // 폰 높이나 세로 인상을 못 읽는 장면(얼굴이 가려졌거나 많이 돌아간 장면)은 모으지 않는다. 걸음은 고개 돌림만으로도 넘어갈 수 있게 따로 본다.
    if (!now) return output(nowMs, 'no-face');
    const step = SETUP_STEPS[index]!;

    if (step === 'front') {
      if (now.lift == null || now.look == null || Math.abs(now.yaw) > config.frontYaw) { front = []; frontSinceMs = null; progress = 0; return output(nowMs, now.look == null || now.lift == null ? 'no-face' : null); }
      if (frontSinceMs == null) frontSinceMs = nowMs;
      front.push({ lift: now.lift, yaw: now.yaw });
      samples.push({ lift: now.lift, turn: 0, look: now.look });
      progress = Math.min(front.length / config.frontSamples, (nowMs - frontSinceMs) / config.frontMs);
      if (progress >= 1) { origin = { lift: median(front.map((item) => item.lift)), yaw: median(front.map((item) => item.yaw)) }; next(nowMs); }
      return output(nowMs, null);
    }

    const turn = Math.abs(now.yaw - origin!.yaw);
    if (now.lift != null && now.look != null) samples.push({ lift: now.lift, turn, look: now.look });

    if (step === 'up' || step === 'down') {
      if (now.lift == null) return output(nowMs, 'no-face');
      const moved = now.lift - origin!.lift;
      // 첫 걸음은 어느 쪽이든 받아 주고, 다음 걸음은 그 반대쪽만 본다.
      const along = step === 'up' ? Math.abs(moved) : -liftSide * moved, need = step === 'up' ? config.liftFirst : config.liftSecond;
      progress = Math.max(progress, along / need);
      beyond = along >= need ? beyond + 1 : 0;
      if (beyond >= config.confirm) { if (step === 'up') liftSide = Math.sign(moved) || 1; next(nowMs); }
      return output(nowMs, null);
    }

    const turned = now.yaw - origin!.yaw;
    const along = step === 'turn' ? Math.abs(turned) : -turnSide * turned;
    progress = Math.max(progress, along / config.turn);
    beyond = along >= config.turn ? beyond + 1 : 0;
    if (beyond >= config.confirm) {
      if (step === 'turn') { turnSide = Math.sign(turned) || 1; next(nowMs); }
      else return finish(nowMs);
    }
    return output(nowMs, null);
  }

  return { update, finish, reset };
}
