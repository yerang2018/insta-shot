import { Platform } from 'react-native';
import { NitroModules } from 'react-native-nitro-modules';
import type { PoseDetector } from 'insta-shot-pose-detector';
import type { Observation } from '../domain/observation';
import { observationFromValues } from '../domain/observation-values';

let detector: PoseDetector | null | undefined;

/** 폰 안 "눈". 지금은 아이폰만 된다. */
export function getPoseDetector(): PoseDetector | null {
  if (detector === undefined) {
    detector = Platform.OS === 'ios' ? NitroModules.createHybridObject<PoseDetector>('PoseDetector') : null;
  }
  return detector;
}

/** 사진 한 장을 폰 안에서 읽는다. 사진은 폰 밖으로 나가지 않는다. */
export async function readPhoto(uri: string): Promise<Observation> {
  const eye = getPoseDetector();
  if (!eye) throw new Error('unsupported');
  const observation = observationFromValues(await eye.readPhoto(uri));
  if (!observation) throw new Error('invalid-values');
  return observation;
}
