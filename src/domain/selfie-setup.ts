import type { Range } from './compositions.ts';
import type { Observation } from './observation.ts';
import { heldSideways, readSelfie, type SelfiePitches, type SelfieSpot, type SelfieTable } from './selfie.ts';

/**
 * 내 얼굴 알려 주기(DESIGN.md 12-3번 9, 예랑님 2026-12-26 17:32: "얼굴 측정 방식을 아이폰 페이스 ID 설정하듯이 해.
 * 전면 카메라를 켜고 얼굴을 천천히 돌리면서 전면, 측면, 위, 아래 등의 얼굴을 측정할 수 있도록 해 줘").
 * 폰은 그대로 들고, 동그란 창 안에 얼굴을 맞춘 뒤 고개를 천천히 돌려 창 둘레의 눈금을 채운다. 사진은 찍지 않는다.
 * 그동안 장면에서 읽은 숫자(얼굴의 위아래 각도, 고개 돌림, 세로 인상)만 모아서
 * "카메라가 이 사람 얼굴을 몇 도 위에서 보면 세로 인상이 얼마가 되는지"를 직선으로 맞춘다.
 * 그 직선으로 자리마다 이 얼굴에 맞는 위아래 각도를, 그 자리 기준 셀카의 각도 범위 안에서 고른다. 모은 숫자는 폰 안에만 둔다.
 * 깊이 센서는 쓰지 않는다(Face ID와 달리 일반 앞 카메라의 얼굴 점만 본다).
 */

/** 걸음: 얼굴을 원 안에 맞추기 → 고개를 돌려 원 채우기. */
export type SetupStep = 'center' | 'circle';

/** 동그란 창의 자리. x, y는 창 가운데(화면 대비 0~1), diameter는 화면 가로 대비 지름. 화면을 그릴 때도 이 값을 쓴다. */
export const SETUP_WINDOW = { x: 0.5, y: 0.41, diameter: 0.76 } as const;

/** 원 둘레를 나눈 칸 수. 0번 칸은 화면 오른쪽이고 시계 반대 방향으로 센다(3번이 위, 6번이 왼쪽, 9번이 아래). */
export const RING_SECTORS = 12;
const SECTOR_DEGREES = 360 / RING_SECTORS;

/** 고개를 더 돌려 달라고 할 쪽. 화면에 보이는 대로다(거울처럼 보이므로 내 왼쪽이 화면 왼쪽이다). */
export type SetupSide = 'up' | 'down' | 'left' | 'right';
const SIDES: SetupSide[] = ['right', 'up', 'left', 'down'];

/** 한 장면에서 모은 값. pitch는 얼굴의 위아래 각도(도, 카메라가 얼굴을 위에서 보면 +), turn은 정면에서 고개를 돌린 정도(도, 부호 없음). */
export type SetupSample = { pitch: number; turn: number; look: number };

/**
 * 기록의 판. 세로 인상을 이루는 값이나 맞추는 방식이 바뀌면 올린다. 옛 판의 기록은 읽지 않아서 얼굴을 다시 알려 주게 된다.
 * 2: 세로 인상에 얼굴의 위아래 각도가 들어갔다(2026-12-26).
 * 3: 폰 높이가 아니라 얼굴의 위아래 각도에 맞춘다(고개를 돌려 재는 방식, 2026-12-26).
 */
export const PROFILE_VERSION = 3;

/**
 * 한 사람의 얼굴 기록. 세로 인상 ≈ base + perPitch × 얼굴의 위아래 각도(도) + perTurn × 고개 돌림(도).
 * fitted가 false면 직선을 믿을 수 없어(움직인 폭이 좁거나 값이 흩어짐) 기준 셀카의 각도 범위를 그대로 쓴다.
 */
export type SelfieProfile = {
  version: typeof PROFILE_VERSION;
  base: number; perPitch: number; perTurn: number;
  fitted: boolean;
  /** 모은 장면 수, 위아래로 움직인 폭(도), 고개를 돌린 폭(도), 직선에서 벗어난 정도(세로 인상 단위). */
  samples: number; pitchSpan: number; turnSpan: number; spread: number;
  madeAt: number;
};

export type SetupConfig = {
  /** 얼굴을 원 안에 맞추고 그대로 있어야 하는 장면 수와 시간. 그동안의 고개를 정면으로 삼는다. */
  frontSamples: number; frontMs: number;
  /** 정면으로 치는 고개 돌림(도). */
  frontYaw: number;
  /** 얼굴 가운데가 창 가운데에서 벗어나도 되는 폭(화면 대비)과, 받아 주는 얼굴 크기(얼굴 틀 높이 ÷ 화면 높이). */
  reach: number; minSize: number; maxSize: number;
  /** 한 칸을 채우려면 정면에서 그쪽으로 향해야 하는 각도(도): 좌우(turn)와 위아래(nod). 대각선은 둘을 합쳐서 본다. */
  turn: number; nod: number;
  /** 그쪽을 향한 채로 이만큼 있으면 그 칸이 다 찬다. 양옆 칸은 절반 빠르기로 찬다. */
  sectorMs: number;
  /** 장면 사이가 이보다 벌어지면 이만큼만 지난 것으로 친다. */
  maxGapMs: number;
  /** 이보다 많이 돌린 장면은 얼굴 점이 어긋나기 쉬워 직선에 넣지 않는다(도). 칸은 채운다. */
  maxTurn: number;
  /** 새 칸이 이만큼 안 차면 비어 있는 쪽을 알려 준다. */
  idleMs: number;
  /** 한 걸음에 이만큼 머물면 "여기까지만"을 보여 준다. */
  stuckMs: number;
  /**
   * 직선을 믿는 조건: 장면 수, 위아래로 움직인 폭(도), 기울기(도당 세로 인상), 직선이 설명하는 정도(0~1).
   * 세로 인상에는 위아래 각도 자체가 다섯 값 중 하나로 들어 있어서, 얼굴 비율이 전혀 따라 움직이지 않아도 기울기는 0.02쯤 나온다.
   * 그보다 뚜렷이 커야 비율도 함께 움직였다고 본다.
   */
  minSamples: number; minPitchSpan: number; minSlope: number; minFit: number;
};

export const DEFAULT_SETUP_CONFIG: SetupConfig = {
  frontSamples: 5, frontMs: 800, frontYaw: 15,
  reach: 0.13, minSize: 0.2, maxSize: 0.5,
  // 가만히 있는 얼굴도 위아래 각도는 1.5도, 돌림은 2도쯤 흔들린다(맥북에서 기준 셀카를 다시 읽어 잰 값). 그 여러 배로 잡았다.
  turn: 14, nod: 10, sectorMs: 350, maxGapMs: 200, maxTurn: 30,
  idleMs: 3000, stuckMs: 20000,
  minSamples: 30, minPitchSpan: 14, minSlope: 0.03, minFit: 0.25,
};

export type SetupHint = 'no-face' | 'sideways' | 'off-center' | 'far' | 'near' | 'turned';

export type SetupOutput = {
  /** 지금 걸음. 다 끝났으면 'done'. */
  step: SetupStep | 'done';
  /** 'center'에서는 얼마나 그대로 있었는지, 'circle'에서는 원이 얼마나 찼는지(0~1). */
  progress: number;
  /** 칸마다 찬 정도(0~1). 길이는 RING_SECTORS. */
  ring: readonly number[];
  /** 지금 장면에서 걸리는 것. 얼굴을 못 읽으면 'no-face', 폰을 눕혀 들었으면 'sideways', 원 밖이면 'off-center', 멀면 'far', 가까우면 'near', 고개가 돌아가 있으면 'turned'. */
  hint: SetupHint | null;
  /** 한동안 새 칸이 안 찼을 때, 고개를 더 돌려야 하는 쪽. */
  toward: SetupSide | null;
  /** 한 걸음에 오래 머물러서 "여기까지만"을 보여 줄 때. */
  stuck: boolean;
  /** 끝났을 때만 들어 있다. */
  profile: SelfieProfile | null;
};

export type SelfieSetup = {
  update(observation: Observation, nowMs: number): SetupOutput;
  /** 남은 칸을 두고 지금까지 모은 것으로 끝낸다. */
  finish(nowMs: number): SetupOutput;
  reset(): void;
};

const median = (values: readonly number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };

/**
 * 모은 값에 직선을 맞춘다(최소제곱). 고개를 거의 안 돌렸으면 perTurn은 0으로 둔다.
 * 카메라가 얼굴을 더 위에서 볼수록 세로 인상이 커져야 정상이다. 반대로 나오거나 흩어져 있으면 fitted를 false로 둔다.
 */
export function fitProfile(samples: readonly SetupSample[], madeAt: number, config: SetupConfig = DEFAULT_SETUP_CONFIG): SelfieProfile {
  const count = samples.length;
  const empty: SelfieProfile = { version: PROFILE_VERSION, base: 0, perPitch: 0, perTurn: 0, fitted: false, samples: count, pitchSpan: 0, turnSpan: 0, spread: 0, madeAt };
  if (count < 3) return empty;
  const pitches = samples.map((sample) => sample.pitch), turns = samples.map((sample) => sample.turn), looks = samples.map((sample) => sample.look);
  const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const mp = mean(pitches), mt = mean(turns), my = mean(looks);
  let spp = 0, stt = 0, spt = 0, spy = 0, sty = 0, syy = 0;
  for (let i = 0; i < count; i += 1) {
    const p = pitches[i]! - mp, t = turns[i]! - mt, y = looks[i]! - my;
    spp += p * p; stt += t * t; spt += p * t; spy += p * y; sty += t * y; syy += y * y;
  }
  const pitchSpan = Math.max(...pitches) - Math.min(...pitches), turnSpan = Math.max(...turns) - Math.min(...turns);
  if (!(spp > 0)) return { ...empty, pitchSpan: Math.round(pitchSpan), turnSpan: Math.round(turnSpan) };
  // 고개를 거의 안 돌렸으면(폭 10도 미만) 돌림은 빼고 맞춘다. 두 값이 함께 움직여 식이 풀리지 않을 때도 그렇게 한다.
  const det = spp * stt - spt * spt;
  const withTurn = turnSpan >= 10 && det > 1e-6 * spp * stt;
  const perPitch = withTurn ? (spy * stt - sty * spt) / det : spy / spp;
  const perTurn = withTurn ? (sty * spp - spy * spt) / det : 0;
  const base = my - perPitch * mp - perTurn * mt;
  let left = 0;
  for (let i = 0; i < count; i += 1) left += (looks[i]! - base - perPitch * pitches[i]! - perTurn * turns[i]!) ** 2;
  const explained = syy > 0 ? 1 - left / syy : 0;
  const fitted = count >= config.minSamples && pitchSpan >= config.minPitchSpan && perPitch >= config.minSlope && explained >= config.minFit;
  // -0은 저장했다 읽으면 0이 되므로 처음부터 0으로 둔다.
  const round = (value: number) => Math.round(value * 10000) / 10000 || 0;
  return { version: PROFILE_VERSION, base: round(base), perPitch: round(perPitch), perTurn: round(perTurn), fitted, samples: count, pitchSpan: Math.round(pitchSpan), turnSpan: Math.round(turnSpan), spread: round(Math.sqrt(left / count)), madeAt };
}

/** 내 얼굴에 맞춘 각도 앞뒤로 받아 주는 폭(도). 그 자리 기준 셀카의 범위 밖으로는 나가지 않는다. */
const HALF = 3;

/**
 * 이 사람 얼굴이 그 자리의 기준 셀카들처럼 찍히는 얼굴의 위아래 각도. 직선을 못 믿거나, 그 자리에 세로 인상이나 각도 기준이 없으면 null.
 * 자리의 세로 인상 가운데값과 고개 돌림 가운데값을 직선에 넣어 거꾸로 푼 뒤, **그 자리 기준 셀카의 각도 범위 안으로 자른다.**
 * 기준 셀카에는 얼굴형 보정이 들어간 사진이 많아서(예랑님 2026-12-26) 세로 인상을 그대로 따라가면 실제 얼굴로는 닿지 못하는 각도가 나올 수 있다.
 * 그래서 세로 인상은 기준 셀카가 실제로 찍힌 각도 가운데 어디가 이 얼굴에 맞는지를 고르는 데만 쓴다.
 */
export function personalPitch(profile: SelfieProfile | null, spot: SelfieSpot): Range | null {
  if (!profile?.fitted || !spot.pitch || !spot.look || !(profile.perPitch > 0)) return null;
  const [small, , large] = spot.pitch;
  const wanted = (spot.look[1] - profile.base - profile.perTurn * Math.abs(spot.yaw[1])) / profile.perPitch;
  const round = (value: number) => Math.round(value * 10) / 10 || 0;
  // 반올림한 뒤에 자른다. 그래야 끝이 기준 셀카의 범위를 조금도 넘지 않는다.
  const middle = Math.max(small, Math.min(large, round(wanted)));
  return [Math.max(small, round(middle - HALF)), middle, Math.min(large, round(middle + HALF))];
}

/** 표의 자리마다 내 얼굴에 맞춘 위아래 각도를 구한다. 하나도 못 구하면 null. */
export function personalPitches(table: SelfieTable, profile: SelfieProfile | null): SelfiePitches | null {
  const pitches: SelfiePitches = {};
  for (const spot of table.spots) { const pitch = personalPitch(profile, spot); if (pitch) pitches[spot.id] = pitch; }
  return Object.keys(pitches).length ? pitches : null;
}

/** 내 각도가 기준 셀카의 가운데 각도와 이만큼(도) 넘게 다르면 다르다고 말한다. */
const SUMMARY_GAP = 2;

/**
 * 끝난 뒤 한 줄로 알려 줄 것. 사진이 가장 많은 자리에서, 내 얼굴에 맞춘 각도가 기준 셀카의 가운데보다 위에서 보는 쪽이면 'higher',
 * 아래에서 보는 쪽이면 'lower', 비슷하면 'usual', 직선을 못 믿으면 'unfit'.
 */
export function setupSummary(table: SelfieTable, profile: SelfieProfile | null): 'higher' | 'lower' | 'usual' | 'unfit' {
  const main = [...table.spots].sort((a, b) => b.count - a.count).find((spot) => personalPitch(profile, spot));
  const mine = main ? personalPitch(profile, main) : null;
  if (!main || !mine) return 'unfit';
  const usual = main.pitch![1];
  return mine[1] - usual > SUMMARY_GAP ? 'higher' : usual - mine[1] > SUMMARY_GAP ? 'lower' : 'usual';
}

/** 저장해 둔 기록이 지금 형식과 맞는지 본다. 아니면 null(다시 알려 달라고 한다). */
export function parseProfile(raw: unknown): SelfieProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<SelfieProfile>;
  const numbers = [value.base, value.perPitch, value.perTurn, value.samples, value.pitchSpan, value.turnSpan, value.spread, value.madeAt];
  if (value.version !== PROFILE_VERSION || typeof value.fitted !== 'boolean' || !numbers.every((item) => typeof item === 'number' && Number.isFinite(item))) return null;
  return { version: PROFILE_VERSION, base: value.base!, perPitch: value.perPitch!, perTurn: value.perTurn!, fitted: value.fitted, samples: value.samples!, pitchSpan: value.pitchSpan!, turnSpan: value.turnSpan!, spread: value.spread!, madeAt: value.madeAt! };
}

/** 비어 있는 칸이 가장 길게 이어진 곳의 가운데가 어느 쪽인지. 다 찼으면 null. */
export function emptySide(ring: readonly number[]): SetupSide | null {
  const count = ring.length, open = ring.map((fill) => fill < 1);
  if (!open.includes(true)) return null;
  if (!open.includes(false)) return 'up';
  let best = { start: 0, length: 0 };
  for (let start = 0; start < count; start += 1) {
    // 이어진 빈 칸은 찬 칸 바로 다음에서 시작한다.
    if (!open[start] || open[(start + count - 1) % count]) continue;
    let length = 0;
    while (length < count && open[(start + length) % count]) length += 1;
    if (length > best.length) best = { start, length };
  }
  const middle = (best.start + (best.length - 1) / 2) * (360 / count);
  return SIDES[Math.round(middle / 90) % 4]!;
}

/** 내 얼굴 알려 주기 한 번. table은 세로 인상 눈금을 읽는 데만 쓴다. */
export function createSelfieSetup(table: SelfieTable, config: SetupConfig = DEFAULT_SETUP_CONFIG): SelfieSetup {
  let step: SetupStep = 'center';
  let samples: SetupSample[] = [];
  let front: { pitch: number | null; yaw: number }[] = [];
  let frontSinceMs: number | null = null;
  /** 정면으로 삼은 고개. 위아래 각도를 한 번도 못 읽었으면 pitch는 null이다. */
  let origin: { pitch: number | null; yaw: number } | null = null;
  let ring: number[] = Array.from({ length: RING_SECTORS }, () => 0);
  let progress = 0;
  /** 바로 앞 장면도 선을 넘었는지. 한 장면만 튄 것으로는 칸을 채우지 않는다. */
  let beyond = false;
  let lastMs: number | null = null, stepSinceMs: number | null = null, filledMs = 0;
  let done: SelfieProfile | null = null;

  function reset() {
    step = 'center'; samples = []; front = []; frontSinceMs = null; origin = null; ring = Array.from({ length: RING_SECTORS }, () => 0);
    progress = 0; beyond = false; lastMs = null; stepSinceMs = null; filledMs = 0; done = null;
  }
  const output = (nowMs: number, hint: SetupHint | null): SetupOutput => done
    ? { step: 'done', progress: 1, ring: ring.map(() => 1), hint: null, toward: null, stuck: false, profile: done }
    : {
      step, progress: Math.max(0, Math.min(1, progress)), ring: [...ring], hint,
      toward: step === 'circle' && nowMs - filledMs >= config.idleMs ? emptySide(ring) : null,
      stuck: stepSinceMs != null && nowMs - stepSinceMs >= config.stuckMs, profile: null,
    };

  function finish(nowMs: number): SetupOutput {
    if (!done) done = fitProfile(samples, nowMs, config);
    return output(nowMs, null);
  }

  function update(observation: Observation, nowMs: number): SetupOutput {
    if (done) return output(nowMs, null);
    const elapsed = lastMs == null ? 0 : Math.max(0, Math.min(config.maxGapMs, nowMs - lastMs));
    lastMs = nowMs;
    if (stepSinceMs == null) stepSinceMs = nowMs;
    const now = heldSideways(observation) ? null : readSelfie(observation, table.look ?? null);
    if (!now) {
      beyond = false;
      if (step === 'center') { front = []; frontSinceMs = null; progress = 0; }
      return output(nowMs, heldSideways(observation) ? 'sideways' : 'no-face');
    }

    if (step === 'center') {
      const hint: SetupHint | null = now.faceHeight < config.minSize ? 'far' : now.faceHeight > config.maxSize ? 'near'
        : Math.abs(now.faceX - SETUP_WINDOW.x) > config.reach || Math.abs(now.faceY - SETUP_WINDOW.y) > config.reach ? 'off-center'
        : Math.abs(now.yaw) > config.frontYaw ? 'turned' : null;
      if (hint) { front = []; frontSinceMs = null; progress = 0; return output(nowMs, hint); }
      if (frontSinceMs == null) frontSinceMs = nowMs;
      front.push({ pitch: now.pitch ?? null, yaw: now.yaw });
      if (now.pitch != null && now.look != null) samples.push({ pitch: now.pitch, turn: 0, look: now.look });
      progress = Math.min(front.length / config.frontSamples, (nowMs - frontSinceMs) / config.frontMs);
      if (progress >= 1) {
        // 위아래 각도를 못 읽는 폰에서도 여기서 막히지 않게, 읽힌 장면만으로 정면을 삼는다. 하나도 없으면 좌우로만 잰다.
        const pitches = front.flatMap((item) => item.pitch == null ? [] : [item.pitch]);
        origin = { pitch: pitches.length ? median(pitches) : null, yaw: median(front.map((item) => item.yaw)) };
        step = 'circle'; progress = 0; beyond = false; stepSinceMs = nowMs; filledMs = nowMs;
      }
      return output(nowMs, null);
    }

    // 코가 화면 오른쪽을 향하면 돌림이 +, 턱을 들면 위아래 각도가 -다. 그래서 고개가 향한 쪽은 (돌림, -위아래 각도)다.
    const turned = now.yaw - origin!.yaw, lifted = now.pitch == null || origin!.pitch == null ? 0 : origin!.pitch - now.pitch;
    if (now.pitch != null && now.look != null && Math.abs(turned) <= config.maxTurn) samples.push({ pitch: now.pitch, turn: Math.abs(turned), look: now.look });
    const across = turned / config.turn, along = lifted / config.nod;
    if (Math.hypot(across, along) >= 1) {
      if (beyond && elapsed > 0) {
        const at = (Math.atan2(along, across) * 180 / Math.PI + 360) % 360, sector = Math.round(at / SECTOR_DEGREES) % RING_SECTORS;
        const add = elapsed / config.sectorMs, before = ring.reduce((sum, fill) => sum + fill, 0);
        // 딱 떨어지지 않는 덧셈 때문에 0.9999에서 멈추지 않게 한다.
        const fill = (index: number, amount: number) => { const next = ring[(index + RING_SECTORS) % RING_SECTORS]! + amount; ring[(index + RING_SECTORS) % RING_SECTORS] = next >= 0.999 ? 1 : next; };
        fill(sector, add); fill(sector + 1, add / 2); fill(sector - 1, add / 2);
        // 위아래 각도를 못 읽는 폰에서는 위아래 칸을 채울 길이 없다. 그때는 좌우로 돌린 것이 그쪽 절반을 다 채우게 해서 끝낼 수 있게 한다
        // (직선은 못 맞추므로 기준 셀카의 각도로 안내하게 된다).
        if (origin!.pitch == null) for (const away of [2, 3]) { fill(sector + away, add / 2); fill(sector - away, add / 2); }
        const total = ring.reduce((sum, value) => sum + value, 0);
        if (total > before) filledMs = nowMs;
        progress = total / RING_SECTORS;
        if (ring.every((value) => value >= 1)) return finish(nowMs);
      }
      beyond = true;
    } else beyond = false;
    return output(nowMs, null);
  }

  return { update, finish, reset };
}
