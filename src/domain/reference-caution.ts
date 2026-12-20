import type { Observation } from './observation.ts';
import { confidentPoint } from './recipe.ts';

/** 읽기는 됐지만 따라 찍기 어려울 수 있는 레퍼런스에 붙이는 주의. */
export type ReferenceCaution = 'screenshot' | 'no-joints';

/** 폰 화면 캡처는 9:16보다 길쭉하다. 사진 앱에서 찍은 원본은 그보다 길지 않다. */
const SCREENSHOT_ASPECT = 0.52;
/** 이보다 적게 보이면 포즈를 비교할 수 없어서 사람 틀만으로 안내한다. */
const MIN_JOINTS = 4;

/**
 * 사람은 찾았지만 조심해야 하는 레퍼런스인지 본다. 가장 급한 것 하나만 돌려준다.
 * 2026-12-20 아이폰 시험에서 초록불이 안 켜진 레퍼런스 세 장이 모두 여기에 걸렸다
 * (블로그 화면 캡처, 얼굴이 가려진 영상 캡처, 얼굴만 큰 셀카).
 * 여러 사람이 한 틀로 합쳐진 경우는 사람 수를 알아야 해서 여기서는 못 잡는다.
 */
export function referenceCaution(observation: Observation): ReferenceCaution | null {
  if (observation.frameAspect > 0 && observation.frameAspect < SCREENSHOT_ASPECT) return 'screenshot';
  const joints = Object.values(observation.landmarks).filter((point) => confidentPoint(point)).length;
  if (joints < MIN_JOINTS) return 'no-joints';
  return null;
}
