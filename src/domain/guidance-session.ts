import {
  chooseInstruction,
  DEFAULT_GUIDANCE_CONFIG,
  matchPercent,
  measure,
  type Choice,
  type GuidanceConfig,
  type InstructionId,
  type Measurement,
  type Strength,
} from './guidance.ts';
import type { Observation } from './observation.ts';
import { phraseFor } from './phrases.ts';
import type { Recipe } from './recipe.ts';

/**
 * 완충 시간 모음. 안내가 정신없이 깜빡거리지 않게 하는 장치다.
 * AI의 눈은 가끔 한두 장면씩 틀리기 때문에, 잠깐 튄 값에는 반응하지 않고 계속 이어질 때만 반응한다.
 */
export type SessionTiming = {
  /** 숫자의 잔떨림을 고르게 펴는 시간(밀리초). 클수록 부드럽지만 반응이 느려진다. */
  smoothingMs: number;
  /** 새 안내가 이 시간만큼 계속 이어져야 화면의 안내를 바꾼다. */
  switchDelayMs: number;
  /** "지금 찍어요"가 이 시간만큼 유지돼야 초록불을 켠다. */
  readyDelayMs: number;
  /** 사람을 잠깐 놓쳐도 이 시간 동안은 직전 안내를 그대로 둔다. */
  lostGraceMs: number;
};

export const DEFAULT_SESSION_TIMING: SessionTiming = {
  smoothingMs: 250,
  switchDelayMs: 350,
  readyDelayMs: 700,
  lostGraceMs: 600,
};

export type GuidanceOutput = {
  instruction: InstructionId;
  strength: Strength;
  /** 화면에 띄울 한 줄. */
  phrase: string;
  /** 초록불. true면 찍어도 좋다. */
  ready: boolean;
  /** 일치도(0~100). 사람이 안 보이면 null. */
  matchPercent: number | null;
  /** 떨림을 고르게 편 뒤의 측정값. 개발용 화면에서 확인할 때 쓴다. */
  measurement: Measurement;
};

export type GuidanceSession = {
  /** 카메라 한 장면이 들어올 때마다 부른다. nowMs는 그 장면의 시각(밀리초). */
  update(observation: Observation, nowMs: number): GuidanceOutput;
  reset(): void;
};

type Measured = Extract<Measurement, { status: 'measured' }>;

/** 촬영 한 번 동안 이어지는 안내. 레시피 하나당 하나를 만든다. */
export function createGuidanceSession(
  recipe: Recipe,
  config: GuidanceConfig = DEFAULT_GUIDANCE_CONFIG,
  timing: SessionTiming = DEFAULT_SESSION_TIMING,
): GuidanceSession {
  let smoothed: Measured | null = null;
  let lastUpdateMs: number | null = null;
  let lastSeenMs: number | null = null;
  let displayed: Choice | null = null;
  let displayedSinceMs = 0;
  let candidate: InstructionId | null = null;
  let candidateSinceMs = 0;
  let lastOutput: GuidanceOutput | null = null;

  function reset() {
    smoothed = null;
    lastUpdateMs = null;
    lastSeenMs = null;
    displayed = null;
    displayedSinceMs = 0;
    candidate = null;
    candidateSinceMs = 0;
    lastOutput = null;
  }

  function smooth(raw: Measured, nowMs: number): Measured {
    const previous = smoothed;
    if (previous == null || lastUpdateMs == null || timing.smoothingMs <= 0) return raw;
    const elapsed = Math.max(0, nowMs - lastUpdateMs);
    const weight = 1 - Math.exp(-elapsed / timing.smoothingMs);
    const blend = (before: number, after: number) => before + weight * (after - before);
    const blendOptional = (before: number | null, after: number | null) => (
      after == null ? null : before == null ? after : blend(before, after)
    );
    return {
      status: 'measured',
      // 크기를 재는 기준이 바뀌면(사람 틀 ↔ 몸통) 이전 값과 섞지 않는다.
      scaleRatio: previous.scaleBasis === raw.scaleBasis ? blend(previous.scaleRatio, raw.scaleRatio) : raw.scaleRatio,
      scaleBasis: raw.scaleBasis,
      horizontalOffset: blend(previous.horizontalOffset, raw.horizontalOffset),
      verticalOffset: blend(previous.verticalOffset, raw.verticalOffset),
      rollOffset: blendOptional(previous.rollOffset, raw.rollOffset),
      poseScore: blendOptional(previous.poseScore, raw.poseScore),
      poseFocus: raw.poseFocus,
      crop: raw.crop,
    };
  }

  function update(observation: Observation, nowMs: number): GuidanceOutput {
    const raw = measure(recipe, observation, config);

    if (raw.status === 'no-person') {
      const withinGrace = lastSeenMs != null && nowMs - lastSeenMs < timing.lostGraceMs;
      if (withinGrace && lastOutput != null && lastOutput.instruction !== 'no-person') return lastOutput;
      if (displayed?.instruction !== 'no-person') displayedSinceMs = nowMs;
      displayed = { instruction: 'no-person', strength: 'small' };
      smoothed = null;
      candidate = null;
      lastUpdateMs = nowMs;
      lastOutput = {
        ...displayed,
        phrase: phraseFor('no-person'),
        ready: false,
        matchPercent: null,
        measurement: raw,
      };
      return lastOutput;
    }

    lastSeenMs = nowMs;
    smoothed = smooth(raw, nowMs);
    lastUpdateMs = nowMs;

    const chosen = chooseInstruction(smoothed, config, displayed?.instruction ?? null);
    if (displayed == null || displayed.instruction === 'no-person') {
      // 처음이거나 사람이 다시 나타났을 때는 기다리지 않고 바로 보여 준다.
      displayed = chosen;
      displayedSinceMs = nowMs;
      candidate = null;
    } else if (chosen.instruction === displayed.instruction) {
      // 같은 안내가 이어지는 동안에는 "많이"에서 "살짝"으로만 바뀐다. 문장이 왔다 갔다 하지 않게 한다.
      if (displayed.strength === 'large' && chosen.strength === 'small') displayed = chosen;
      candidate = null;
    } else {
      if (candidate !== chosen.instruction) {
        candidate = chosen.instruction;
        candidateSinceMs = nowMs;
      }
      if (nowMs - candidateSinceMs >= timing.switchDelayMs) {
        displayed = chosen;
        displayedSinceMs = nowMs;
        candidate = null;
      }
    }

    lastOutput = {
      ...displayed,
      phrase: phraseFor(displayed.instruction, displayed.strength),
      ready: displayed.instruction === 'hold' && nowMs - displayedSinceMs >= timing.readyDelayMs,
      matchPercent: matchPercent(smoothed, config),
      measurement: smoothed,
    };
    return lastOutput;
  }

  return { update, reset };
}
