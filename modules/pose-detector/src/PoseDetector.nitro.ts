import type { HybridObject } from 'react-native-nitro-modules';
import type { Frame } from 'react-native-vision-camera';

/**
 * 두 함수 모두 같은 모양의 숫자 줄을 돌려준다.
 * [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감), 흐림(0~1, 못 쟀으면 -1)]
 * 앱에서는 src/domain/observation-values.ts가 이것을 Observation으로 바꾼다.
 */
export interface PoseDetector extends HybridObject<{ ios: 'swift' }> {
  /** 카메라 한 장면. 1초에 약 10번만 분석하고, 건너뛴 장면은 빈 배열을 돌려준다. */
  detectPose(frame: Frame): number[];
  /** 사진 파일 한 장. 회전 정보(EXIF)를 적용한 뒤의 좌표를 돌려준다. */
  readPhoto(path: string): Promise<number[]>;
}
