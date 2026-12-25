import { isUsableAspect, isUsableBox, type Observation } from './observation.ts';
import { POSE_JOINTS } from './pose-comparison.ts';

/**
 * 아이폰 쪽(Swift)이 넘겨주는 숫자 줄을 관측값으로 바꾼다.
 * 순서: [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감), 흐림(0~1, 못 쟀으면 -1), 읽은 부분 x, y, 너비, 높이, 사람 밝기, 배경 밝기(0~1, 못 쟀으면 -1)]
 * 끝의 밝기 두 칸은 나중에 붙었다. 그 전 길이의 줄도 그대로 읽는다.
 * modules/pose-detector/ios/PoseReader.swift의 values와 짝이 맞아야 한다.
 */
const HEADER_LENGTH = 6;
const BLUR_INDEX = HEADER_LENGTH + POSE_JOINTS.length * 3;
export const OBSERVATION_VALUES_LENGTH = BLUR_INDEX + 1 + 4 + 2;
const OLD_VALUES_LENGTH = OBSERVATION_VALUES_LENGTH - 2;

export function observationFromValues(values: readonly number[]): Observation | null {
  if ((values.length !== OBSERVATION_VALUES_LENGTH && values.length !== OLD_VALUES_LENGTH) || !values.every(Number.isFinite)) return null;
  const [frameAspect, hasPerson, x, y, width, height] = values as number[];
  if (!isUsableAspect(frameAspect)) return null;

  const box = { x: x!, y: y!, width: width!, height: height! };
  const landmarks: Observation['landmarks'] = {};
  POSE_JOINTS.forEach((joint, index) => {
    const offset = HEADER_LENGTH + index * 3;
    const confidence = values[offset + 2]!;
    if (confidence > 0) landmarks[joint] = { x: values[offset]!, y: values[offset + 1]!, confidence };
  });
  const observation: Observation = { frameAspect, person: hasPerson === 1 && isUsableBox(box) ? box : null, landmarks };
  const blur = values[BLUR_INDEX]!;
  if (blur >= 0) observation.blur = blur;
  const [cx, cy, cw, ch, personLight, backLight] = values.slice(BLUR_INDEX + 1) as number[];
  if (personLight != null && backLight != null && personLight >= 0 && backLight >= 0) observation.light = { person: personLight, back: backLight };
  if (cw! > 0 && ch! > 0 && (cx! > 0 || cy! > 0 || cw! < 1 || ch! < 1)) observation.content = { x: cx!, y: cy!, width: cw!, height: ch! };
  return observation;
}
