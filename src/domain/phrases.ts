import type { InstructionId, Strength } from './guidance.ts';

/**
 * 안내 문장 모음.
 * 화면에 뜨는 말은 전부 여기 있다. AI가 지어내는 게 아니라 이 중에서 하나를 골라 띄운다.
 * 말투를 바꾸고 싶으면 따옴표 안의 글자만 고치면 된다. 왼쪽의 영어 이름은 건드리지 않는다.
 *
 * 방향 기준은 "찍는 사람이 보는 화면"이다.
 * 예: 사람이 화면 오른쪽에 치우쳐 있으면 카메라를 오른쪽으로 돌려야 사람이 가운데로 온다.
 */
export const PHRASES: Record<InstructionId, string> = {
  'no-person': '사람이 화면에 안 보여요',
  'move-closer': '한 걸음 앞으로',
  'move-back': '한 걸음 뒤로',
  'pan-camera-left': '카메라를 왼쪽으로 살짝',
  'pan-camera-right': '카메라를 오른쪽으로 살짝',
  'tilt-camera-up': '카메라를 위로 살짝',
  'tilt-camera-down': '카메라를 아래로 살짝',
  'level-tilted-left': '폰이 왼쪽으로 기울었어요',
  'level-tilted-right': '폰이 오른쪽으로 기울었어요',
  'adjust-pose': '포즈를 레퍼런스처럼 맞춰 달라고 해요',
  hold: '좋아요, 지금 찍어요',
};

/** 차이가 많이 날 때 대신 쓰는 문장. 없는 항목은 위의 기본 문장을 쓴다. */
export const STRONG_PHRASES: Partial<Record<InstructionId, string>> = {
  'move-closer': '훨씬 가까이 가요',
  'move-back': '훨씬 뒤로 가요',
  'pan-camera-left': '카메라를 왼쪽으로 많이',
  'pan-camera-right': '카메라를 오른쪽으로 많이',
  'tilt-camera-up': '카메라를 위로 많이',
  'tilt-camera-down': '카메라를 아래로 많이',
};

export function phraseFor(instruction: InstructionId, strength: Strength = 'small'): string {
  return (strength === 'large' ? STRONG_PHRASES[instruction] : undefined) ?? PHRASES[instruction];
}
