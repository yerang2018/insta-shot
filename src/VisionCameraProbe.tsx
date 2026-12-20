import React, { useCallback, useMemo, useState } from 'react';
import { Camera, useCameraDevice, useCameraPermission, useFrameOutput } from 'react-native-vision-camera';
import type { Frame } from 'react-native-vision-camera';
import { scheduleOnRN } from 'react-native-worklets';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Observation } from './domain/observation';
import { observationFromValues } from './domain/observation-values';
import { getPoseDetector } from './services/pose';
import ObservationMarks from './ObservationMarks';
import { MIN_LANDMARK_CONFIDENCE } from './domain/recipe';

export default function VisionCameraProbe({ onClose }: { onClose: () => void }) {
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const poseDetector = useMemo(() => getPoseDetector(), []);
  const [pose, setPose] = useState<Observation | null>(null);
  const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
  const [error, setError] = useState<string | null>(null);

  const reportPose = useCallback((values: number[]) => {
    setPose(observationFromValues(values));
    setError(null);
  }, []);
  const reportError = useCallback((message: string) => {
    setPose(null);
    setError(message);
  }, []);
  const onFrame = useCallback((frame: Frame) => {
    'worklet';
    try {
      if (poseDetector == null) return;
      const values = poseDetector.detectPose(frame);
      if (values.length > 0) {
        scheduleOnRN(reportPose, values);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      scheduleOnRN(reportError, message);
    } finally {
      frame.dispose();
    }
  }, [poseDetector, reportError, reportPose]);
  const frameOutput = useFrameOutput({
    onFrame,
    onFrameDropped: () => {},
    pixelFormat: 'yuv',
    enablePhysicalBufferRotation: true,
  });

  const seen = pose ? Object.values(pose.landmarks).filter((point) => point.confidence >= MIN_LANDMARK_CONFIDENCE).length : 0;
  // 카메라 장면은 화면을 꽉 채우고 남는 쪽은 잘린다.
  const aspect = pose?.frameAspect ?? 0.75;
  const renderedWidth = Math.max(previewSize.width, previewSize.height * aspect);
  const renderedHeight = renderedWidth / aspect;

  return <View style={styles.root} onLayout={(event) => {
    const { width, height } = event.nativeEvent.layout;
    setPreviewSize({ width, height });
  }}>
    {hasPermission && device
      ? <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={[frameOutput]} />
      : <View style={styles.message}>
        <Text style={styles.status}>{!hasPermission ? '카메라 권한이 필요해요.' : '사용할 카메라를 찾지 못했어요.'}</Text>
        {!hasPermission && canRequestPermission && <Pressable onPress={() => { void requestPermission(); }} style={styles.button}>
          <Text style={styles.buttonText}>권한 허용하기</Text>
        </Pressable>}
      </View>}
    {pose && <View pointerEvents="none" style={{ position: 'absolute', width: renderedWidth, height: renderedHeight, left: (previewSize.width - renderedWidth) / 2, top: (previewSize.height - renderedHeight) / 2 }}>
      <ObservationMarks observation={pose} width={renderedWidth} height={renderedHeight} />
    </View>}
    <View style={styles.panel}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
        <Text style={styles.buttonText}>테스트 닫기</Text>
      </Pressable>
      <Text style={styles.status}>
        {error
          ? `포즈 분석 오류: ${error}`
          : pose
            ? pose.person ? `사람 감지 · 관절 ${seen}/13개` : '사람을 찾지 못했어요 · 화면에 사람이 잘 보이게 해 주세요'
            : Platform.OS === 'ios'
              ? '온디바이스 포즈 모델을 준비하고 있어요.'
              : '포즈 분석은 현재 iPhone 테스트만 지원해요.'}
      </Text>
      <Text style={styles.note}>노란 테두리=사람 감지 · 초록 점=관절. 기기 안에서만 분석하고 저장·전송하지 않아요.</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111' },
  panel: { position: 'absolute', top: 10, left: 10, right: 10, gap: 8, padding: 12, borderRadius: 10, backgroundColor: '#17201CEE' },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  status: { color: '#FFF', fontSize: 14, fontWeight: '600' },
  note: { color: '#E5EBD9', fontSize: 11 },
  button: { minHeight: 40, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#4E613B' },
  buttonText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
});
