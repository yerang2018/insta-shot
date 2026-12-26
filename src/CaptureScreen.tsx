import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Linking, Modal, PanResponder, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Accelerometer } from 'expo-sensors';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, type CameraRef, CommonResolutions, useCameraDevice, useCameraPermission, useFrameOutput, usePhotoOutput, type Frame } from 'react-native-vision-camera';
import { scheduleOnRN } from 'react-native-worklets';
import { COMPOSITION_TABLE } from './domain/composition-table';
import { COMPOSITION_CONFIG, compositionRecipe, createRecommender, FRAMING_IDS, whilePicking, type CompositionPick, type CompositionWish, type Side } from './domain/compositions';
import { DEFAULT_GUIDANCE_CONFIG, SCALE_BASIS_NAMES } from './domain/guidance';
import { createGuidanceSession, type GuidanceOutput } from './domain/guidance-session';
import { MAX_SHOWN_ZOOM, activeLensIndex, lensPresets, nextDragZoom, nextPinchZoom, shownZoomLabel } from './domain/lens';
import { mirrorObservation } from './domain/observation';
import { SAVE_DENIED_NOTICE } from './domain/save-queue';
import { observationFromValues } from './domain/observation-values';
import { AUTO_CARD_NAME, CARD_PICKING_NAME, cardNames, CHOSEN_PHRASE, compositionName, FIGURE_NOTE, FOLLOWING_PHRASE, FRAMING_NAMES, PHRASES, PICKING_PHRASE, recommendBasis, selfieBasis, selfiePhrase, selfieProfileNote, selfieScoreLabel, selfieScoreSpoken, selfieTableBasis, SETUP_NOTE, SETUP_PHRASES, SETUP_SUMMARIES, setupPhrase, setupProgressLabel, SIDE_NAMES, themeBasis, themeName } from './domain/phrases';
import type { NormalizedBox } from './domain/pose-comparison';
import { createSelfieSession, KIND_LIFT, pitchOf, SCORE_OK } from './domain/selfie';
import { createSelfieSetup, personalPitches, RING_SECTORS, setupSummary, type SelfieProfile, type SetupOutput } from './domain/selfie-setup';
import { SELFIES } from './domain/selfie-table';
import { loadSelfieProfile, saveSelfieProfile } from './services/selfie-profile-store';
import { cardShapes, type FigureShape } from './domain/theme-figure';
import { createThemeRecommender, THEME_CONFIG, themeRecipe, type Theme, type ThemePick } from './domain/themes';
import PoseFigure from './PoseFigure';
import type { Photo } from './domain/session';
import { readTilt, type ScreenRotation } from './domain/tilt';
import { limbLine } from './domain/pose-limbs';
import FaceCircle from './FaceCircle';
import GuideLayer, { type LimbLine } from './GuideLayer';
import { cautionPhrase, readingPhrase } from './ReferenceCheck';
import ReferenceOverlay from './ReferenceOverlay';
import { getPoseDetector } from './services/pose';
import type { ReferenceReading } from './useReferenceReadings';

const YELLOW = '#FFD60A';
const FLASH_MODES = ['off', 'auto', 'on'] as const;
const FLASH_LABELS = { off: '플래시 끔', auto: '플래시 자동', on: '플래시 켬' } as const;
const TIMERS = [0, 3, 10] as const;
const VIDEO_NOTICE = '영상은 아직 준비 중이에요.';
const HOT_NOTICE = '폰이 뜨거워서 카메라가 잠깐 멈췄어요. 조금 식으면 다시 켜져요.';
/** 잠깐 보여 주고 저절로 사라지는 알림과 그 시간(밀리초). 고장 알림은 읽을 때까지 둔다. */
const PASSING_NOTICES: Record<string, number> = { [VIDEO_NOTICE]: 2000, ...Object.fromEntries(Object.values(SETUP_SUMMARIES).map((line) => [line, 5000])) };
/** 다 알려 준 뒤 "다 됐어요"를 띄워 두는 시간(밀리초). 그동안은 안내를 시작하지 않는다. */
const SETUP_DONE_MS = 1500;
const EMPTY_RING: readonly number[] = Array.from({ length: RING_SECTORS }, () => 0), FULL_RING: readonly number[] = Array.from({ length: RING_SECTORS }, () => 1);
/** 점수 글자는 이보다 자주 바꾸지 않는다(밀리초). 숫자가 떨려 보이지 않게 한다. */
const SCORE_EVERY_MS = 250;

/** 사진을 찍고 돌아와도 그대로 남아 있어야 하는 촬영 설정. */
export type CameraSettings = {
  flash: (typeof FLASH_MODES)[number]; timer: (typeof TIMERS)[number];
  grid: boolean; level: boolean; guideOn: boolean; overlay: boolean; debugOn: boolean;
  /** 포즈도 맞춰야 초록불(예랑님 결정, 기본). 끄면 구도만 본다. 현장 시험용 스위치. */
  poseOn: boolean;
  /** 추천 구도에서 직접 고른 것. null인 쪽은 앱이 고른다. */
  wish: CompositionWish;
  /** 테마에서 직접 고른 대표 구도. null이면 앱이 지금 장면을 보고 고른다. */
  cardWish: string | null;
  /** 테마의 제안 포즈를 옅은 사람 그림으로 보여 줄지. 초록불과는 상관없다. */
  figureOn: boolean;
  /** 뒤 카메라에서 고른 배율. 고른 적이 없으면 null(1배). */
  zoom: number | null;
};
export const DEFAULT_CAMERA_SETTINGS: CameraSettings = {
  flash: 'off', timer: 0, grid: true, level: false, guideOn: true, overlay: false, debugOn: false, poseOn: true, wish: { framing: null, side: null }, cardWish: null, figureOn: true, zoom: null,
};

type Shown = Pick<GuidanceOutput, 'phrase' | 'ready'>;
type IconName = Extract<SymbolViewProps['name'], string>;

function Icon({ name, fallback, size = 22, color = '#FFF' }: { name: IconName; fallback: string; size?: number; color?: string }) {
  return <SymbolView name={{ ios: name }} size={size} tintColor={color} fallback={<Text style={{ color, fontSize: size * 0.7, fontWeight: '600' }}>{fallback}</Text>} />;
}

/**
 * 촬영 화면. 배치는 아이폰 기본 카메라를 따르고(DESIGN.md 4번), 그 위에 레퍼런스 안내를 얹는다.
 * 분석은 전부 폰 안에서 하고, 셔터는 사람이 누른다.
 */
export default function CaptureScreen({ recommend, theme, startFront, references, active, reading, lastShot, settings, onSettings, onSelect, onCaptured, onOpenShot, onBack, onOpenProbe }: {
  /** 레퍼런스 없이 추천 구도로 찍기. 이때 active와 reading은 쓰지 않는다. */
  recommend: boolean;
  /** 테마로 찍을 때 그 테마(DESIGN.md 12-2번). recommend가 true일 때만 쓴다. */
  theme: Theme | null;
  /** 셀카로 들어왔을 때. 앞 카메라로 연다(DESIGN.md 12-3번). */
  startFront?: boolean; references: Photo[]; active: Photo | undefined; reading: ReferenceReading | undefined; lastShot: Photo | null;
  settings: CameraSettings; onSettings: (change: Partial<CameraSettings>) => void;
  /** 찍은 사진을 넘긴다. 앨범 저장이 실패하면 한 줄 안내를 돌려준다. */
  onSelect: (id: string) => void; onCaptured: (photo: Photo) => Promise<string | null>; onOpenShot: () => void; onBack: () => void; onOpenProbe?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // 자리를 맞추는 동안 화면을 만지지 않아도 꺼지지 않게 한다.
  useKeepAwake();
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const [facing, setFacing] = useState<'back' | 'front'>(startFront ? 'front' : 'back');
  const device = useCameraDevice(facing, facing === 'back' ? { physicalDevices: ['ultra-wide-angle', 'wide-angle', 'telephoto'] } : undefined);
  const lenses = useMemo(() => device
    ? lensPresets(device.physicalDevices.some((lens) => lens.type === 'ultra-wide-angle'), device.minZoom, device.zoomLensSwitchFactors)
    : [], [device]);
  const { flash, timer, grid, level, guideOn, debugOn, poseOn, wish, figureOn } = settings;
  // 겹쳐 볼 레퍼런스가 없으면 겹쳐보기도 없다.
  const overlay = settings.overlay && !recommend;
  /** 화면에 "1"이라고 쓰는 배율의 카메라 값. 초광각이 있는 폰은 1이 아니다. */
  const oneX = lenses.find((lens) => lens.label === '1')?.zoom ?? device?.minZoom ?? 1;
  const activeZoom = (facing === 'back' ? settings.zoom : null) ?? oneX;
  // 두 손가락으로 벌리면 확대, 오므리면 축소. 기본 카메라처럼 화면의 5배까지만 간다.
  const pinch = useRef({ minZoom: 1, maxZoom: 1, zoom: 1, enabled: false, overlay: false, startDistance: 0, startZoom: 1, oneX, width, onSettings, swiping: false, swipe: null as ((direction: 1 | -1) => void) | null });
  pinch.current.oneX = oneX;
  pinch.current.width = width;
  pinch.current.minZoom = device?.minZoom ?? 1;
  pinch.current.maxZoom = Math.max(device?.minZoom ?? 1, Math.min(device?.maxZoom ?? 1, oneX * MAX_SHOWN_ZOOM));
  pinch.current.zoom = activeZoom;
  // 겹쳐보기를 켜면 두 손가락은 레퍼런스 크기를 바꾸는 데 쓴다.
  pinch.current.enabled = facing === 'back' && device != null;
  pinch.current.overlay = overlay;
  pinch.current.onSettings = onSettings;
  const pinchResponder = useMemo(() => PanResponder.create({
    // 한 손가락은 가로채지 않는다. 눌러서 초점 맞추기와 배율 버튼이 그대로 동작해야 한다.
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (event, gesture) => {
      const touches = event.nativeEvent.touches.length;
      if (touches === 2) return pinch.current.enabled && !pinch.current.overlay;
      // 테마로 찍을 때는 한 손가락으로 옆으로 넘겨 대표 구도를 바꾼다. 눌러서 초점 맞추기와 헷갈리지 않게, 충분히 옆으로 간 뒤에만 받는다.
      return touches === 1 && pinch.current.swipe != null && Math.abs(gesture.dx) > SWIPE_START && Math.abs(gesture.dx) > 2.5 * Math.abs(gesture.dy);
    },
    onPanResponderGrant: (event) => {
      pinch.current.swiping = event.nativeEvent.touches.length === 1;
      pinch.current.startDistance = touchDistance(event.nativeEvent.touches); pinch.current.startZoom = pinch.current.zoom;
    },
    onPanResponderMove: (event) => {
      const state = pinch.current;
      const touches = event.nativeEvent.touches;
      // 넘기다가 손가락을 하나 더 대면 확대로 넘어간다.
      if (touches.length === 2) state.swiping = false;
      if (touches.length !== 2 || !state.enabled || state.overlay) { state.startDistance = 0; return; }
      const distance = touchDistance(touches);
      // 손가락 하나를 뗐다가 다시 댄 뒤에는 그 자리에서 다시 시작한다.
      if (state.startDistance <= 0) { state.startDistance = distance; state.startZoom = state.zoom; return; }
      const zoom = nextPinchZoom(state.startZoom, distance / state.startDistance, state.minZoom, state.maxZoom);
      if (Math.abs(zoom - state.zoom) / state.zoom >= 0.01) state.onSettings({ zoom });
    },
    onPanResponderRelease: (_event, gesture) => {
      const state = pinch.current;
      // 왼쪽으로 넘기면 다음 구도, 오른쪽으로 넘기면 이전 구도.
      if (state.swiping && state.swipe && Math.abs(gesture.dx) >= SWIPE_DISTANCE) state.swipe(gesture.dx < 0 ? 1 : -1);
      state.swiping = false;
    },
    onPanResponderTerminate: () => { pinch.current.swiping = false; },
  }), []);
  // 배율 버튼을 누른 채 옆으로 끌면 배율이 이어서 바뀐다. 그냥 누르면 그 렌즈로 간다.
  const lensDragResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (event, gesture) => pinch.current.enabled && event.nativeEvent.touches.length === 1
      && Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: () => { pinch.current.startZoom = pinch.current.zoom; },
    onPanResponderMove: (_event, gesture) => {
      const state = pinch.current;
      const zoom = nextDragZoom(state.startZoom, gesture.dx, state.width, state.minZoom, state.maxZoom);
      if (Math.abs(zoom - state.zoom) / state.zoom >= 0.01) state.onSettings({ zoom });
    },
  }), []);

  const [running, setRunning] = useState(false);
  // 앞뒤를 바꾸는 동안에는 이전 카메라가 아직 연결돼 있다. 그때 새 배율을 보내거나 셔터를 누르면 안 된다.
  const [connectedId, setConnectedId] = useState<string | null>(null);
  const switching = connectedId != null && connectedId !== device?.id;
  const cameraReady = running && !switching;
  const camera = useRef<CameraRef>(null);
  /** 눌러서 초점을 맞춘 자리. 기본 카메라처럼 노란 네모를 잠깐 보여 준다. */
  const [focusMark, setFocusMark] = useState<{ x: number; y: number } | null>(null);
  const focusFade = useRef(new Animated.Value(0)).current;
  const focusAnimation = useRef<Animated.CompositeAnimation | null>(null);
  function focusAt(x: number, y: number) {
    if (!cameraReady) return;
    // 연달아 누르면 앞서 누른 표시의 움직임을 멈추고 새로 시작한다.
    focusAnimation.current?.stop();
    setFocusMark({ x, y });
    focusFade.setValue(0);
    focusAnimation.current = Animated.sequence([
      Animated.timing(focusFade, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.delay(900),
      Animated.timing(focusFade, { toValue: 0, duration: 250, useNativeDriver: true }),
    ]);
    focusAnimation.current.start(({ finished }) => { if (finished) setFocusMark(null); });
    void camera.current?.focusTo({ x, y }).catch((cause: unknown) => console.warn('focus failed', cause));
  }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const time = PASSING_NOTICES[notice];
    if (time == null) return;
    const hide = setTimeout(() => setNotice(''), time);
    return () => clearTimeout(hide);
  }, [notice]);
  const [panel, setPanel] = useState(false);
  const [picker, setPicker] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);

  // 추천 구도: 지금 화면을 보고 표에서 고른 구도를 레퍼런스처럼 따라간다.
  // 테마로 찍기: 같은 흐름인데 구도를 그 테마의 대표 구도에서 고른다. 표에 없는 구도를 적어 둔 설정은 무시한다.
  const cardWish = theme?.cards.some((card) => card.id === settings.cardWish) ? settings.cardWish : null;
  const recommender = useMemo(() => !recommend ? null : theme ? createThemeRecommender(theme, { cardId: cardWish })
    : createRecommender(COMPOSITION_TABLE, { framing: wish.framing, side: wish.side }), [recommend, theme, cardWish, wish.framing, wish.side]);
  const [pick, setPick] = useState<CompositionPick | ThemePick | null>(null);
  useEffect(() => setPick(null), [recommender]);
  const themePick = theme && pick && 'cardId' in pick && pick.themeId === theme.id ? pick : null;
  const pickedRecipe = useMemo(() => theme ? themePick && themeRecipe(themePick, theme) : pick && compositionRecipe(pick, COMPOSITION_TABLE), [pick, theme, themePick]);
  const names = useMemo(() => theme ? cardNames(theme.cards) : {}, [theme]);
  /** 지금 화면에 이름을 보여 줄 대표 구도: 직접 고른 것, 없으면 앱이 권한 것. */
  const shownCard = theme?.cards.find((card) => card.id === (cardWish ?? themePick?.cardId)) ?? null;
  const pickedCard = theme && themePick ? theme.cards.find((card) => card.id === themePick.cardId) ?? null : null;
  const figure = useMemo<FigureShape[] | null>(() => figureOn && pickedCard && themePick ? cardShapes(pickedCard, themePick) : null, [figureOn, pickedCard, themePick]);
  function stepCard(direction: 1 | -1) {
    if (!theme || theme.cards.length === 0) return;
    const count = theme.cards.length, at = shownCard ? theme.cards.indexOf(shownCard) : -1;
    const next = at < 0 ? (direction > 0 ? 0 : count - 1) : (at + direction + count) % count;
    onSettings({ cardWish: theme.cards[next]!.id });
  }
  const recipe = recommend ? pickedRecipe : reading?.status === 'ready' ? reading.recipe : null;
  // 뒤 카메라는 레퍼런스나 추천 구도로, 앞 카메라는 셀카 표로 안내한다.
  const guiding = guideOn && recipe != null && facing === 'back';
  /** 앞 카메라에서는 어떤 방식으로 들어왔든 셀카 안내를 한다. 사용자는 종류를 고르지 않는다(DESIGN.md 12-3번). */
  const selfieOn = guideOn && facing === 'front';
  const selfieSession = useMemo(() => createSelfieSession(SELFIES), []);
  const [selfie, setSelfie] = useState<{ label: string | null; box: NormalizedBox | null; score: number | null }>({ label: null, box: null, score: null });
  // 내 얼굴 알려 주기(DESIGN.md 12-3번 9). 기록이 있으면 그 얼굴에 맞춘 위아래 각도로 안내한다.
  const [profile, setProfile] = useState<SelfieProfile | null>(() => loadSelfieProfile());
  const pitches = useMemo(() => personalPitches(SELFIES, profile), [profile]);
  useEffect(() => { selfieSession.setPitches(pitches); }, [selfieSession, pitches]);
  const selfieSetup = useMemo(() => createSelfieSetup(SELFIES), []);
  /** 알려 주는 중이면 지금 걸음과 원이 찬 정도. 아니면 null. */
  const [setup, setSetup] = useState<Pick<SetupOutput, 'step' | 'progress' | 'ring' | 'toward' | 'stuck'> | null>(null);
  const setupOn = selfieOn && setup != null;
  /** 이번에 카메라를 연 동안 "나중에"를 눌렀는지. 다음에 열면 다시 권한다. */
  const setupLater = useRef(false);
  /** 다 찬 원을 잠깐 보여 주는 중인지. 그동안에는 아무것도 재지 않는다. */
  const setupClosing = useRef(false);
  const setupDoneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scoreShownAt = useRef(0);
  const startSetup = useCallback(() => {
    if (setupDoneTimer.current) clearTimeout(setupDoneTimer.current);
    selfieSetup.reset(); selfieSession.reset(); setupClosing.current = false;
    setSelfie({ label: null, box: null, score: null }); setShown(null); setSetup({ step: 'center', progress: 0, ring: EMPTY_RING, toward: null, stuck: false });
  }, [selfieSetup, selfieSession]);
  const endSetup = useCallback((made: SelfieProfile | null) => {
    selfieSession.reset();
    if (setupDoneTimer.current) clearTimeout(setupDoneTimer.current);
    if (!made) { setupClosing.current = false; setSetup(null); setupLater.current = true; setShown(null); return; }
    // 장면 시각은 폰을 켠 뒤로 센 값이라, 기록에는 지금 날짜를 적는다.
    const kept = { ...made, madeAt: Date.now() };
    saveSelfieProfile(kept); setProfile(kept);
    // 다 찬 초록 원과 "다 됐어요"를 잠깐 보여 주고 나서 안내를 시작한다.
    setupClosing.current = true;
    setSetup({ step: 'done', progress: 1, ring: FULL_RING, toward: null, stuck: false });
    setShown({ phrase: SETUP_PHRASES.done, ready: true });
    setupDoneTimer.current = setTimeout(() => { setSetup(null); setNotice(SETUP_SUMMARIES[setupSummary(SELFIES, kept)]); }, SETUP_DONE_MS);
  }, [selfieSession]);
  useEffect(() => () => { if (setupDoneTimer.current) clearTimeout(setupDoneTimer.current); }, []);
  // 화면에서 알려 주기가 사라진 뒤에야 다시 재기 시작한다. 그 사이에 들어온 장면이 끝난 알려 주기를 다시 끝내지 않게 한다.
  useEffect(() => { if (!setupOn) setupClosing.current = false; }, [setupOn]);
  // 셀카 안내를 처음 켰는데 기록이 없으면 알려 주기부터 한다(예랑님 2026-12-26). 앞 카메라를 벗어나면 그만둔다.
  useEffect(() => {
    if (!selfieOn) { if (setupDoneTimer.current) clearTimeout(setupDoneTimer.current); setupClosing.current = false; setSetup(null); return; }
    if (!profile && !setupLater.current) startSetup();
  }, [selfieOn, profile, startSetup]);
  pinch.current.swipe = theme && guideOn && facing === 'back' ? stepCard : null;

  // --- 실시간 안내 ---
  const detector = useMemo(() => getPoseDetector(), []);
  const session = useMemo(() => recipe
    ? createGuidanceSession(recipe, recommend ? (theme ? THEME_CONFIG : COMPOSITION_CONFIG) : { ...DEFAULT_GUIDANCE_CONFIG, checkPose: poseOn }) : null, [recipe, recommend, theme, poseOn]);
  const gravity = useRef({ x: 0, y: -1, z: 0 });
  /** 지금 들어오는 장면의 비율. 장면이 안 들어오면 null이고, 그때는 센서만으로 폰 방향을 정한다. */
  const lastAspect = useRef<number | null>(null);
  const lastRotation = useRef<ScreenRotation>(0);
  const [scene, setScene] = useState<{ aspect: number; rotation: ScreenRotation; roll: number | null }>({ aspect: 0.75, rotation: 0, roll: null });
  const [shown, setShown] = useState<Shown | null>(null);
  const [limb, setLimb] = useState<LimbLine | null>(null);
  const [debugText, setDebugText] = useState<string | null>(null);
  const live = useRef({ session, guiding, debugOn, facing, recommender, guideOn, selfieOn, setupOn, pitches });
  live.current = { session, guiding, debugOn, facing, recommender, guideOn, selfieOn, setupOn, pitches };

  useEffect(() => { session?.reset(); setShown(null); setLimb(null); setDebugText(null); }, [session, guiding]);
  useEffect(() => { selfieSession.reset(); setSelfie({ label: null, box: null, score: null }); setShown(null); setDebugText(null); }, [selfieSession, selfieOn]);
  useEffect(() => { lastAspect.current = null; }, [facing]);

  useEffect(() => {
    Accelerometer.setUpdateInterval(60);
    const subscription = Accelerometer.addListener(({ x, y, z }) => {
      // 손떨림은 펴고 기울기만 남긴다.
      const before = gravity.current;
      gravity.current = { x: before.x + 0.25 * (x - before.x), y: before.y + 0.25 * (y - before.y), z: before.z + 0.25 * (z - before.z) };
      const tilt = readTilt(gravity.current.x, gravity.current.y, lastAspect.current, lastRotation.current, gravity.current.z);
      lastRotation.current = tilt.screenRotation;
      const aspect = lastAspect.current ?? (tilt.screenRotation === 90 || tilt.screenRotation === -90 ? 4 / 3 : 3 / 4);
      const roll = tilt.rollDegrees == null ? null : Math.round(tilt.rollDegrees * 2) / 2;
      setScene((old) => old.roll === roll && old.rotation === tilt.screenRotation && old.aspect === aspect
        ? old : { aspect, rotation: tilt.screenRotation, roll });
    });
    return () => subscription.remove();
  }, []);

  const onValues = useCallback((values: number[], timestamp: number) => {
    if (live.current.facing !== 'back') {
      if (!live.current.selfieOn) return;
      const read = observationFromValues(values);
      if (!read) return;
      lastAspect.current = read.frameAspect;
      // 앞 카메라 화면은 거울처럼 보인다. mirrored는 "이 장면을 아직 뒤집어야 화면과 같아진다"는 표시(VisionCamera isMirrored)다.
      // 앞 카메라는 mirrorMode 'on'이라 장면이 화면처럼 거울로 뒤집혀 들어와 늘 false이고, true일 때만 한 번 뒤집는다.
      // ('auto'에서는 isMirrored가 늘 false인데 장면은 뒤집히지 않고 들어와서, 고개 방향과 좌우가 화면과 반대로 읽혔다. 예랑님 2026-12-26 확인.)
      const seen = read.mirrored === true ? mirrorObservation(read) : read;
      const tilt = readTilt(gravity.current.x, gravity.current.y, seen.frameAspect, lastRotation.current, gravity.current.z);
      if (tilt.rollDegrees != null) seen.rollDegrees = tilt.rollDegrees;
      if (tilt.pitchDownDegrees != null) seen.pitchDownDegrees = tilt.pitchDownDegrees;
      // 다 찬 원을 보여 주는 동안에는 아무것도 재지 않는다.
      if (setupClosing.current) return;
      if (live.current.setupOn) {
        // 알려 주는 동안에는 숫자만 모은다. 사진은 찍지 않는다.
        const step = selfieSetup.update(seen, timestamp * 1000);
        if (step.step === 'done') { endSetup(step.profile); return; }
        const said = setupPhrase(step), progress = Math.round(step.progress * 50) / 50;
        // 눈금은 5% 단위로만 다시 그린다.
        const ring = step.ring.map((fill) => Math.round(fill * 20) / 20);
        setShown((old) => old?.phrase === said && !old.ready ? old : { phrase: said, ready: false });
        // 이미 닫힌 알려 주기(old가 null)는 늦게 온 장면으로 다시 열지 않는다.
        setSetup((old) => !old || old.step === step.step && old.progress === progress && old.stuck === step.stuck && old.toward === step.toward && old.ring.every((fill, index) => fill === ring[index])
          ? old : { step: step.step, progress, ring, toward: step.toward, stuck: step.stuck });
        return;
      }
      const output = selfieSession.update(seen, timestamp * 1000);
      const phrase = selfiePhrase(output.instruction, output.strength);
      setShown((old) => old?.phrase === phrase && old.ready === output.ready ? old : { phrase, ready: output.ready });
      // 목표 틀은 화면의 1%보다 작게 움직인 것은 다시 그리지 않는다.
      const round = (value: number) => Math.round(value * 100) / 100;
      const box = output.target && { x: round(output.target.x), y: round(output.target.y), width: round(output.target.width), height: round(output.target.height) };
      const label = output.spot ? selfieBasis(output.spot) : null;
      setSelfie((old) => {
        // 점수는 OK 선을 넘나들 때는 바로, 그 밖에는 조금 간격을 두고 바꾼다.
        let score = output.score;
        if (score != null && old.score != null && score !== old.score && (score >= SCORE_OK) === (old.score >= SCORE_OK) && Date.now() - scoreShownAt.current < SCORE_EVERY_MS) score = old.score;
        if (score !== old.score) scoreShownAt.current = Date.now();
        return old.label === label && old.score === score && old.box?.x === box?.x && old.box?.y === box?.y && old.box?.width === box?.width && old.box?.height === box?.height ? old : { label, box, score };
      });
      if (live.current.debugOn) {
        const now = output.reading, spot = output.spot;
        // 낮에 화면 기록 한 번으로 숫자를 맞출 수 있게, 지금 값 옆에 그 자리의 기준 범위를 같이 적는다.
        const basis = (range: readonly number[] | null | undefined, show: (value: number) => string) => range ? `(기준 ${show(range[0]!)}~${show(range[2]!)})` : '';
        const percent = (value: number) => `${Math.round(value * 100)}`, whole = (value: number) => String(Math.round(value) || 0), two = (value: number) => value.toFixed(2);
        setDebugText(!now ? '얼굴 없음' : [
          `자리 ${spot?.id ?? '-'}`, `폰 높이 ${now.lift == null ? '-' : `${whole(now.lift)}도`}${basis(spot ? KIND_LIFT[spot.kind] : null, whole)}`,
          `크기 ${percent(now.faceHeight)}%${basis(spot?.faceHeight, percent)}`, `가로 ${percent(now.faceX)}%${basis(spot?.faceX, percent)}`, `세로 ${percent(now.faceY)}%${basis(spot?.faceY, percent)}`,
          `기울기 ${whole(now.roll)}도${basis(spot?.roll, whole)}`, `돌림 ${whole(now.yaw)}도${basis(spot?.yaw, whole)}`,
          `얼굴 각도 ${now.pitch == null ? '-' : `${whole(now.pitch)}도`}${basis(spot ? pitchOf(spot, live.current.pitches) : null, whole)}${output.personal ? '(내 얼굴)' : ''}`, `세로 인상 ${now.look == null ? '-' : two(now.look)}${basis(spot?.look, two)}`,
          `턱 ${now.lower == null ? '-' : two(now.lower)}`, `밝기 ${now.light == null ? '-' : two(now.light)}`,
          `점수 ${output.score ?? '-'}`, `더 뒤집기 ${read.mirrored == null ? '-' : read.mirrored ? '예' : '아니오'}`,
        ].join(' · '));
      }
      return;
    }
    const observation = observationFromValues(values);
    if (!observation) return;
    lastAspect.current = observation.frameAspect;
    const { session: current, guiding: on, debugOn: debugging } = live.current;
    if (live.current.recommender && live.current.guideOn) {
      const picked = live.current.recommender.update(observation, timestamp * 1000);
      setPick(picked);
      // 아직 고르는 중이면 사람이 있는지만 말한다.
      if (!picked) { const state = whilePicking(observation), phrase = state === 'picking' ? PICKING_PHRASE : PHRASES[state]; setShown((old) => old?.phrase === phrase ? old : { phrase, ready: false }); }
    }
    if (!current || !on) return;
    const tilt = readTilt(gravity.current.x, gravity.current.y, observation.frameAspect, lastRotation.current, gravity.current.z);
    if (tilt.rollDegrees != null) observation.rollDegrees = tilt.rollDegrees;
    if (tilt.pitchDownDegrees != null) observation.pitchDownDegrees = tilt.pitchDownDegrees;
    observation.shownZoom = pinch.current.zoom / pinch.current.oneX;
    observation.minShownZoom = pinch.current.minZoom / pinch.current.oneX;
    const output = current.update(observation, timestamp * 1000);
    setShown((old) => old?.phrase === output.phrase && old.ready === output.ready ? old : { phrase: output.phrase, ready: output.ready });
    // 포즈 안내 중에만 값이 있어서, 다른 때는 화면을 다시 그리지 않는다.
    setLimb(output.poseFocus ? limbLine(observation.landmarks, output.poseFocus.limb) : null);
    if (debugging) {
      const m = output.measurement;
      setDebugText(m.status === 'no-person' ? '사람 없음' : [
        `크기 ${Math.round(m.scaleRatio * 100)}% (${SCALE_BASIS_NAMES[m.scaleBasis]})`,
        `가로 ${Math.round(m.horizontalOffset * 100)}%`, `세로 ${Math.round(m.verticalOffset * 100)}%`,
        `기울기 ${m.rollOffset == null ? '-' : `${m.rollOffset.toFixed(1)}도`}`, `내려다봄 ${tilt.pitchDownDegrees == null ? '-' : `${tilt.pitchDownDegrees.toFixed(0)}도`}`, `포즈 ${m.poseScore == null ? '-' : Math.round(m.poseScore)}`,
      ].join(' · '));
    }
  }, [selfieSession, selfieSetup, endSetup]);
  const analysisError = useRef(false);
  const onAnalysisError = useCallback((message: string) => {
    // 멈춘 분석의 마지막 안내나 초록불이 화면에 남아 있으면 안 된다.
    live.current.session?.reset(); selfieSession.reset(); setSelfie({ label: null, box: null, score: null }); setShown(null); setLimb(null); setDebugText(null);
    if (analysisError.current) return;
    analysisError.current = true;
    console.warn('pose analysis failed', message);
    setNotice('실시간 안내에 문제가 생겼어요. 촬영은 그대로 할 수 있어요.');
  }, [selfieSession]);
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
  // 앞 카메라도 장면을 읽는다(셀카 안내).
  const outputs = useMemo(() => detector ? [photoOutput, frameOutput] : [photoOutput], [detector, photoOutput, frameOutput]);

  const wasReady = useRef(false);
  const ready = (guiding || selfieOn) && shown?.ready === true;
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
    let tilt = readTilt(gravity.current.x, gravity.current.y, null, lastRotation.current, gravity.current.z);
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: device.hasFlash ? flash : 'off' }, {
        onWillCapturePhoto: () => {
          tilt = readTilt(gravity.current.x, gravity.current.y, null, lastRotation.current, gravity.current.z);
          blink.setValue(1);
          Animated.timing(blink, { toValue: 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
        },
      });
      const sideways = file.orientation === 'left' || file.orientation === 'right';
      const uri = file.filePath.startsWith('file://') ? file.filePath : `file://${file.filePath}`;
      // 저장은 기다리지 않고 바로 다음 장을 찍을 수 있게 한다. 실패만 한 줄로 알린다.
      void onCaptured({ id: `scene-${Date.now()}`, uri, width: sideways ? file.height : file.width, height: sideways ? file.width : file.height, selfie: facing === 'front',
        tilt: { rollDegrees: tilt.rollDegrees, pitchDownDegrees: tilt.pitchDownDegrees },
        ...(recommend && pick && facing === 'back' ? { composition: pick } : {}) })
        .then((problem) => { if (problem) setNotice(problem); });
    } catch { setNotice('촬영하지 못했어요. 잠시 뒤 다시 눌러 주세요.'); }
    finally { lock.current = false; setBusy(false); }
  }
  const captureRef = useRef(capture); captureRef.current = capture;

  function pressShutter() {
    if (countdownTimer.current != null) { stopCountdown(); return; }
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
  // 숫자는 예랑님이 2026-12-19 저녁에 보낸 기본 카메라 화면 그림에서 잰 값이다(DESIGN.md 4번).
  const bottomHeight = Math.max(width * 0.477, 150 + insets.bottom);
  const previewTop = Math.max(0, Math.min(width * 0.3625, height - previewHeight - bottomHeight));
  const round = width * 0.11;
  const unit = { round: { width: round, height: round, borderRadius: round / 2 }, shutter: width * 0.181, inner: width * 0.156 };
  const pill = { height: width * 0.08, thumb: width * 0.058, lens: width * 0.088 };
  // 알약은 카메라 화면 바로 위에 뜬다. 위 띠가 좁은 폰에서는 상태 표시줄 아래로 내린다.
  const pillTop = Math.max(insets.top + 2, previewTop - width * 0.153);
  // 그림처럼 1배가 늘 화면 한가운데 온다. 나머지 배율은 그 양옆에 선다.
  const lensShift = ((lenses.length - 1) / 2 - Math.max(0, lenses.findIndex((lens) => lens.label === '1'))) * pill.lens;
  const iconTurn = { transform: [{ rotate: `${scene.rotation}deg` }] };
  const phrase = facing === 'front' ? (selfieOn ? shown?.phrase ?? null : null)
    : guiding || (recommend && guideOn) ? shown?.phrase ?? null
      : guideOn && reading && reading.status !== 'ready' ? readingPhrase(reading) : null;

  return <View style={s.root}>
    <View style={[s.preview, { top: previewTop, width, height: previewHeight }]} {...pinchResponder.panHandlers}>
      {hasPermission && device ? <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={outputs} mirrorMode={facing === 'front' ? 'on' : 'off'} zoom={switching ? undefined : activeZoom} resizeMode="cover"
        ref={camera} onConfigured={() => setConnectedId(device.id)}
        onStarted={() => setRunning(true)} onStopped={() => { setRunning(false); live.current.session?.reset(); setShown(null); setLimb(null); }}
        onInterruptionStarted={(reason) => {
          // 다른 앱에 다녀오거나 전화가 오면 장면이 끊긴다. 마지막 안내나 초록불, 타이머가 남아 있으면 안 된다.
          stopCountdown(); live.current.session?.reset(); setShown(null); setLimb(null);
          if (reason === 'video-device-not-available-due-to-system-pressure') setNotice(HOT_NOTICE);
        }}
        onInterruptionEnded={() => setNotice((old) => (old === HOT_NOTICE ? '' : old))}
        onError={(error) => { console.warn('camera error', error.message); setConnectedId(null); setNotice('카메라에 문제가 생겼어요. 뒤로 갔다가 다시 열어 주세요.'); }} />
        : <View style={s.permission}>
          <Text style={s.permissionTitle}>{hasPermission ? '사용할 카메라를 찾지 못했어요' : '카메라를 허용해 주세요'}</Text>
          {!hasPermission && <Pressable accessibilityRole="button" onPress={() => { void (canRequestPermission ? requestPermission() : Linking.openSettings()); }} style={s.permissionButton}>
            <Text style={s.permissionButtonText}>{canRequestPermission ? '허용하기' : '설정 열기'}</Text>
          </Pressable>}
        </View>}
      {/* 카메라 화면은 손가락을 하나만 받는다. 그래서 그 위에 투명한 판을 덮어 두 손가락 확대와 눌러서 초점 맞추기를 받는다. */}
      {hasPermission && device && <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={(event) => focusAt(event.nativeEvent.locationX, event.nativeEvent.locationY)} />}
      {grid && !setupOn && <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {(['33.333%', '66.667%'] as const).map((at) => <React.Fragment key={at}><View style={[s.gridV, { left: at }]} /><View style={[s.gridH, { top: at }]} /></React.Fragment>)}
      </View>}
      {overlay && <ReferenceOverlay key={references.map((photo) => photo.uri).join('|')} references={references} />}
      <GuideLayer width={width} height={previewHeight} frameAspect={scene.aspect} rotation={scene.rotation} recipe={guiding ? recipe : null}
        phrase={overlay || setupOn ? null : phrase} ready={ready} rollDegrees={scene.roll} showLevel={level} limb={guiding ? limb : null} figure={guiding ? figure : null} face={selfieOn && !setupOn ? selfie.box : null} debug={debugOn && (guiding || selfieOn) ? debugText : null} />
      {setupOn && setup && <FaceCircle width={width} height={previewHeight} ring={setup.ring} phrase={phrase ?? SETUP_PHRASES.center} note={SETUP_NOTE} toward={setup.toward} done={setup.step === 'done'} />}
      {overlay && phrase && <View pointerEvents="none" style={s.lowPhraseRow}><Text style={[s.lowPhrase, ready && { backgroundColor: '#30D158', color: '#06210D' }]}>{phrase}</Text></View>}
      {focusMark && <Animated.View pointerEvents="none" style={[s.focusMark, { width: width * 0.19, height: width * 0.19, left: focusMark.x - width * 0.095, top: focusMark.y - width * 0.095,
        opacity: focusFade, transform: [{ scale: focusFade.interpolate({ inputRange: [0, 1], outputRange: [1.35, 1] }) }] }]} />}
      {countdown != null && <View pointerEvents="none" style={s.countdownArea}><Text style={[s.countdown, iconTurn]}>{countdown}</Text></View>}
      {switching && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: blink }]} />
      {lenses.length > 1 && !setupOn && <View style={[s.lensRow, { bottom: width * 0.038, transform: [{ translateX: lensShift }] }]} pointerEvents="box-none" {...lensDragResponder.panHandlers}>{lenses.map((lens, index) => {
        const on = index === activeLensIndex(lenses, activeZoom);
        return <Pressable key={lens.label} accessibilityRole="button" accessibilityLabel={`${lens.label}배`} accessibilityState={{ selected: on }} hitSlop={8}
          onPress={() => onSettings({ zoom: lens.zoom })} style={[s.lens, { width: pill.lens, height: pill.lens, borderRadius: pill.lens / 2 }, on && s.lensOn]}><Text style={[s.lensText, { fontSize: width * 0.039 }, on && { color: YELLOW }, iconTurn]}>{on ? `${shownZoomLabel(lens, activeZoom, oneX)}×` : lens.label}</Text></Pressable>;
      })}</View>}
      {/* 알려 주는 동안에는 배율 단추를 치우고 맨 아래에 진행 막대만 둔다. */}
      {setupOn && setup && setup.step !== 'done' && <View pointerEvents="box-none" style={[s.cardBar, { bottom: width * 0.038 }]}>
        <View accessible accessibilityLabel={`${setupProgressLabel(setup.step === 'circle' ? setup.progress : 0)} · ${SETUP_NOTE}`} style={s.cardLabel}>
          <Text style={s.cardLabelText} numberOfLines={1}>{setupProgressLabel(setup.step === 'circle' ? setup.progress : 0)}</Text>
          <View style={s.setupTrack}><View style={[s.setupFill, { width: `${Math.round((setup.step === 'circle' ? setup.progress : 0) * 100)}%` }]} /></View>
        </View>
        {/* 오래 머물면 지금까지 모은 것으로 끝낼 수 있게 한다. 그 전에는 미루기만 할 수 있다. */}
        <Pressable accessibilityRole="button" accessibilityLabel={setup.stuck ? '여기까지만 하고 끝내기' : '나중에 하기'} hitSlop={8}
          onPress={() => endSetup(setup.stuck ? selfieSetup.finish(Date.now()).profile : null)} style={({ pressed }) => [s.setupSkip, pressed && s.pressed]}>
          <Text style={s.setupSkipText}>{setup.stuck ? '여기까지만' : '나중에'}</Text>
        </Pressable>
      </View>}
      {selfieOn && !setupOn && selfie.label && <View pointerEvents="box-none" style={[s.cardBar, { bottom: width * 0.038 + (lenses.length > 1 ? pill.lens + width * 0.028 : 0) }]}>
        {/* 길게 누르면 재고 있는 숫자가 한 줄로 뜬다. 화면 기록으로 숫자를 맞출 때 쓴다. */}
        <Pressable accessible accessibilityLabel={`지금 기준: ${selfie.label}`} accessibilityHint="길게 누르면 재고 있는 숫자를 보여 줘요" delayLongPress={600} onLongPress={() => onSettings({ debugOn: !debugOn })} style={s.cardLabel}>
          <Text style={s.cardLabelText} numberOfLines={1}>{selfie.label}</Text>
        </Pressable>
        {selfie.score != null && <View accessible accessibilityLabel={selfieScoreSpoken(selfie.score)} style={[s.score, selfie.score >= SCORE_OK && s.scoreOk]}>
          <Text style={[s.scoreText, selfie.score >= SCORE_OK && s.scoreTextOk]}>{selfieScoreLabel(selfie.score)}</Text>
        </View>}
      </View>}
      {theme && guideOn && facing === 'back' && <View pointerEvents="box-none" style={[s.cardBar, { bottom: width * 0.038 + (lenses.length > 1 ? pill.lens + width * 0.028 : 0) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="이전 구도" hitSlop={10} onPress={() => stepCard(-1)} style={({ pressed }) => [s.cardArrow, pressed && s.pressed]}><Icon name="chevron.left" fallback="‹" size={15} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`구도 고르기. 지금 ${shownCard ? names[shownCard.id] : CARD_PICKING_NAME}`} onPress={() => setPicker(true)} style={({ pressed }) => [s.cardLabel, pressed && s.pressed]}>
          <Text style={s.cardLabelText} numberOfLines={1}>{shownCard && cardWish == null && <Text style={{ color: YELLOW }}>추천  </Text>}{shownCard ? names[shownCard.id] : CARD_PICKING_NAME}</Text>
          <View style={s.cardDots}>{theme.cards.map((card) => <View key={card.id} style={[s.cardDot, card.id === shownCard?.id && s.cardDotOn]} />)}</View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="다음 구도" hitSlop={10} onPress={() => stepCard(1)} style={({ pressed }) => [s.cardArrow, pressed && s.pressed]}><Icon name="chevron.right" fallback="›" size={15} /></Pressable>
      </View>}
    </View>

    <View style={[s.topRow, { top: pillTop, height: pill.height }]} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="이전 화면으로" hitSlop={12} onPress={onBack} style={s.backButton}><Icon name="chevron.left" fallback="‹" size={20} /></Pressable>
      <View style={s.topRight} pointerEvents="box-none">
        {timer > 0 && <View style={[s.topTimer, iconTurn]}><Icon name="timer" fallback="T" size={18} color={YELLOW} /><Text style={s.topTimerText}>{timer}</Text></View>}
        <View style={[s.pill, { height: pill.height, borderRadius: pill.height / 2, paddingHorizontal: width * 0.022, gap: width * 0.034 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={theme ? '테마 구도 고르기' : recommend ? '추천 구도 고르기' : '레퍼런스 사진 보기'} hitSlop={8} onPress={() => setPicker(true)}
            style={({ pressed }) => [!recommend && s.pillThumb, { width: pill.thumb, height: pill.thumb, borderRadius: pill.thumb / 2 }, s.center, pressed && s.pressed]}>
            {recommend || !active ? <View style={iconTurn}><Icon name="person.crop.rectangle" fallback="人" size={width * 0.05} color={(theme ? cardWish : wish.framing || wish.side) ? YELLOW : '#FFF'} /></View>
              : <Image source={{ uri: active.uri }} style={[{ width: pill.thumb, height: pill.thumb }, iconTurn]} resizeMode="cover" />}
          </Pressable>
          {device?.hasFlash && <Pressable accessibilityRole="button" accessibilityLabel={FLASH_LABELS[flash]} hitSlop={8} onPress={() => onSettings({ flash: next(FLASH_MODES, flash) })} style={({ pressed }) => [iconTurn, pressed && s.pressed]}>
            <Icon name={flash === 'off' ? 'bolt.slash.fill' : flash === 'auto' ? 'bolt.badge.automatic.fill' : 'bolt.fill'} fallback="⚡" size={width * 0.044} color={flash === 'on' ? YELLOW : '#FFF'} />
          </Pressable>}
          {!recommend && <Pressable accessibilityRole="button" accessibilityLabel="레퍼런스 겹쳐보기" accessibilityState={{ selected: overlay }} hitSlop={8} onPress={() => onSettings({ overlay: !overlay })} style={({ pressed }) => [iconTurn, pressed && s.pressed]}>
            <Icon name="square.on.square" fallback="▣" size={width * 0.044} color={overlay ? YELLOW : '#FFF'} />
          </Pressable>}
          <Pressable accessibilityRole="button" accessibilityLabel="촬영 설정 열기" hitSlop={8} onPress={() => setPanel(true)} style={({ pressed }) => [s.dots, pressed && s.pressed]}>
            {[0, 1, 2, 3, 4, 5].map((dot) => <View key={dot} style={s.dot} />)}
          </Pressable>
        </View>
      </View>
    </View>

    {notice ? <Pressable accessibilityRole="alert" onPress={() => { if (notice === SAVE_DENIED_NOTICE) void Linking.openSettings(); setNotice(''); }} style={[s.notice, { bottom: bottomHeight + 60 }]}><Text style={s.noticeText}>{notice}</Text></Pressable> : null}

    <View style={[s.bottom, { height: bottomHeight }]} pointerEvents="box-none">
      <View style={[s.row, { top: width * 0.127 - unit.shutter / 2, height: unit.shutter, justifyContent: 'center' }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={countdown != null ? '타이머 멈추기' : '사진 찍기'} accessibilityState={{ disabled: !cameraReady, busy }}
          disabled={!cameraReady || busy} onPress={pressShutter}
          style={[s.shutter, { width: unit.shutter, height: unit.shutter, borderRadius: unit.shutter / 2 }, ready && { borderColor: '#30D158', backgroundColor: '#30D158' }]}>
          {({ pressed }) => <View style={[s.shutterInner, { width: unit.inner, height: unit.inner, borderRadius: countdown != null ? 12 : unit.inner / 2 },
            countdown != null && { width: unit.inner * 0.5, height: unit.inner * 0.5, backgroundColor: '#FF453A' }, (!cameraReady || busy) && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.9 }] }]}>
            {busy && <ActivityIndicator color="#333" />}
          </View>}
        </Pressable>
      </View>
      <View style={[s.row, { top: width * 0.346 - round / 2, height: round }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="방금 찍은 사진 보기" accessibilityState={{ disabled: !lastShot }} disabled={!lastShot} onPress={onOpenShot} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          {lastShot && <Image source={{ uri: lastShot.uri }} style={[unit.round, iconTurn]} resizeMode="cover" />}
        </Pressable>
        <View style={[s.modes, { height: round, borderRadius: round / 2, width: width * 0.397 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="영상 모드" onPress={() => setNotice(VIDEO_NOTICE)} style={s.modeOff}><Text style={[s.modeText, { color: '#FFF', fontSize: width * 0.0325 }]}>VIDEO</Text></Pressable>
          <View accessibilityRole="button" accessibilityLabel="사진 모드" accessibilityState={{ selected: true }} style={[s.modeOn, { height: round - 6, borderRadius: round / 2, width: width * 0.2 }]}><Text style={[s.modeText, { fontSize: width * 0.0325 }]}>PHOTO</Text></View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="앞뒤 카메라 바꾸기" disabled={busy || switching || countdown != null}
          onPress={() => { setFocusMark(null); setFacing(facing === 'back' ? 'front' : 'back'); }} style={({ pressed }) => [s.round, unit.round, pressed && s.pressed]}>
          <View style={iconTurn}><Icon name="arrow.triangle.2.circlepath" fallback="↻" size={round * 0.5} /></View>
        </Pressable>
      </View>
    </View>

    <Sheet visible={panel} onClose={() => setPanel(false)}>
      <View style={s.tiles}>
        {device?.hasFlash && <Tile icon="bolt.fill" fallback="⚡" label={FLASH_LABELS[flash]} on={flash !== 'off'} onPress={() => onSettings({ flash: next(FLASH_MODES, flash) })} />}
        <Tile icon="timer" fallback="T" label={timer ? `타이머 ${timer}초` : '타이머 끔'} on={timer > 0} onPress={() => onSettings({ timer: next(TIMERS, timer) })} />
        <Tile icon="grid" fallback="#" label="격자" on={grid} onPress={() => onSettings({ grid: !grid })} />
        <Tile icon="level" fallback="—" label="수평" on={level} onPress={() => onSettings({ level: !level })} />
        <Tile icon="text.bubble" fallback="말" label="실시간 안내" on={guideOn} onPress={() => onSettings({ guideOn: !guideOn })} />
        {!recommend && <Tile icon="figure.stand" fallback="人" label="포즈 안내" on={poseOn} onPress={() => onSettings({ poseOn: !poseOn })} />}
        {theme && <Tile icon="figure.stand" fallback="人" label="제안 포즈" on={figureOn} onPress={() => onSettings({ figureOn: !figureOn })} />}
        {!recommend && <Tile icon="square.on.square" fallback="▣" label="겹쳐보기" on={overlay} onPress={() => onSettings({ overlay: !overlay })} />}
        {selfieOn && <Tile icon="face.smiling" fallback="얼" label={profile ? '얼굴 다시 알리기' : '내 얼굴 알리기'} on={profile?.fitted === true} onPress={() => { setPanel(false); startSetup(); }} />}
        {__DEV__ && <Tile icon="number" fallback="1" label="숫자 보기" on={debugOn} onPress={() => onSettings({ debugOn: !debugOn })} />}
        {__DEV__ && onOpenProbe && <Tile icon="figure.stand" fallback="人" label="포즈 테스트" on={false} onPress={() => { setPanel(false); onOpenProbe(); }} />}
      </View>
      {facing === 'front' && <Text style={[s.pickerStatus, { marginTop: 10 }]} lineBreakStrategyIOS="hangul-word">{guideOn ? `${selfieTableBasis(SELFIES.photos, SELFIES.standard)}\n${selfieProfileNote(profile)}` : '실시간 안내를 켜면 셀카 안내가 나와요.'}</Text>}
    </Sheet>

    {theme && <Sheet visible={picker} onClose={() => setPicker(false)}>
      <Text style={s.wishTitle}>{themeName(theme.id)}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cardStrip} accessibilityRole="radiogroup">
        <CardTile name={AUTO_CARD_NAME} note="앱이 골라요" on={cardWish == null} shapes={null} onPress={() => { onSettings({ cardWish: null }); setPicker(false); }} />
        {theme.cards.map((card) => <CardTile key={card.id} name={names[card.id] ?? card.id} note={cardWish == null && card.id === shownCard?.id ? '지금 추천' : `사진 ${card.count}장`} on={cardWish === card.id}
          shapes={cardShapes(card)} onPress={() => { onSettings({ cardWish: card.id }); setPicker(false); }} />)}
      </ScrollView>
      <Text style={s.pickerStatus} lineBreakStrategyIOS="hangul-word">{FIGURE_NOTE}</Text>
      <Text style={[s.pickerStatus, { marginTop: 4 }]}>{themeBasis(theme.id, theme.photos)}</Text>
    </Sheet>}

    {recommend && !theme && <Sheet visible={picker} onClose={() => setPicker(false)}>
      <Text style={s.wishTitle}>{pick ? `지금 구도: ${compositionName(pick)}` : wish.framing || wish.side ? CHOSEN_PHRASE : PICKING_PHRASE}</Text>
      <Choices label="얼마나 나오게" options={FRAMING_IDS.filter((id) => COMPOSITION_TABLE.framings[id])} names={FRAMING_NAMES} chosen={wish.framing} onChoose={(framing) => onSettings({ wish: { ...wish, framing } })} />
      {COMPOSITION_TABLE.sideShift != null && <Choices label="사람 자리" options={SIDES} names={SIDE_NAMES} chosen={wish.side} onChoose={(side) => onSettings({ wish: { ...wish, side } })} />}
      <Text style={s.pickerStatus}>{recommendBasis(COMPOSITION_TABLE.photos)}</Text>
    </Sheet>}

    {active && !recommend && <Sheet visible={picker} onClose={() => setPicker(false)}>
      <Image source={{ uri: active.uri }} style={{ width: '100%', height: height * 0.4 }} resizeMode="contain" accessibilityLabel="지금 따라 찍는 레퍼런스" />
      <Text style={s.pickerStatus}>{cautionPhrase(reading) ?? (reading?.status === 'ready' ? FOLLOWING_PHRASE : readingPhrase(reading))}</Text>
      {references.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pickerStrip}>
        {references.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`레퍼런스 ${index + 1} 고르기`} accessibilityState={{ selected: photo.id === active.id }}
          onPress={() => onSelect(photo.id)} style={[s.pickerThumb, photo.id === active.id && { borderColor: YELLOW }]}><Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /></Pressable>)}
      </ScrollView>}
    </Sheet>}
  </View>;
}

function touchDistance(touches: readonly { pageX: number; pageY: number }[]): number {
  const [first, second] = touches;
  return first && second ? Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY) : 0;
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

const SIDES: Side[] = ['left', 'center', 'right'];
/** 옆으로 이만큼(화면 점) 가면 넘기기로 받고, 이만큼 넘게 가서 손을 떼면 구도를 바꾼다. */
const SWIPE_START = 24, SWIPE_DISTANCE = 56;
const CARD_THUMB = { width: 84, height: 112 };

/** 테마의 대표 구도 한 장. 사진 대신 제안 포즈 그림을 작은 3:4 틀에 그린다. */
function CardTile({ name, note, on, shapes, onPress }: { name: string; note: string; on: boolean; shapes: FigureShape[] | null; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={`${name}, ${note}`} accessibilityState={{ checked: on }} onPress={onPress} style={({ pressed }) => [s.cardTile, pressed && s.pressed]}>
    <View style={[s.cardThumb, CARD_THUMB, on && { borderColor: YELLOW }]}>
      {shapes ? <PoseFigure shapes={shapes} width={CARD_THUMB.width - 4} height={CARD_THUMB.height - 4} opacity={0.92} /> : <Icon name="sparkles" fallback="A" size={26} />}
    </View>
    <Text style={[s.cardTileName, on && { color: YELLOW }]} numberOfLines={2}>{name}</Text>
    <Text style={s.cardTileNote} numberOfLines={1}>{note}</Text>
  </Pressable>;
}

/** 한 줄 고르기. 맨 앞의 "자동"은 앱이 고르게 둔다. */
function Choices<T extends string>({ label, options, names, chosen, onChoose }: { label: string; options: readonly T[]; names: Record<T, string>; chosen: T | null; onChoose: (id: T | null) => void }) {
  return <View style={s.choices}>
    <Text style={s.choicesLabel}>{label}</Text>
    <View accessibilityRole="radiogroup" style={s.choicesRow}>{[null, ...options].map((id) => {
      const on = id === chosen, name = id == null ? '자동' : names[id];
      return <Pressable key={id ?? 'auto'} accessibilityRole="radio" accessibilityLabel={`${label} ${name}`} accessibilityState={{ checked: on }} onPress={() => onChoose(id)} style={({ pressed }) => [s.choice, on && s.choiceOn, pressed && s.pressed]}>
        <Text style={[s.choiceText, on && s.choiceTextOn]}>{name}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

function Tile({ icon, fallback, label, on, onPress }: { icon: IconName; fallback: string; label: string; on: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [s.tile, pressed && s.pressed]}>
    <View style={s.tileCircle}><Icon name={icon} fallback={fallback} size={28} color={on ? YELLOW : '#FFF'} /></View>
    <Text style={s.tileText}>{label}</Text>
  </Pressable>;
}

/** 그림의 격자선은 화면 점 두 개 굵기다. */
const gridLine = 2 / PixelRatio.get();
const s = StyleSheet.create({
  flex: { flex: 1 }, root: { flex: 1, backgroundColor: '#000' }, pressed: { opacity: 0.6 },
  preview: { position: 'absolute', left: 0, overflow: 'hidden', backgroundColor: '#111' },
  gridV: { position: 'absolute', top: 0, bottom: 0, width: gridLine, backgroundColor: '#FFFFFF80' }, gridH: { position: 'absolute', left: 0, right: 0, height: gridLine, backgroundColor: '#FFFFFF80' },
  permission: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }, permissionTitle: { color: '#FFF', fontSize: 17, fontWeight: '600' },
  permissionButton: { paddingHorizontal: 24, paddingVertical: 13, borderRadius: 24, backgroundColor: '#FFF' }, permissionButtonText: { fontSize: 15, fontWeight: '600', color: '#000' },
  lowPhraseRow: { position: 'absolute', bottom: 66, left: 0, right: 0, alignItems: 'center' }, lowPhrase: { overflow: 'hidden', color: '#FFF', backgroundColor: '#000000A6', fontSize: 20, fontWeight: '700', paddingHorizontal: 18, paddingVertical: 9, borderRadius: 22 },
  focusMark: { position: 'absolute', borderWidth: 1, borderColor: YELLOW },
  countdownArea: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, countdown: { color: '#FFF', fontSize: 130, fontWeight: '200' },
  lensRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  lens: { alignItems: 'center', justifyContent: 'center' }, lensOn: { backgroundColor: '#00000080' }, lensText: { color: '#FFF', fontWeight: '500' },
  topRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 14, paddingRight: '3.7%' }, backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 12 }, pill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1F1F21' }, pillThumb: { overflow: 'hidden', backgroundColor: '#3A3A3C' }, topTimer: { flexDirection: 'row', alignItems: 'center', gap: 3 }, topTimerText: { color: YELLOW, fontSize: 14, fontWeight: '600' },
  notice: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', backgroundColor: '#2C2C2EF2', borderRadius: 14, paddingHorizontal: 18, paddingVertical: 12 }, noticeText: { color: '#FFF', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 }, row: { position: 'absolute', left: '7.65%', right: '7.65%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F1F21', overflow: 'hidden' },
  dots: { width: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 2 }, dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFF' },
  shutter: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#6E6E70', backgroundColor: '#333335' }, shutterInner: { backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  modes: { backgroundColor: '#141416', paddingHorizontal: 3, flexDirection: 'row', alignItems: 'center' }, modeOff: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  modeOn: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#1E2424', borderWidth: 1, borderColor: '#5A5F5F' }, modeText: { color: YELLOW, fontWeight: '500', letterSpacing: 0.4 },
  sheet: { marginHorizontal: 6, marginBottom: 6, borderRadius: 38, backgroundColor: '#1C1C1E', paddingHorizontal: 22, paddingTop: 10 }, handle: { width: 38, height: 5, borderRadius: 3, backgroundColor: '#8E8E93', alignSelf: 'center', marginBottom: 22 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 24 }, tile: { width: '33.333%', alignItems: 'center', gap: 9 }, tileCircle: { width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0000008C' }, tileText: { color: '#FFF', fontSize: 13 },
  cardBar: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  cardArrow: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000099' },
  cardLabel: { minWidth: 150, maxWidth: '68%', paddingHorizontal: 14, paddingTop: 6, paddingBottom: 5, borderRadius: 17, alignItems: 'center', backgroundColor: '#00000099' },
  cardLabelText: { color: '#FFF', fontSize: 14, fontWeight: '600' }, cardDots: { flexDirection: 'row', gap: 4, marginTop: 4 },
  setupTrack: { alignSelf: 'stretch', height: 3, borderRadius: 2, marginTop: 5, marginBottom: 1, backgroundColor: '#FFFFFF40', overflow: 'hidden' }, setupFill: { height: 3, backgroundColor: YELLOW },
  setupSkip: { height: 34, paddingHorizontal: 13, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000099' }, setupSkipText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  score: { minWidth: 52, height: 30, paddingHorizontal: 10, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000099' }, scoreOk: { backgroundColor: '#30D158' },
  scoreText: { color: '#FFF', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] }, scoreTextOk: { color: '#06210D' },
  cardDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF55' }, cardDotOn: { backgroundColor: '#FFD60A' },
  cardStrip: { gap: 10, paddingHorizontal: 4, paddingBottom: 14 }, cardTile: { width: 92, alignItems: 'center' },
  cardThumb: { borderRadius: 12, borderWidth: 2, borderColor: 'transparent', backgroundColor: '#3A3A3C', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cardTileName: { color: '#FFF', fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 6 }, cardTileNote: { color: '#FFFFFF99', fontSize: 11, textAlign: 'center', marginTop: 2 },
  center: { alignItems: 'center', justifyContent: 'center' }, wishTitle: { color: '#FFF', fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 20 },
  choices: { marginBottom: 18 }, choicesLabel: { color: '#AEAEB2', fontSize: 14, marginBottom: 9 }, choicesRow: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0000008C' }, choiceOn: { backgroundColor: YELLOW }, choiceText: { color: '#FFF', fontSize: 15, fontWeight: '500' }, choiceTextOn: { color: '#1C1C1E', fontWeight: '700' },
  pickerStatus: { color: '#FFF', fontSize: 14, lineHeight: 20, textAlign: 'center', marginVertical: 14 }, pickerStrip: { gap: 8 }, pickerThumb: { width: 54, height: 70, borderRadius: 8, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' },
});
