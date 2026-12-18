import React, { useCallback, useMemo, useState } from 'react';
import { NitroModules } from 'react-native-nitro-modules';
import { Camera, useCameraDevice, useCameraPermission, useFrameOutput } from 'react-native-vision-camera';
import type { Frame } from 'react-native-vision-camera';
import type { PoseDetector } from 'insta-shot-pose-detector';
import { scheduleOnRN } from 'react-native-worklets';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

const JOINT_NAMES = [
  '코',
  '왼쪽 어깨',
  '오른쪽 어깨',
  '왼쪽 팔꿈치',
  '오른쪽 팔꿈치',
  '왼쪽 손목',
  '오른쪽 손목',
  '왼쪽 골반',
  '오른쪽 골반',
  '왼쪽 무릎',
  '오른쪽 무릎',
  '왼쪽 발목',
  '오른쪽 발목',
];

type FrameInfo = {
  width: number;
  height: number;
};

type PoseData = {
  values: number[];
  width: number;
  height: number;
};

export default function VisionCameraProbe({ onClose }: { onClose: () => void }) {
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const poseDetector = useMemo(
    () => Platform.OS === 'ios' ? NitroModules.createHybridObject<PoseDetector>('PoseDetector') : null,
    [],
  );
  const [frameInfo, setFrameInfo] = useState<FrameInfo | null>(null);
  const [pose, setPose] = useState<PoseData | null>(null);
  const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
  const [error, setError] = useState<string | null>(null);

  const reportPose = useCallback((values: number[], width: number, height: number) => {
    setFrameInfo((current) => current ?? { width, height });
    setPose({ values, width, height });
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
        scheduleOnRN(reportPose, values, frame.width, frame.height);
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
    pixelFormat: 'yuv',
    enablePhysicalBufferRotation: true,
  });

  const hasPerson = pose != null && pose.values[0] >= 1;
  const hasPose = pose != null && pose.values[0] === 2;
  const visibleJoints = pose && hasPose
    ? JOINT_NAMES.flatMap((name, index) => {
      const offset = index * 3 + 5;
      const x = pose.values[offset];
      const y = pose.values[offset + 1];
      const confidence = pose.values[offset + 2];
      return x != null && y != null && confidence != null && confidence >= 0.35
        ? [{ name, x, y, confidence }]
        : [];
    })
    : [];
  const scale = pose && previewSize.width > 0 && previewSize.height > 0
    ? Math.max(previewSize.width / pose.width, previewSize.height / pose.height)
    : 0;
  const renderedWidth = pose ? pose.width * scale : 0;
  const renderedHeight = pose ? pose.height * scale : 0;
  const cropX = (renderedWidth - previewSize.width) / 2;
  const cropY = (renderedHeight - previewSize.height) / 2;
  const personBox = hasPerson && pose
    ? {
      left: pose.values[1] * renderedWidth - cropX,
      top: pose.values[2] * renderedHeight - cropY,
      width: pose.values[3] * renderedWidth,
      height: pose.values[4] * renderedHeight,
    }
    : null;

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
    {personBox && <View pointerEvents="none" style={[styles.personBox, personBox]} />}
    {visibleJoints.map((joint) => (
      <View
        key={joint.name}
        style={[
          styles.joint,
          {
            left: (joint.x * renderedWidth) - (renderedWidth - previewSize.width) / 2 - 5,
            top: (joint.y * renderedHeight) - (renderedHeight - previewSize.height) / 2 - 5,
          },
        ]}
      />
    ))}
    <View style={styles.panel}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
        <Text style={styles.buttonText}>테스트 닫기</Text>
      </Pressable>
      <Text style={styles.status}>
        {error
          ? `포즈 분석 오류: ${error}`
          : pose?.values.length === 44
              ? pose.values[0] === 2
                ? `실시간 관절 감지 · ${visibleJoints.length}/13개 · ${frameInfo?.width} × ${frameInfo?.height}`
                : hasPerson
                  ? `사람은 감지했지만 관절을 못 찾았어요 · 전신을 화면에 넣어 보세요`
                  : `사람을 찾지 못했어요 · 화면에 사람이 잘 보이게 해 주세요`
            : Platform.OS === 'ios'
              ? '온디바이스 포즈 모델을 준비하고 있어요.'
              : '포즈 분석은 현재 iPhone 테스트만 지원해요.'}
      </Text>
      {visibleJoints.length > 0 && (
        <Text style={styles.note}>
          {visibleJoints.slice(0, 3).map((joint) => `${joint.name} ${Math.round(joint.confidence * 100)}%`).join(' · ')}
        </Text>
      )}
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
  personBox: { position: 'absolute', borderWidth: 2, borderColor: '#FFD166', backgroundColor: '#FFD16612' },
  joint: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#6DF0A4', borderWidth: 1, borderColor: '#10251A' },
  button: { minHeight: 40, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#4E613B' },
  buttonText: { color: '#FFF', fontSize: 12, fontWeight: '600' },
});
