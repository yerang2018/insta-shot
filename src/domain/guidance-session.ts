import {
  chooseInstruction,
  DEFAULT_GUIDANCE_CONFIG,
  matchPercent,
  measure,
  poseStrength,
  type Choice,
  type GuidanceConfig,
  type InstructionId,
  type Measurement,
  type ScaleBasis,
  type Strength,
} from './guidance.ts';
import type { ReferenceLens } from './lens.ts';
import type { Observation } from './observation.ts';
import { phraseFor, phraseForGuidance } from './phrases.ts';
import { worstLimb, type LimbFocus } from './pose-limbs.ts';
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
  /**
   * 움직이라던 안내가 다 맞아 들어가면 이 시간만 확인하고 바로 거둔다. 시작은 천천히, 멈춤은 빠르게.
   * 늦게 거두면 찍는 사람이 그사이 지나쳐 걸어가서 "앞으로"와 "뒤로"가 번갈아 나온다.
   */
  releaseDelayMs: number;
  /** "지금 찍어요"가 이 시간만큼 유지돼야 초록불을 켠다. */
  readyDelayMs: number;
  /** 사람을 잠깐 놓쳐도 이 시간 동안은 직전 안내를 그대로 둔다. */
  lostGraceMs: number;
};

/**
 * 포즈 안내에서 부위 이름을 바꾸는 기준(도).
 * 말하고 있던 부위는 차이가 KEEP 아래로 줄어야 "고쳐졌다"로 보고,
 * 새 부위는 차이가 NAME 이상일 때만 말한다. 둘 사이에 틈을 둬서 부위 이름이 왔다 갔다 하지 않게 한다.
 */
const FOCUS_KEEP_DEGREES = 18;
const FOCUS_NAME_DEGREES = 20;

/** 장면이 이만큼 끊기면 같은 촬영이 이어진다고 보지 않는다. */
const FRAME_GAP_MS = 1500;

/**
 * 구도와 포즈가 다 맞았는데 "초점이 흐려요"가 이만큼 이어지면 더는 초록불을 막지 않는다.
 * 어두운 저녁에는 눌러서 초점을 맞춰도 흐림 값이 합격선을 못 넘을 수 있다. 구도가 다시 틀어지면 처음부터 다시 본다.
 */
const REFOCUS_GIVE_UP_MS = 5000;

/** "앉아 주세요"를 이만큼 말해도 그대로면, 이미 앉아 있는데 선 것처럼 읽히는 것일 수 있다. 그때는 그만 말하고 나머지를 맞춘다. */
const POSTURE_GIVE_UP_MS = 10000;

/**
 * 관절이 잠깐 흐려져 사람 틀로만 잴 수 있을 때, 이 시간까지는 관절로 잰 직전 크기를 그대로 믿는다.
 * 사람 틀은 모자나 가방까지 들어가서, 바로 갈아타면 초록불이 잠깐씩 잘못 켜진다.
 */
const JOINT_SIZE_HOLD_MS = 1000;
const JOINT_BASES: ScaleBasis[] = ['segments', 'torso'];

export const DEFAULT_SESSION_TIMING: SessionTiming = {
  smoothingMs: 250,
  switchDelayMs: 350,
  releaseDelayMs: 150,
  readyDelayMs: 700,
  lostGraceMs: 600,
};

export type GuidanceOutput = {
  instruction: InstructionId;
  strength: Strength;
  /** 화면에 띄울 한 줄. */
  phrase: string;
  /**
   * 포즈 안내가 가리키는 부위. 화면에서 그 팔다리를 다른 색으로 그릴 때 쓴다.
   * 포즈 안내가 아니거나 어느 부위인지 말할 수 없으면 null.
   */
  poseFocus: LimbFocus | null;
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

/** 움직임 안내가 고치는 방향. 움직임 안내가 아니면 null. */
const MOVES: Partial<Record<InstructionId, 'distance' | 'side' | 'height' | 'phone'>> = {
  'move-closer': 'distance', 'move-back': 'distance', 'pan-camera-left': 'side', 'pan-camera-right': 'side',
  'lower-phone': 'phone', 'tilt-camera-up': 'height', 'tilt-camera-down': 'height', 'feet-cut': 'height', 'head-cut': 'height',
};

type CropGoal = NonNullable<Extract<Measurement, { status: 'measured' }>['cropGoal']>;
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
  let lastJointSizeMs: number | null = null;
  let displayed: Choice | null = null;
  let displayedSinceMs = 0;
  let candidate: InstructionId | null = null;
  let candidateSinceMs = 0;
  let focus: LimbFocus | null = null;
  /** "초점이 흐려요"가 이어지기 시작한 때. */
  let refocusSinceMs: number | null = null;
  /** 초점 확인을 이번 구도에서는 그만두었는지. */
  let focusWaived = false;
  /** "앉아 주세요"를 말하기 시작한 때와, 이 사람에게는 그만 말하기로 했는지. */
  let postureSinceMs: number | null = null;
  let postureWaived = false;
  let focusCandidate: string | null = null;
  let focusCandidateSinceMs = 0;
  /** "조금 더"라고 말하기 시작했으면 같은 부위에서는 "더"로 돌아가지 않는다. 문장이 왔다 갔다 하지 않게 한다. */
  let focusStrength: Strength = 'large';
  /** 거리 안내를 하는 동안 한 번 말한 "발끝까지 나오게"는 그 안내가 끝날 때까지 그대로 둔다. */
  let cropGoal: CropGoal | null = null;
  let lens: ReferenceLens | null = null;
  let lastOutput: GuidanceOutput | null = null;
  /** 너무 가까워서 사람을 놓쳤는지. 얼굴과 어깨만 꽉 차면 눈이 사람을 못 찾는다. 그때는 "안 보여요" 대신 "뒤로"라고 한다. */
  let lostTooClose = false;

  function reset() {
    lostTooClose = false;
    smoothed = null;
    lastUpdateMs = null;
    lastSeenMs = null;
    lastJointSizeMs = null;
    displayed = null;
    displayedSinceMs = 0;
    candidate = null;
    candidateSinceMs = 0;
    focus = null;
    focusCandidate = null;
    focusCandidateSinceMs = 0;
    refocusSinceMs = null;
    focusWaived = false;
    postureSinceMs = null;
    postureWaived = false;
    cropGoal = null;
    lastOutput = null;
  }

  const focusKey = (item: LimbFocus) => `${item.limb}|${item.adjustment}|${item.screenSide ?? ''}`;

  /**
   * 포즈 안내 중에 어느 부위를 말할지 정한다.
   * 가장 많이 다른 부위는 장면마다 바뀔 수 있어서, 말하던 부위가 고쳐질 때까지는 그 부위를 계속 말한다.
   */
  function updateFocus(measured: Measured, nowMs: number): void {
    if (displayed?.instruction !== 'adjust-pose') {
      focus = null;
      focusCandidate = null;
      return;
    }
    const current = focus;
    const same = current == null ? undefined : measured.poseLimbs.find((item) => item.limb === current.limb);
    const worst = measured.poseFocus;
    const wanted = same != null && same.differenceDegrees >= FOCUS_KEEP_DEGREES
      ? same
      : worst != null && worst.differenceDegrees >= FOCUS_NAME_DEGREES ? worst : null;

    // 말할 만한 부위가 없으면 하던 말을 그대로 둔다. 곧 포즈 안내 자체가 꺼진다.
    if (wanted == null) {
      focusCandidate = null;
      return;
    }
    if (current == null) {
      focus = wanted;
      focusCandidate = null;
      return;
    }
    if (focusKey(wanted) === focusKey(current)) {
      focus = wanted;
      focusCandidate = null;
      return;
    }
    if (focusCandidate !== focusKey(wanted)) {
      focusCandidate = focusKey(wanted);
      focusCandidateSinceMs = nowMs;
    }
    if (nowMs - focusCandidateSinceMs >= timing.switchDelayMs) {
      focus = wanted;
      focusCandidate = null;
    }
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
    const holdSize = JOINT_BASES.includes(previous.scaleBasis) && !JOINT_BASES.includes(raw.scaleBasis)
      && lastJointSizeMs != null && nowMs - lastJointSizeMs < JOINT_SIZE_HOLD_MS;
    // 부위마다 각도의 잔떨림을 편다. 한 장면만 튄 관절 때문에 안내가 바뀌지 않게 한다.
    const poseLimbs = raw.poseLimbs.map((item) => {
      const before = previous.poseLimbs.find((old) => old.limb === item.limb);
      return before == null ? item : { ...item, differenceDegrees: blend(before.differenceDegrees, item.differenceDegrees) };
    });
    return {
      status: 'measured',
      // 크기를 재는 기준이 바뀌면(사람 틀 ↔ 몸통) 이전 값과 섞지 않는다.
      scaleRatio: holdSize ? previous.scaleRatio : previous.scaleBasis === raw.scaleBasis ? blend(previous.scaleRatio, raw.scaleRatio) : raw.scaleRatio,
      scaleBasis: holdSize ? previous.scaleBasis : raw.scaleBasis,
      horizontalOffset: blend(previous.horizontalOffset, raw.horizontalOffset),
      // 세로 위치도 재는 기준이 바뀌면(몸통 ↔ 어깨 ↔ 코) 이전 값과 섞지 않는다.
      verticalOffset: previous.verticalBasis === raw.verticalBasis
        ? blend(previous.verticalOffset, raw.verticalOffset)
        : raw.verticalOffset,
      verticalBasis: raw.verticalBasis,
      rollOffset: blendOptional(previous.rollOffset, raw.rollOffset),
      pitchExcess: blendOptional(previous.pitchExcess, raw.pitchExcess),
      blur: blendOptional(previous.blur, raw.blur),
      poseScore: blendOptional(previous.poseScore, raw.poseScore),
      poseFocus: worstLimb(poseLimbs),
      poseLimbs,
      crop: raw.crop,
      cropGoal: raw.cropGoal,
      footRoom: blendOptional(previous.footRoom, raw.footRoom),
      headRoom: blendOptional(previous.headRoom, raw.headRoom),
      lens: raw.lens,
      postureGoal: raw.postureGoal,
    };
  }

  function update(observation: Observation, nowMs: number): GuidanceOutput {
    // 앱을 내렸다가 돌아온 경우처럼 장면이 한동안 끊겼으면, 옛 초록불을 이어 가지 않고 처음부터 다시 본다.
    if (lastUpdateMs != null && nowMs - lastUpdateMs > FRAME_GAP_MS) reset();
    const raw = measure(recipe, observation, config);

    if (raw.status === 'no-person') {
      const withinGrace = lastSeenMs != null && nowMs - lastSeenMs < timing.lostGraceMs;
      if (withinGrace && lastOutput != null && lastOutput.instruction !== 'no-person' && lastOutput.instruction !== 'move-back') return lastOutput;
      if (smoothed?.status === 'measured') lostTooClose = smoothed.scaleRatio > 1 + config.scaleTolerance;
      const lost: Choice = lostTooClose ? { instruction: 'move-back', strength: 'large' } : { instruction: 'no-person', strength: 'small' };
      if (displayed?.instruction !== lost.instruction) displayedSinceMs = nowMs;
      displayed = lost;
      smoothed = null;
      candidate = null;
      focus = null;
      focusCandidate = null;
      lastUpdateMs = nowMs;
      lastOutput = {
        ...displayed,
        phrase: phraseFor(lost.instruction, lost.strength),
        poseFocus: null,
        ready: false,
        matchPercent: null,
        measurement: raw,
      };
      return lastOutput;
    }

    lastSeenMs = nowMs;
    lostTooClose = false;
    if (JOINT_BASES.includes(raw.scaleBasis)) lastJointSizeMs = nowMs;
    smoothed = smooth(raw, nowMs);
    lastUpdateMs = nowMs;

    if (smoothed.postureGoal == null) postureSinceMs = null;
    else {
      postureSinceMs ??= nowMs;
      if (nowMs - postureSinceMs >= POSTURE_GIVE_UP_MS) postureWaived = true;
      if (postureWaived) smoothed = { ...smoothed, postureGoal: null };
    }
    let chosen = chooseInstruction(smoothed, config, displayed?.instruction ?? null);
    if (chosen.instruction === 'refocus') {
      refocusSinceMs ??= nowMs;
      if (focusWaived || nowMs - refocusSinceMs >= REFOCUS_GIVE_UP_MS) {
        focusWaived = true;
        chosen = chooseInstruction({ ...smoothed, blur: null }, config, displayed?.instruction ?? null);
      }
    } else {
      refocusSinceMs = null;
      if (chosen.instruction !== 'hold') focusWaived = false;
    }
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
      const doneMoving = MOVES[displayed.instruction] != null && MOVES[displayed.instruction] !== MOVES[chosen.instruction];
      if (nowMs - candidateSinceMs >= (doneMoving ? timing.releaseDelayMs : timing.switchDelayMs)) {
        displayed = chosen;
        displayedSinceMs = nowMs;
        candidate = null;
      }
    }

    const spokenBefore = focus == null ? null : focusKey(focus);
    updateFocus(smoothed, nowMs);
    if (focus == null || focusKey(focus) !== spokenBefore || focusStrength === 'large') focusStrength = poseStrength(focus);

    const goalFits = (goal: CropGoal | null) => goal != null && displayed?.instruction === (goal.wider ? 'move-back' : 'move-closer');
    if (goalFits(smoothed.cropGoal)) cropGoal = smoothed.cropGoal;
    else if (!goalFits(cropGoal)) cropGoal = null;
    if (smoothed.lens != null) lens = smoothed.lens;

    lastOutput = {
      ...displayed,
      phrase: phraseForGuidance(displayed.instruction, displayed.instruction === 'adjust-pose' ? focusStrength : displayed.strength, { poseFocus: focus, cropGoal, lens, recommended: recipe.source === 'curated' }),
      poseFocus: focus,
      // 거리를 잴 자가 하나도 없으면 맞았는지 알 수 없으니 초록불을 켜지 않는다.
      // 다른 안내로 바뀌려는 참이면 새로 켜지 않는다. 이미 켜진 초록불은 안내가 정말 바뀔 때까지 둔다.
      ready: displayed.instruction === 'hold' && smoothed.scaleBasis !== 'unknown' && nowMs - displayedSinceMs >= timing.readyDelayMs
        && (candidate == null || lastOutput?.ready === true),
      matchPercent: matchPercent(smoothed, config),
      measurement: smoothed,
    };
    return lastOutput;
  }

  return { update, reset };
}
