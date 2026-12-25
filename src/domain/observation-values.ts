import { isUsableAspect, isUsableBox, type Observation } from './observation.ts';
import { POSE_JOINTS } from './pose-comparison.ts';

/**
 * 아이폰 쪽(Swift)이 넘겨주는 숫자 줄을 관측값으로 바꾼다.
 * 순서: [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감), 흐림(0~1, 못 쟀으면 -1), 읽은 부분 x, y, 너비, 높이, 사람 밝기, 배경 밝기(0~1, 못 쟀으면 -1)]
 *        얼굴 있음(0/1), 얼굴 x, y, 너비, 높이, roll, yaw, pitch(도), 얼굴 품질(0~1, 못 쟀으면 -1), 뒤집힘(0/1),
 *        얼굴 밝기, 화면 전체 밝기(0~1, 못 쟀으면 -1), 얼굴 비율 있음(0/1), lower, side, wide, 세로 인상 있음(0/1), jaw, noseL, eyeMouth]
 * 밝기 두 칸, 얼굴 열 칸, 얼굴 밝기 두 칸, 얼굴 비율 네 칸, 세로 인상 네 칸은 차례로 나중에 붙었다. 그 전 길이(47, 49, 59, 61, 65)의 줄도 그대로 읽는다. 얼굴 각도의 부호는 observation.ts의 ObservedFace.
 * modules/pose-detector/ios/PoseReader.swift의 values와 짝이 맞아야 한다.
 */
const HEADER_LENGTH = 6;
const BLUR_INDEX = HEADER_LENGTH + POSE_JOINTS.length * 3;
const FACE_INDEX = BLUR_INDEX + 1 + 4 + 2;
export const OBSERVATION_VALUES_LENGTH = FACE_INDEX + 20;
/** 예전 길이: 밝기 칸이 없던 줄(47), 얼굴 칸이 없던 줄(49), 얼굴 밝기 칸이 없던 줄(59), 얼굴 비율 칸이 없던 줄(61), 세로 인상 칸이 없던 줄(65). */
const OLD_VALUES_LENGTHS = [FACE_INDEX - 2, FACE_INDEX, FACE_INDEX + 10, FACE_INDEX + 12, FACE_INDEX + 16];

export function observationFromValues(values: readonly number[]): Observation | null {
  if ((values.length !== OBSERVATION_VALUES_LENGTH && !OLD_VALUES_LENGTHS.includes(values.length)) || !values.every(Number.isFinite)) return null;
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
  if (values.length >= FACE_INDEX + 10) {
    const [hasFace, fx, fy, fw, fh, roll, yaw, pitch, quality, mirrored, faceLight, frameLight, hasShape, lower, side, wide, hasLook, jaw, noseL, eyeMouth] =
      values.slice(FACE_INDEX) as number[];
    const faceBox = { x: fx!, y: fy!, width: fw!, height: fh! };
    if (hasFace === 1 && isUsableBox(faceBox)) {
      observation.face = { box: faceBox, roll: roll!, yaw: yaw!, pitch: pitch! };
      if (quality! >= 0) observation.face.quality = quality!;
      if (faceLight != null && frameLight != null && faceLight >= 0 && frameLight >= 0) observation.face.light = { face: faceLight, frame: frameLight };
      if (hasShape === 1) {
        observation.face.shape = { lower: lower!, side: side!, wide: wide! };
        if (hasLook === 1) Object.assign(observation.face.shape, { jaw: jaw!, noseL: noseL!, eyeMouth: eyeMouth! });
      }
    }
    observation.mirrored = mirrored === 1;
  }
  return observation;
}
