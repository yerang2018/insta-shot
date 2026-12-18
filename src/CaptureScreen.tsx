import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Linking, Modal, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CommonResolutions, useCameraDevice, useCameraPermission, useFrameOutput, usePhotoOutput, type Frame } from 'react-native-vision-camera';
import { scheduleOnRN } from 'react-native-worklets';
import { describeCues } from './domain/answer-sheet';
import { createGuidanceSession, type GuidanceOutput } from './domain/guidance-session';
import { lensPresets } from './domain/lens';
import { observationFromValues } from './domain/observation-values';
import { FOLLOWING_PHRASE } from './domain/phrases';
import type { Photo } from './domain/session';
import { readTilt } from './domain/tilt';
import { limbLine } from './domain/pose-limbs';
import GuideLayer, { type LimbLine } from './GuideLayer';
import { readingPhrase } from './ReferenceCheck';
import ReferenceOverlay from './ReferenceOverlay';
import { getPoseDetector } from './services/pose';
import type { ReferenceReading } from './useReferenceReadings';

const YELLOW = '#FFD60A';
const FLASH_MODES = ['off', 'auto', 'on'] as const;
const FLASH_LABELS = { off: '플래시 끔', auto: '플래시 자동', on: '플래시 켬' } as const;
const TIMERS = [0, 3, 10] as const;

type Shown = Pick<GuidanceOutput, 'phrase' | 'ready'>;
type IconName = Extract<SymbolViewProps['name'], string>;

function Icon({ name, fallback, size = 22, color = '#FFF' }: { name: IconName; fallback: string; size?: number; color?: string }) {
  return <SymbolView name={{ ios: name }} size={size} tintColor={color} fallback={<Text style={{ color, fontSize: size * 0.7, fontWeight: '600' }}>{fallback}</Text>} />;
}

/**
 * 촬영 화면. 배치는 아이폰 기본 카메라를 따르고(DESIGN.md 4번), 그 위에 레퍼런스 안내를 얹는다.
 * 분석은 전부 폰 안에서 하고, 셔터는 사람이 누른다.
 */
export default function CaptureScreen({ references, active, reading, lastShot, onSelect, onCaptured, onBack, onOpenProbe }: {
  references: Photo[]; active: Photo; reading: ReferenceReading | undefined; lastShot: Photo | null;
  onSelect: (id: string) => void; onCaptured: (photo: Photo) => void; onBack: () => void; onOpenProbe?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const device = useCameraDevice(facing, facing === 'back' ? { physicalDevices: ['ultra-wide-angle', 'wide-angle', 'telephoto'] } : undefined);
  const lenses = useMemo(() => device
    ? lensPresets(device.physicalDevices.some((lens) => lens.type === 'ultra-wide-angle'), device.minZoom, device.zoomLensSwitchFactors)
    : [], [device]);
  const [zoom, setZoom] = useState<number | null>(null);
  const activeZoom = zoom ?? lenses.find((lens) => lens.label === '1')?.zoom ?? device?.minZoom ?? 1;

  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState(false);
  const [picker, setPicker] = useState(false);
  const [flash, setFlash] = useState<(typeof FLASH_MODES)[number]>('off');
  const [timer, setTimer] = useState<(typeof TIMERS)[number]>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [grid, setGrid] = useState(true);
  const [level, setLevel] = useState(true);
  const [guideOn, setGuideOn] = useState(true);
  const [overlay, setOverlay] = useState(false);
  const [debugOn, setDebugOn] = useState(false);

  const recipe = reading?.status === 'ready' ? reading.recipe : null;
  // 1차 범위는 다른 사람이 뒤 카메라로 찍어 주는 경우다. 셀카 안내는 아직 없다.
  const guiding = guideOn && recipe != null && facing === 'back';

  // --- 실시간 안내 ---
  const detector = useMemo(() => getPoseDetector(), []);
  const session = useMemo(() => recipe ? createGuidanceSession(recipe) : null, [recipe]);
  const gravity = useRef({ x: 0, y: -1 });
  const lastAspect = useRef(0.75);
  const [scene, setScene] = useState<{ aspect: number; rotation: 0 | 90 | -90; roll: number | null }>({ aspect: 0.75, rotation: 0, roll: null });
  const [shown, setShown] = useState<Shown | null>(null);
  const [limb, setLimb] = useState<LimbLine | null>(null);
  const [debugText, setDebugText] = useState<string | null>(null);
  const live = useRef({ session, guiding, debugOn });
  live.current = { session, guiding, debugOn };

  useEffect(() => { session?.reset(); setShown(null); setLimb(null); setDebugText(null); }, [session, guiding]);

  useEffect(() => {
    Accelerometer.setUpdateInterval(60);
    const subscription = Accelerometer.addListener(({ x, y }) => {
      // 손떨림은 펴고 기울기만 남긴다.
      const before = gravity.current;
      gravity.current = { x: before.x + 0.25 * (x - before.x), y: before.y + 0.25 * (y - before.y) };
      const tilt = readTilt(gravity.current.x, gravity.current.y, lastAspect.current);
      const roll = tilt.rollDegrees == null ? null : Math.round(tilt.rollDegrees * 2) / 2;
      setScene((old) => old.roll === roll && old.rotation === tilt.screenRotation && old.aspect === lastAspect.current
        ? old : { aspect: lastAspect.current, rotation: tilt.screenRotation, roll });
    });
    return () => subscription.remove();
  }, []);

  const onValues = useCallback((values: number[], timestamp: number) => {
    const observation = observationFromValues(values);
    if (!observation) return;
    lastAspect.current = observation.frameAspect;
    const { session: current, guiding: on, debugOn: debugging } = live.current;
    if (!current || !on) return;
    const tilt = readTilt(gravity.current.x, gravity.current.y, observation.frameAspect);
    if (tilt.rollDegrees != null) observation.rollDegrees = tilt.rollDegrees;
    const output = current.update(observation, timestamp * 1000);
    setShown((old) => old?.phrase === output.phrase && old.ready === output.ready ? old : { phrase: output.phrase, ready: output.ready });
    // 포즈 안내 중에만 값이 있어서, 다른 때는 화면을 다시 그리지 않는다.
    setLimb(output.poseFocus ? limbLine(observation.landmarks, output.poseFocus.limb) : null);
    if (debugging) {
      const m = output.measurement;
      setDebugText(m.status === 'no-person' ? '사람 없음' : [
        `크기 ${Math.round(m.scaleRatio * 100)}% (${describeCues(m.scaleCues)})`,
        `가로 ${Math.round(m.horizontalOffset * 100)}%`, `세로 ${Math.round(m.verticalOffset * 100)}%`,
        `기울기 ${m.rollOffset == null ? '-' : `${m.rollOffset.toFixed(1)}도`}`, `포즈 ${m.poseScore == null ? '-' : Math.round(m.poseScore)}`,
      ].join(' · '));
    }
  }, []);
  const analysisError = useRef(false);
  const onAnalysisError = useCallback((message: string) => {
    // 멈춘 분석의 마지막 안내나 초록불이 화면에 남아 있으면 안 된다.
    live.current.session?.reset(); setShown(null); setLimb(null); setDebugText(null);
    if (analysisError.current) return;
    analysisError.current = true;
    console.warn('pose analysis failed', message);
    setNotice('실시간 안내에 문제가 생겼어요. 촬영은 그대로 할 수 있어요.');
  }, []);
  const onFrame = useCallback((frame: Frame) => {
    'worklet';
    try {
      if (detector == null) return;
      const values = detector.detectPose(frame);
      if (values.length > 0) scheduleOnRN(onValues, values, frame.timestamp);
    } catch (cause) {
      scheduleOnRN(onAnalysisError, cause instanceof Error ? cause.message : String(cause));
    } finally {
      frame.dispose();
    }
  }, [detector, onValues, onAnalysisError]);
  const frameOutput = useFrameOutput({
    onFrame, onFrameDropped: ignoreDroppedFrame, targetResolution: CommonResolutions.HD_4_3, pixelFormat: 'yuv', enablePhysicalBufferRotation: true,
  });
  const photoOutput = usePhotoOutput({ targetResolution: CommonResolutions.UHD_4_3 });
  const outputs = useMemo(() => detector && facing === 'back' ? [photoOutput, frameOutput] : [photoOutput], [detector, facing, photoOutput, frameOutput]);

  const wasReady = useRef(false);
  const ready = guiding && shown?.ready === true;
  useEffect(() => {
    if (ready && !wasReady.current) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    wasReady.current = ready;
  }, [ready]);

  // --- 촬영 ---
  const lock = useRef(false);
  const blink = useRef(new Animated.Value(0)).current;
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopCountdown = useCallback(() => {
    if (countdownTimer.current) clearInterval(countdownTimer.current);
    countdownTimer.current = null;
    setCountdown(null);
  }, []);
  useEffect(() => stopCountdown, [stopCountdown]);

  async function capture() {
    if (lock.current || !cameraReady || !device) return;
    lock.current = true; setBusy(true); setNotice('');
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: device.hasFlash ? flash : 'off' }, {
        onWillCapturePhoto: () => {
          blink.setValue(1);
          Animated.timing(blink, { toValue: 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
        },
      });
      const sideways = file.orientation === 'left' || file.orientation === 'right';
      const uri = file.filePath.startsWith('file://') ? file.filePath : `file://${file.filePath}`;
      onCaptured({ id: `scene-${Date.now()}`, uri, width: sideways ? file.height : file.width, height: sideways ? file.width : file.height });
    } catch { setNotice('촬영하지 못했어요. 잠시 뒤 다시 눌러 주세요.'); }
    finally { lock.current = false; setBusy(false); }
  }
  const captureRef = useRef(capture); captureRef.current = capture;

  function pressShutter() {
    if (countdown != null) { stopCountdown(); return; }
    if (timer === 0) { void capture(); return; }
    let left: number = timer;
    setCountdown(left);
    countdownTimer.current = setInterval(() => {
      left -= 1;
      if (left > 0) { setCountdown(left); return; }
      stopCountdown();
      void captureRef.current();
    }, 1000);
  }

  // --- 배치: 화면 너비에 비례한다 ---
  const previewHeight = width * 4 / 3;
  const bottomHeight = Math.max(width * 0.49, 150 + insets.bottom);
  const previewTop = Math.max(0, Math.min(width * 0.34, height - previewHeight - bottomHeight));
  const round = width * 0.12;
  const unit = { round: { width: round, height: round, borderRadius: round / 2 }, shutter: width * 0.2, inner: width * 0.17 };
  const iconTurn = { transform: [{ rotate: `${scene.rotation}deg` }] };
  const phrase = facing === 'front' ? null
    : guiding ? shown?.phrase ?? null
      : guideOn && reading && reading.status !== 'ready' ? readingPhrase(reading) : null;

  return <View style={s.root}>
    <View style={[s.preview, { top: previewTop, width, height: previewHeight }]}>
      {hasPermission && device ? <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={outputs} zoom={activeZoom} resizeMode="cover"
        enableNativeTapToFocusGesture onStarted={() => setCameraReady(true)} onStopped={() => setCameraReady(false)}
        onError={(error) => { console.warn('camera error', error.message); setNotice('카메라에 문제가 생겼어요. 뒤로 갔다가 다시 열어 주세요.'); }} />
        : <View style={s.permission}>
          <Text style={s.permissionTitle}>{hasPermission ? '사용할 카메라를 찾지 못했어요' : '카메라를 허용해 주세요'}</Text>
          {!hasPermission && <Pressable accessibilityRole="button" onPress={() => { void (canRequestPermission ? requestPermission() : Linking.openSettings()); }} style={s.permissionButton}>
            <Text style={s.permissionButtonText}>{canRequestPermission ? '허용하기' : '설정 열기'}</Text>
          </Pressable>}
        </View>}
      {grid && <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {(['33.333%', '66.667%'] as const).map((at) => <React.Fragment key={at}><View style={[s.gridV, { left: at }]} /><View style={[s.gridH, { top: at }]} /></React.Fragment>)}
      </View>}
      {overlay && <ReferenceOverlay key={references.map((photo) => photo.uri).join('|')} references={references} />}
      <GuideLayer width={width} height={previewHeight} frameAspect={scene.aspect} rotation={scene.rotation} recipe={guiding ? recipe : null}
        phrase={overlay ? null : phrase} ready={ready} rollDegrees={scene.roll} showLevel={level} limb={guiding ? limb : null} debug={debugOn && guiding ? debugText : null} />
      {overlay && phrase && <View pointerEvents="none" style={s.lowPhraseRow}><Text style={[s.lowPhrase, ready && { backgroundColor: '#30D158', color: '#06210D' }]}>{phrase}</Text></View>}
      {countdown != null && <View pointerEvents="none" style={s.countdownArea}><Text style={[s.countdown, iconTurn]}>{countdown}</Text></View>}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: blink }]} />
      {lenses.length > 1 && <View style={s.lensRow} pointerEvents="box-none">{lenses.map((lens) => {
        const on = Math.abs(lens.zoom - activeZoom) < 0.01;
        return <Pressable key={lens.label} accessibilityRole="button" accessibilityLabel={`${lens.label}배`} accessibilityState={{ selected: on }} hitSlop={8}
          onPress={() => setZoom(lens.zoom)} style={[s.lens, on && s.lensOn]}><Text style={[s.lensText, on && { color: YELLOW }, iconTurn]}>{lens.label}{on ? '×' : ''}</Text></Pressable>;
      })}</View>}
    </View>

    <View style={[s.topRow, { top: insets.top, height: Math.max(44, previewTop - insets.top) }]} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="이전 화면으로" hitSlop={12} onPress={onBack} style={s.backButton}><Icon name="chevron.left" fallback="‹" size={20} /></Pressable>
      <View style={s.topStatus}>
        {device?.hasFlash && <Pressable accessibilityRole="button" accessibilityLabel={FLASH_LABELS[flash]} hitSlop={10} onPress={() => setFlash(next(FLASH_MODES, flash))} style={iconTurn}>
          <Icon name={flash === 'off' ? 'bolt.slash.fill' : flash === 'auto' ? 'bolt.badge.automatic.fill' : 'bolt.fill'} fallback="⚡" color={flash === 'on' ? YELLOW : '#FFF'} />
        </Pressable>}
        {timer > 0 && <View style={[s.topTimer, iconTurn]}><Icon name="timer" fallback="T" color={YELLOW} /><Text style={s.topTimerText}>{timer}</Text></View>}
      </View>
      <View style={s.backButton} />
    </View>

    {notice ? <Pressable accessibilityRole="alert" onPress={() => setNotice('')} style={[s.notice, { bottom: bottomHeight + 60 }]}><Text style={s.noticeText}>{notice}</Text></Pressable> : null}

    <View style={[s.bottom, { height: bottomHeight }]} pointerEvents="box-none">
      <View style={[s.row, { top: width * 0.139 - unit.shutter / 2, height: unit.shutter }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="레퍼런스 사진 보기" onPress={() => setPicker(true)} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          <Image source={{ uri: active.uri }} style={[unit.round, iconTurn]} resizeMode="cover" />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={countdown != null ? '타이머 멈추기' : '사진 찍기'} accessibilityState={{ disabled: !cameraReady, busy }}
          disabled={!cameraReady || busy} onPress={pressShutter}
          style={[s.shutter, { width: unit.shutter, height: unit.shutter, borderRadius: unit.shutter / 2 }, ready && { borderColor: '#30D158' }]}>
          {({ pressed }) => <View style={[s.shutterInner, { width: unit.inner, height: unit.inner, borderRadius: countdown != null ? 12 : unit.inner / 2 },
            countdown != null && { width: unit.inner * 0.5, height: unit.inner * 0.5, backgroundColor: '#FF453A' }, (!cameraReady || busy) && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.9 }] }]}>
            {busy && <ActivityIndicator color="#333" />}
          </View>}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="촬영 설정 열기" onPress={() => setPanel(true)} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          <View style={s.dots}>{[0, 1, 2, 3, 4, 5].map((dot) => <View key={dot} style={s.dot} />)}</View>
        </Pressable>
      </View>
      <View style={[s.row, { top: width * 0.379 - round / 2, height: round }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="방금 찍은 사진 보기" accessibilityState={{ disabled: !lastShot }} disabled={!lastShot} onPress={onBack} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          {lastShot && <Image source={{ uri: lastShot.uri }} style={[unit.round, iconTurn]} resizeMode="cover" />}
        </Pressable>
        <View style={[s.modes, { height: round, borderRadius: round / 2 }]}><View style={[s.modeOn, { height: round - 8, borderRadius: round / 2 }]}><Text style={s.modeText}>사진</Text></View></View>
        <Pressable accessibilityRole="button" accessibilityLabel="앞뒤 카메라 바꾸기" disabled={busy || countdown != null}
          onPress={() => { setCameraReady(false); setZoom(null); setFacing(facing === 'back' ? 'front' : 'back'); }} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          <View style={iconTurn}><Icon name="arrow.triangle.2.circlepath" fallback="↻" size={round * 0.5} /></View>
        </Pressable>
      </View>
    </View>

    <Sheet visible={panel} onClose={() => setPanel(false)}>
      <View style={s.tiles}>
        {device?.hasFlash && <Tile icon="bolt.fill" fallback="⚡" label={FLASH_LABELS[flash]} on={flash !== 'off'} onPress={() => setFlash(next(FLASH_MODES, flash))} />}
        <Tile icon="timer" fallback="T" label={timer ? `타이머 ${timer}초` : '타이머 끔'} on={timer > 0} onPress={() => setTimer(next(TIMERS, timer))} />
        <Tile icon="grid" fallback="#" label="격자" on={grid} onPress={() => setGrid(!grid)} />
        <Tile icon="level" fallback="—" label="수평" on={level} onPress={() => setLevel(!level)} />
        <Tile icon="text.bubble" fallback="말" label="실시간 안내" on={guideOn} onPress={() => setGuideOn(!guideOn)} />
        <Tile icon="square.on.square" fallback="▣" label="겹쳐보기" on={overlay} onPress={() => setOverlay(!overlay)} />
        {__DEV__ && <Tile icon="number" fallback="1" label="숫자 보기" on={debugOn} onPress={() => setDebugOn(!debugOn)} />}
        {__DEV__ && onOpenProbe && <Tile icon="figure.stand" fallback="人" label="포즈 테스트" on={false} onPress={() => { setPanel(false); onOpenProbe(); }} />}
      </View>
    </Sheet>

    <Sheet visible={picker} onClose={() => setPicker(false)}>
      <Image source={{ uri: active.uri }} style={{ width: '100%', height: height * 0.4 }} resizeMode="contain" accessibilityLabel="지금 따라 찍는 레퍼런스" />
      <Text style={s.pickerStatus}>{reading?.status === 'ready' ? FOLLOWING_PHRASE : readingPhrase(reading)}</Text>
      {references.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pickerStrip}>
        {references.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`레퍼런스 ${index + 1} 고르기`} accessibilityState={{ selected: photo.id === active.id }}
          onPress={() => onSelect(photo.id)} style={[s.pickerThumb, photo.id === active.id && { borderColor: YELLOW }]}><Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /></Pressable>)}
      </ScrollView>}
    </Sheet>
  </View>;
}

function ignoreDroppedFrame() { /* 분석하는 동안 들어온 장면은 건너뛰는 게 정상이다. */ }

function next<T>(options: readonly T[], current: T): T {
  return options[(options.indexOf(current) + 1) % options.length]!;
}

function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <Pressable accessibilityRole="button" accessibilityLabel="닫기" style={s.flex} onPress={onClose} />
    <View style={[s.sheet, { paddingBottom: insets.bottom + 18 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="설정 닫기" hitSlop={14} onPress={onClose} style={s.handle} />
      {children}
    </View>
  </Modal>;
}

function Tile({ icon, fallback, label, on, onPress }: { icon: IconName; fallback: string; label: string; on: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [s.tile, pressed && s.pressed]}>
    <View style={s.tileCircle}><Icon name={icon} fallback={fallback} size={28} color={on ? YELLOW : '#FFF'} /></View>
    <Text style={s.tileText}>{label}</Text>
  </Pressable>;
}

const hairline = 1 / PixelRatio.get();
const s = StyleSheet.create({
  flex: { flex: 1 }, root: { flex: 1, backgroundColor: '#000' }, pressed: { opacity: 0.6 },
  preview: { position: 'absolute', left: 0, overflow: 'hidden', backgroundColor: '#111' },
  gridV: { position: 'absolute', top: 0, bottom: 0, width: hairline, backgroundColor: '#FFFFFF80' }, gridH: { position: 'absolute', left: 0, right: 0, height: hairline, backgroundColor: '#FFFFFF80' },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }, permissionTitle: { color: '#FFF', fontSize: 17, fontWeight: '600' },
  permissionButton: { paddingHorizontal: 24, paddingVertical: 13, borderRadius: 24, backgroundColor: '#FFF' }, permissionButtonText: { fontSize: 15, fontWeight: '600', color: '#000' },
  lowPhraseRow: { position: 'absolute', bottom: 66, left: 0, right: 0, alignItems: 'center' }, lowPhrase: { overflow: 'hidden', color: '#FFF', backgroundColor: '#000000A6', fontSize: 20, fontWeight: '700', paddingHorizontal: 18, paddingVertical: 9, borderRadius: 22 },
  countdownArea: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, countdown: { color: '#FFF', fontSize: 130, fontWeight: '200' },
  lensRow: { position: 'absolute', bottom: 16, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  lens: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }, lensOn: { backgroundColor: '#00000080' }, lensText: { color: '#FFF', fontSize: 14, fontWeight: '600' },
  topRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 }, backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topStatus: { flexDirection: 'row', alignItems: 'center', gap: 24 }, topTimer: { flexDirection: 'row', alignItems: 'center', gap: 3 }, topTimerText: { color: YELLOW, fontSize: 14, fontWeight: '600' },
  notice: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', backgroundColor: '#2C2C2EF2', borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12 }, noticeText: { color: '#FFF', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 }, row: { position: 'absolute', left: '8.5%', right: '8.5%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F1F21', overflow: 'hidden' },
  dots: { width: 23, flexDirection: 'row', flexWrap: 'wrap', gap: 4 }, dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#FFF' },
  shutter: { alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#3A3A3C' }, shutterInner: { backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  modes: { backgroundColor: '#141416', paddingHorizontal: 4, justifyContent: 'center' }, modeOn: { paddingHorizontal: 26, justifyContent: 'center', backgroundColor: '#2C2C2E' }, modeText: { color: YELLOW, fontSize: 15, fontWeight: '600' },
  sheet: { marginHorizontal: 6, marginBottom: 6, borderRadius: 38, backgroundColor: '#1C1C1EF0', paddingHorizontal: 22, paddingTop: 10 }, handle: { width: 38, height: 5, borderRadius: 3, backgroundColor: '#8E8E93', alignSelf: 'center', marginBottom: 22 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 24 }, tile: { width: '33.333%', alignItems: 'center', gap: 9 }, tileCircle: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0000008C' }, tileText: { color: '#FFF', fontSize: 13 },
  pickerStatus: { color: '#FFF', fontSize: 14, lineHeight: 20, textAlign: 'center', marginVertical: 14 }, pickerStrip: { gap: 8 }, pickerThumb: { width: 54, height: 70, borderRadius: 8, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' },
});
