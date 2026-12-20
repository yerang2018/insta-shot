import { isUsableAspect, isUsableBox, type Observation } from './observation.ts';
import { POSE_JOINTS } from './pose-comparison.ts';

/**
 * 아이폰 쪽(Swift)이 넘겨주는 숫자 줄을 관측값으로 바꾼다.
 * 순서: [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감), 흐림(0~1, 못 쟀으면 -1)]
 * modules/pose-detector/ios/PoseReader.swift의 values와 짝이 맞아야 한다.
 */
const HEADER_LENGTH = 6;
export const OBSERVATION_VALUES_LENGTH = HEADER_LENGTH + POSE_JOINTS.length * 3 + 1;

export function observationFromValues(values: readonly number[]): Observation | null {
  if (values.length !== OBSERVATION_VALUES_LENGTH || !values.every(Number.isFinite)) return null;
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
  const blur = values[OBSERVATION_VALUES_LENGTH - 1]!;
  if (blur >= 0) observation.blur = blur;
  return observation;
}
