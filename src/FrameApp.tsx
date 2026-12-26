import React, { useEffect, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library/legacy';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { COMPOSITION_TABLE } from './domain/composition-table';
import { COMPOSITION_CONFIG, compositionRecipe } from './domain/compositions';
import { DEFAULT_GUIDANCE_CONFIG } from './domain/guidance';
import { focalLengthFrom } from './domain/lens';
import { cardNames, compositionName, selfieTableBasis, themeName } from './domain/phrases';
import { afterTry, SAVE_DENIED_NOTICE, SAVE_FAILED_NOTICE, waitFor, type WaitingPhoto } from './domain/save-queue';
import { SELFIES } from './domain/selfie-table';
import { initialSession, MAX_REFERENCES, MIN_REFERENCES, sessionReducer } from './domain/session';
import { cardShapes, framingShapes, type FigureShape } from './domain/theme-figure';
import { THEMES } from './domain/theme-table';
import { THEME_CONFIG, themeRecipe, type ThemePick } from './domain/themes';
import AnalysisPanel from './AnalysisPanel';
import CaptureScreen, { DEFAULT_CAMERA_SETTINGS } from './CaptureScreen';
import PoseFigure from './PoseFigure';
import ReferenceCheck from './ReferenceCheck';
import { loadReferences, saveReferences } from './services/reference-store';
import { useReferenceReadings } from './useReferenceReadings';
import { useShotReview } from './useShotReview';
import VisionCameraProbe from './VisionCameraProbe';
import type { AnalysisResult } from './domain/analysis';

/**
 * 서버 AI(Gemini) 분석. 느리고 부정확해서 꺼 둔다(DESIGN.md 3번). 코드는 지우지 않고 남겨 둔다.
 * 켜면 사진이 서버로 가므로 첫 화면의 안내 문구도 함께 바꿔야 한다.
 */
const CLOUD_ANALYSIS_ENABLED: boolean = false;

const c = { ink: '#262722', muted: '#777B70', paper: '#F7F6F0', line: '#DFE1D5', accent: '#C34D31', soft: '#EEEDE4' };

function Button({ title, onPress, disabled, secondary, busy, dimWhenDisabled = true }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; busy?: boolean; dimWhenDisabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled || !!busy, busy }} disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [s.button, secondary && s.secondaryButton, ((disabled && dimWhenDisabled) || busy) && s.disabled, pressed && s.pressed]}>
    {busy ? <ActivityIndicator color={secondary ? c.ink : '#FFF'} /> : <Text style={[s.buttonText, secondary && s.secondaryText]}>{title}</Text>}
  </Pressable>;
}

const themeOf = (id: string | null | undefined) => THEMES.find((theme) => theme.id === id) ?? null;
/** 테마 없이 찍는 추천 구도의 그림. 전신 구도의 평균 몸이다. */
const ANYWHERE_SHAPES = framingShapes(COMPOSITION_TABLE, 'full');
const THEME_THUMB = { width: 104, height: 138 };

/** 첫 화면의 테마 한 칸. 사진 대신 그 테마에서 가장 많이 나온 구도를 사람 그림으로 보여 준다. */
function ThemeTile({ name, note, label, shapes, disabled, onPress }: { name: string; note: string; label?: string; shapes: readonly FigureShape[]; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label ?? `${name} 테마로 찍기`}, ${note}`} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.themeTile, pressed && s.pressed]}>
    <View style={[s.themeThumb, THEME_THUMB]}><PoseFigure shapes={shapes} width={THEME_THUMB.width} height={THEME_THUMB.height} color="#F7F6F0" opacity={0.9} /></View>
    <Text style={s.themeName} numberOfLines={1}>{name}</Text>
    <Text style={s.themeNote} numberOfLines={1}>{note}</Text>
  </Pressable>;
}

function FrameApp() {
  // 앱이 꺼졌다 켜져도 고른 레퍼런스가 남아 있게, 폰에 적어 둔 목록에서 시작한다.
  const [restored] = useState(loadReferences);
  const [session, dispatch] = useReducer(sessionReducer, { ...initialSession, references: restored.photos });
  const [cameraSettings, setCameraSettings] = useState(DEFAULT_CAMERA_SETTINGS);
  const [visionProbe, setVisionProbe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [activeId, setActiveId] = useState<string | null>(restored.activeId);
  /** 앨범에 저장한 촬영 사진. 찍을 때 바로 저장하고, 실패한 사진만 비교 화면에서 다시 저장한다. */
  const [savedUris, setSavedUris] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [analysis, setAnalysis] = useState<{ key: string; result: AnalysisResult } | null>(null);
  const lock = useRef(false);
  const { width } = useWindowDimensions();
  const tileWidth = (Math.min(width, 640) - 68) / 3;
  const { stage, mode, references, scene } = session;
  const recommend = mode === 'recommend';
  const theme = recommend ? themeOf(session.themeId) : null;
  /** 방금 찍은 사진이 따라간 테마. 찍은 뒤 테마를 바꿔도 그때의 구도와 견준다. */
  const shotTheme = themeOf(scene?.composition?.themeId);
  const analysisKey = JSON.stringify([references.map(p => p.uri), scene?.uri]);
  const currentAnalysis = analysis?.key === analysisKey ? analysis.result : null;
  const active = references.find((photo) => photo.id === activeId) ?? references[0];
  const readings = useReferenceReadings(references, (id, photo) => dispatch({ type: 'replace', id, photo }));
  const enough = references.length >= MIN_REFERENCES;
  const activeReading = active ? readings[active.uri] : undefined;
  // 추천 구도로 찍은 사진은 그때의 구도와, 나머지는 고른 레퍼런스와 견준다.
  const compareWith = !recommend ? (activeReading?.status === 'ready' ? activeReading.recipe : null)
    : !scene?.composition ? null
      : scene.composition.themeId != null ? (shotTheme && scene.composition.cardId != null ? themeRecipe(scene.composition as ThemePick, shotTheme) : null)
        : compositionRecipe(scene.composition, COMPOSITION_TABLE);
  const shotName = !scene?.composition ? null : shotTheme ? `${themeName(shotTheme.id)} · ${cardNames(shotTheme.cards)[scene.composition.cardId ?? ''] ?? compositionName(scene.composition)}` : compositionName(scene.composition);
  const review = useShotReview(stage === 'review' && !scene?.selfie ? scene : null, compareWith,
    recommend ? (shotTheme ? THEME_CONFIG : COMPOSITION_CONFIG) : { ...DEFAULT_GUIDANCE_CONFIG, checkPose: cameraSettings.poseOn });

  // 처음 불러온 목록 그대로면 다시 적지 않는다.
  const savedList = useRef(restored);
  useEffect(() => {
    if (savedList.current.photos === references && savedList.current.activeId === activeId) return;
    savedList.current = { photos: references, activeId };
    void saveReferences(references, activeId);
  }, [references, activeId]);

  useEffect(() => {
    setNotice(''); setConfirmReset(false);
    setVisionProbe(false);
  }, [stage]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (lock.current) return true;
      if (stage === 'references') return false;
      dispatch({ type: 'back' }); return true;
    });
    return () => sub.remove();
  }, [stage]);

  async function pickPhotos() {
    if (lock.current) return;
    if (references.length >= MAX_REFERENCES) { setNotice('레퍼런스는 최대 10장까지 담을 수 있어요.'); return; }
    lock.current = true; setBusy(true); setNotice('');
    try {
      // The system picker grants access to selected photos; no broad library read permission is needed.
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_REFERENCES - references.length, orderedSelection: true, quality: 1, exif: true });
      if (!result.canceled) dispatch({ type: 'add', photos: result.assets.map((asset) => ({ id: asset.assetId ?? asset.uri, uri: asset.uri, width: asset.width, height: asset.height, focalLength35mm: focalLengthFrom(asset.exif) })) });
    } catch { setNotice('사진을 불러오지 못했어요. 사진 접근 설정을 확인하고 다시 선택해 주세요.'); }
    finally { lock.current = false; setBusy(false); }
  }

  const saved = scene != null && savedUris.includes(scene.uri);

  // 앨범에 아직 못 넣은 사진. 찍은 사진은 한 장도 빠지면 안 되므로 여기 두었다가 다시 저장한다(DESIGN.md 4번의 "결과").
  const waiting = useRef<WaitingPhoto[]>([]);
  const saveLine = useRef<Promise<string | null>>(Promise.resolve(null));

  /** 기다리는 사진을 찍은 순서대로 모두 앨범에 넣는다. ask가 false면 허용 창을 띄우지 않고, 이미 허용돼 있을 때만 넣는다. */
  async function saveWaiting(ask: boolean): Promise<string | null> {
    if (!waiting.current.length) return null;
    try {
      const access = ask ? await MediaLibrary.requestPermissionsAsync(true, ['photo']) : await MediaLibrary.getPermissionsAsync(true, ['photo']);
      if (!access.granted) return SAVE_DENIED_NOTICE;
    } catch { return SAVE_FAILED_NOTICE; }
    let problem: string | null = null;
    for (const { uri } of [...waiting.current]) {
      let ok = true;
      try { await MediaLibrary.saveToLibraryAsync(uri); } catch { ok = false; problem = SAVE_FAILED_NOTICE; }
      waiting.current = afterTry(waiting.current, uri, ok);
      if (ok) setSavedUris((old) => old.includes(uri) ? old : [...old, uri]);
    }
    return problem;
  }

  /**
   * 앨범에 저장한다. 실패하면 사람에게 보여 줄 한 줄을 돌려준다. 전에 저장하지 못한 사진도 이때 함께 넣는다.
   * 한 번에 하나씩만 돌게 줄을 세운다(연달아 찍어도 같은 사진이 두 번 들어가지 않게).
   */
  function saveToAlbum(uri: string | null, ask = true): Promise<string | null> {
    if (Platform.OS === 'web') return Promise.resolve('앨범 저장은 휴대폰 앱에서만 돼요.');
    if (uri) waiting.current = waitFor(waiting.current, uri);
    const turn = saveLine.current.then(() => saveWaiting(ask));
    saveLine.current = turn;
    return turn;
  }

  // 설정에서 사진 추가를 허용하고 돌아오면, 그동안 저장하지 못한 사진을 바로 넣는다.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active' && waiting.current.length) void saveToAlbum(null, false); });
    return () => sub.remove();
  }, []);

  async function savePhoto() {
    if (!scene || saved || lock.current) return;
    lock.current = true; setBusy(true); setNotice('');
    const problem = await saveToAlbum(scene.uri);
    setNotice(problem ?? '휴대폰 사진 앨범에 저장했어요.');
    lock.current = false; setBusy(false);
  }

  function strip() {
    return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
      {references.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`레퍼런스 ${index + 1}과 비교`} accessibilityState={{ selected: photo.id === active?.id }}
        onPress={() => setActiveId(photo.id)} style={[s.stripPhoto, photo.id === active?.id && s.stripActive]}>
        <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /><Text style={s.photoNumber}>{String(index + 1).padStart(2, '0')}</Text>
      </Pressable>)}
    </ScrollView>;
  }

  function screenTitle(title: string, subtitle: string) {
    return <View style={s.titleRow}>
      <Pressable accessibilityRole="button" accessibilityLabel="이전 화면으로" disabled={busy} onPress={() => dispatch({ type: 'back' })} hitSlop={10} style={s.back}><Text style={s.backText}>←</Text></Pressable>
      <View style={s.flex}><Text style={s.screenTitle}>{title}</Text><Text style={s.caption}>{subtitle}</Text></View>
    </View>;
  }

  if (stage === 'camera' && (active || recommend)) return <View style={{ flex: 1, backgroundColor: '#000' }}>
    <StatusBar style="light" />
    {visionProbe ? <SafeAreaView style={{ flex: 1 }}><VisionCameraProbe onClose={() => setVisionProbe(false)} /></SafeAreaView>
      : <CaptureScreen recommend={recommend} theme={theme} startFront={session.selfie} references={references} active={active} reading={activeReading} lastShot={scene} settings={cameraSettings} onSettings={(change) => setCameraSettings((old) => ({ ...old, ...change }))} onSelect={setActiveId}
        onCaptured={(photo) => { dispatch({ type: 'captured', photo }); return saveToAlbum(photo.uri); }}
        onOpenShot={() => dispatch({ type: 'open-review' })} onBack={() => dispatch({ type: 'back' })}
        onOpenProbe={__DEV__ ? () => setVisionProbe(true) : undefined} />}
  </View>;

  return <SafeAreaView style={s.safe}>
    <StatusBar style="dark" />
    <View style={s.container}>

      {stage === 'references' && <ScrollView key="references" contentContainerStyle={[s.content, !references.length && s.emptyContent]} showsVerticalScrollIndicator={false}>
        <View style={s.startHeading}><Text style={s.startTitle}>레퍼런스 고르기</Text>{references.length > 0 && <Text style={s.counter}>{references.length}<Text style={s.counterMuted}> / {MAX_REFERENCES}</Text></Text>}</View>
        <Text style={s.startCaption}>따라 찍고 싶은 사진을 골라 주세요. 인스타 캡처도 돼요.</Text>
        <View style={s.photoGrid}>{references.map((photo, index) => <View key={photo.id} style={[s.photoTile, { width: tileWidth, height: tileWidth * 1.28 }]}>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={`선택한 레퍼런스 ${index + 1}`} />
          <Text style={s.photoNumber}>{String(index + 1).padStart(2, '0')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`레퍼런스 ${index + 1} 삭제`} disabled={busy} onPress={() => dispatch({ type: 'remove', id: photo.id })} style={s.remove}><Text style={s.removeText}>×</Text></Pressable>
        </View>)}
          {references.length < MAX_REFERENCES && <Pressable accessibilityRole="button" accessibilityLabel="레퍼런스 사진 추가" disabled={busy} onPress={pickPhotos} style={({ pressed }) => [s.addTile, { width: references.length ? tileWidth : '100%', height: references.length ? tileWidth * 1.28 : 200 }, pressed && s.pressed]}>
            {busy ? <ActivityIndicator color={c.accent} /> : <Text style={s.plus}>+</Text>}<Text style={[s.addText, !references.length && s.addTextLarge]}>{references.length ? '추가하기' : '앨범에서 사진 선택'}</Text>
          </Pressable>}
        </View>
        {references.length > 1 && (confirmReset ? <View style={s.resetBox}><Text style={s.startCaption}>고른 사진 {references.length}장을 목록에서 모두 뺄까요? 앨범 사진은 그대로 있어요.</Text><View style={s.resetActions}>
          <Pressable accessibilityRole="button" onPress={() => setConfirmReset(false)} style={s.link}><Text style={s.clearText}>취소</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => { setConfirmReset(false); dispatch({ type: 'reset' }); }} style={s.link}><Text style={[s.clearText, { color: c.accent }]}>모두 빼기</Text></Pressable>
        </View></View> : <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmReset(true)} style={s.link}><Text style={s.clearText}>모두 비우기</Text></Pressable>)}
        <View style={s.themeBox}>
          <Text style={s.themeHeading}>레퍼런스 없이 테마로 찍기</Text>
          <Text style={s.themeCaption}>장소를 누르면 바로 카메라가 열려요.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.themeStrip}>
            {THEMES.map((one) => one.cards[0] && <ThemeTile key={one.id} name={themeName(one.id)} note={`사진 ${one.photos}장 기준`} shapes={cardShapes(one.cards[0])} disabled={busy}
              onPress={() => { setCameraSettings((old) => ({ ...old, cardWish: null })); dispatch({ type: 'open-theme', themeId: one.id }); }} />)}
            <ThemeTile name="아무 데서나" label="테마 없이 추천 구도로 찍기" note={`사진 ${COMPOSITION_TABLE.photos}장 기준`} shapes={ANYWHERE_SHAPES} disabled={busy} onPress={() => dispatch({ type: 'open-recommend' })} />
          </ScrollView>
          <Text style={s.recommendNote} lineBreakStrategyIOS="hangul-word">인플루언서 사진을 재서 만든 구도로 안내해요. 그림은 제안 포즈예요.</Text>
        </View>
        <View style={s.themeBox}>
          <Text style={s.themeHeading}>셀카 찍기</Text>
          <Text style={s.themeCaption} lineBreakStrategyIOS="hangul-word">앞 카메라가 켜져요. 처음에 고개를 천천히 한 바퀴 돌려 얼굴을 알려 주면(10초쯤) 그 얼굴에 맞게 폰 높이, 거리, 얼굴 각도를 한 줄씩 알려 줘요. 기준에 95% 넘게 가까워지면 OK가 떠요. 얼굴을 알려 줄 때 사진은 안 찍어요.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="셀카 카메라 열기" disabled={busy} onPress={() => dispatch({ type: 'open-selfie' })} style={({ pressed }) => [s.selfieButton, pressed && s.pressed]}>
            <Text style={s.selfieButtonText}>셀카 카메라 열기</Text>
          </Pressable>
          <Text style={s.recommendNote} lineBreakStrategyIOS="hangul-word">{selfieTableBasis(SELFIES.photos, SELFIES.standard)}</Text>
        </View>
        <Text style={s.privacyNote}>사진은 폰 안에서만 읽고, 밖으로 보내지 않아요.</Text>
      </ScrollView>}

      {stage === 'check' && active && <View key="check" style={[s.content, { flex: 1, paddingTop: 16, paddingBottom: 12 }]}>
        {screenTitle('레퍼런스 확인', '폰이 사진을 제대로 읽었는지 봐 주세요.')}
        <ReferenceCheck references={references} active={active} readings={readings} onSelect={setActiveId}
          onReplace={(photo) => dispatch({ type: 'replace', id: photo.id, photo })} />
      </View>}

      {stage === 'review' && scene && <ScrollView key="review" contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {recommend ? screenTitle('찍은 사진', shotName ? `${shotTheme ? '테마' : '추천 구도'}: ${shotName}` : '방금 찍은 사진이에요.')
          : screenTitle('나란히 비교', '왼쪽이 레퍼런스, 오른쪽이 방금 찍은 사진이에요.')}
        <View style={s.compare}>
          {active && !recommend && <View style={s.compareSide}><Image source={{ uri: active.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="레퍼런스 사진" /></View>}
          <View style={s.compareSide}><Image source={{ uri: scene.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="방금 찍은 사진" /></View>
        </View>
        {review && <View accessibilityLiveRegion="polite" style={s.reviewBox}>
          {review === 'reading' ? <Text style={s.reviewPoint}>{recommend ? '찍은 사진을 추천 구도와 비교하고 있어요' : '찍은 사진을 레퍼런스와 비교하고 있어요'}</Text> : <>
            <Text style={s.reviewHeadline}>{review.headline}</Text>
            {review.points.map((point) => <Text key={point} style={s.reviewPoint}>{point}</Text>)}
            {review.next && <Text style={s.reviewNext}>{review.next}</Text>}
          </>}
        </View>}
        {!recommend && references.length > 1 && <><Text style={s.caption}>다른 레퍼런스와 비교하려면 사진을 누르세요.</Text>{strip()}</>}
        {CLOUD_ANALYSIS_ENABLED && <AnalysisPanel key={analysisKey} references={references} scene={scene} result={currentAnalysis}
          onResult={result => setAnalysis({ key: analysisKey, result })} />}
        {confirmReset ? <View style={s.resetBox}><Text style={s.caption}>선택한 사진과 저장하지 않은 촬영 사진을 비울까요?</Text><View style={s.resetActions}>
          <Pressable accessibilityRole="button" onPress={() => setConfirmReset(false)} style={s.link}><Text style={s.linkText}>취소</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={() => dispatch({ type: 'reset' })} style={s.link}><Text style={[s.linkText, { color: c.accent }]}>비우고 새로 시작</Text></Pressable>
        </View></View> : <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirmReset(true)} style={s.link}><Text style={s.linkText}>새로운 촬영 시작하기</Text></Pressable>}
      </ScrollView>}

      {notice ? <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.notice}><Text style={s.noticeText} onPress={notice === SAVE_DENIED_NOTICE ? () => { void Linking.openSettings(); } : undefined}>{notice}</Text><Pressable accessibilityRole="button" accessibilityLabel="안내 닫기" onPress={() => setNotice('')} hitSlop={10}><Text style={s.noticeClose}>×</Text></Pressable></View> : null}
      {!(stage === 'references' && !references.length) && <View style={s.footer}>
        {stage === 'references' && <><Text style={s.footerHint}>{enough ? `${references.length}장의 레퍼런스가 준비됐어요` : `레퍼런스를 ${MIN_REFERENCES - references.length}장 더 선택해 주세요`}</Text><Button title="다음  →" onPress={() => dispatch({ type: 'open-check' })} disabled={!enough || busy} /></>}
        {stage === 'check' && <Button title="촬영하기  →" onPress={() => dispatch({ type: 'open-camera' })} />}
        {stage === 'review' && <View style={s.footerRow}><View style={s.flex}><Button title="계속 찍기" secondary onPress={() => dispatch({ type: 'retake' })} disabled={busy} /></View><View style={s.flex}><Button title={saved ? '앨범에 저장됨' : '앨범에 저장'} onPress={savePhoto} disabled={saved} busy={busy} /></View></View>}
      </View>}
    </View>
  </SafeAreaView>;
}

export default function App() { return <SafeAreaProvider><FrameApp /></SafeAreaProvider>; }

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.paper }, container: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }, flex: { flex: 1 },
      content: { paddingHorizontal: 24, paddingTop: 30, paddingBottom: 24 },   startHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }, startTitle: { fontSize: 26, fontWeight: '700', color: c.ink, letterSpacing: -0.6 }, startCaption: { fontSize: 15, lineHeight: 22, color: c.muted, marginTop: 8 }, emptyContent: { flexGrow: 1, justifyContent: 'center' }, addTextLarge: { fontSize: 17, fontWeight: '600' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 8 }, sectionTitle: { fontSize: 16, fontWeight: '600', color: c.ink, letterSpacing: -0.4 }, counter: { fontSize: 16, fontWeight: '700', color: c.accent }, counterMuted: { color: '#ACAEA3', fontWeight: '400' }, caption: { fontSize: 11, lineHeight: 19, color: c.muted },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 }, photoTile: { borderRadius: 10, overflow: 'hidden', backgroundColor: c.soft }, photoNumber: { position: 'absolute', bottom: 6, left: 6, fontSize: 9, color: '#FFF', fontWeight: '600', backgroundColor: '#26272285', padding: 3, borderRadius: 3 }, remove: { position: 'absolute', top: 0, right: 0, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, removeText: { color: '#FFF', fontSize: 22, width: 27, height: 27, textAlign: 'center', lineHeight: 25, backgroundColor: '#262722A0', borderRadius: 14 }, addTile: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#BBBEAE', borderRadius: 10, backgroundColor: '#F0F0E6', alignItems: 'center', justifyContent: 'center', gap: 4 }, plus: { fontSize: 26, color: c.accent, fontWeight: '300' }, addText: { fontSize: 12, color: c.ink, fontWeight: '500' }, privacyNote: { fontSize: 12, color: c.muted, textAlign: 'center', marginTop: 18 }, selfieButton: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.ink, marginTop: 12, marginBottom: 10 }, selfieButtonText: { fontSize: 15, fontWeight: '600', color: '#F7F6F0' },
  button: { minHeight: 54, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 16, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }, buttonText: { fontSize: 14, fontWeight: '600', color: '#FFFDF7' }, secondaryButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line }, secondaryText: { color: c.ink }, disabled: { opacity: 0.38 }, pressed: { opacity: 0.7 }, footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.paper }, footerHint: { fontSize: 12, color: c.muted, textAlign: 'center', marginBottom: 10 }, footerRow: { flexDirection: 'row', gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 22 }, back: { width: 32, minHeight: 44, justifyContent: 'center' }, backText: { fontSize: 25, color: c.ink }, screenTitle: { fontSize: 24, fontWeight: '600', letterSpacing: -1, color: c.ink, marginBottom: 5 }, cameraFrame: { aspectRatio: 3 / 4, width: '100%', backgroundColor: '#34372F', borderRadius: 16, overflow: 'hidden' }, vGuide: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: '#FFFFFF55' }, hGuide: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#FFFFFF55' }, cameraBadge: { position: 'absolute', top: 16, left: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#262722A0', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 }, liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#E6F5B6' }, cameraBadgeText: { color: '#FFFDF7', fontSize: 9, fontWeight: '600', letterSpacing: 1 },
  permissionPanel: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }, permissionIcon: { fontSize: 44, color: '#D4D9BF', marginBottom: 18 }, permissionTitle: { fontSize: 17, color: '#F7F6F0', fontWeight: '600', textAlign: 'center' }, permissionDescription: { fontSize: 12, lineHeight: 21, color: '#BABEAE', textAlign: 'center', marginTop: 12 }, permissionButton: { marginTop: 25, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 8, backgroundColor: '#E8ECD9' }, permissionButtonText: { color: '#34372F', fontSize: 12, fontWeight: '600' }, cameraControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }, control: { minHeight: 44, minWidth: 65, justifyContent: 'center' }, controlText: { fontSize: 12, color: c.ink }, cameraHint: { fontSize: 10, color: c.muted },
  reviewBox: { borderRadius: 10, padding: 14, gap: 4, marginBottom: 14, backgroundColor: c.soft }, reviewHeadline: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: c.ink }, reviewPoint: { fontSize: 14, lineHeight: 21, color: c.ink }, reviewNext: { fontSize: 14, lineHeight: 21, color: c.accent, marginTop: 4 }, themeBox: { marginTop: 26 }, themeHeading: { fontSize: 17, fontWeight: '700', color: c.ink, letterSpacing: -0.4 }, themeCaption: { fontSize: 13, lineHeight: 19, color: c.muted, marginTop: 4 }, themeStrip: { gap: 10, paddingVertical: 12 }, themeTile: { width: 104 }, themeThumb: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#34372F' }, themeName: { fontSize: 14, fontWeight: '600', color: c.ink, marginTop: 7 }, themeNote: { fontSize: 11, color: c.muted, marginTop: 2 }, recommendNote: { fontSize: 12, lineHeight: 18, color: c.muted, textAlign: 'center' }, clearText: { fontSize: 14, color: c.muted, textDecorationLine: 'underline' },
  compare: { flexDirection: 'row', gap: 8, marginBottom: 14 }, compareSide: { flex: 1, aspectRatio: 3 / 4, borderRadius: 10, overflow: 'hidden', backgroundColor: '#DDDFD3' }, stripActive: { borderWidth: 2, borderColor: c.accent },
  strip: { gap: 8, paddingVertical: 4 }, stripPhoto: { width: 74, height: 96, borderRadius: 7, overflow: 'hidden', backgroundColor: c.soft }, reviewFrame: { width: '100%', aspectRatio: 3 / 4, borderRadius: 14, overflow: 'hidden', backgroundColor: '#DDDFD3' }, comingCard: { borderRadius: 14, padding: 20, backgroundColor: '#ECEEE1', marginTop: 24 }, comingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, comingLabel: { fontSize: 8, letterSpacing: 1.5, color: '#646D4E', fontWeight: '700' }, comingTag: { fontSize: 9, color: '#737A62' }, comingTitle: { fontSize: 23, lineHeight: 32, fontWeight: '500', letterSpacing: -0.8, color: c.ink, marginTop: 18 }, comingDescription: { fontSize: 12, lineHeight: 21, color: '#717761', marginTop: 12 }, link: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingVertical: 12, marginTop: 8 }, linkText: { fontSize: 11, color: c.muted }, resetBox: { marginTop: 20, borderWidth: 1, borderColor: c.line, padding: 14, borderRadius: 10 }, resetActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20 }, notice: { marginHorizontal: 24, marginBottom: 10, padding: 14, flexDirection: 'row', gap: 12, borderRadius: 10, backgroundColor: '#F0E4D9' }, noticeText: { flex: 1, fontSize: 12, lineHeight: 19, color: '#78442E' }, noticeClose: { fontSize: 20, color: '#78442E' },
});
