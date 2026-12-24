import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CAUTION_PHRASES, CROP_PHRASES, READING_PHRASES } from './domain/phrases';
import { referenceCaution } from './domain/reference-caution';
import type { Photo } from './domain/session';
import CropEditor from './CropEditor';
import ObservationMarks from './ObservationMarks';
import type { ReferenceReading } from './useReferenceReadings';

export function readingPhrase(reading: ReferenceReading | undefined): string {
  if (!reading) return READING_PHRASES.reading;
  return READING_PHRASES[reading.status === 'unusable' ? reading.reason : reading.status];
}

/** 사람은 찾았지만 따라 찍기 어려울 수 있는 사진이면 그 이유를 한 줄로. 괜찮으면 null. */
export function cautionPhrase(reading: ReferenceReading | undefined): string | null {
  if (reading?.status !== 'ready') return null;
  const caution = referenceCaution(reading.observation);
  return caution ? CAUTION_PHRASES[caution] : null;
}

/** 레퍼런스 확인: 폰이 사진을 제대로 읽었는지 찍기 전에 보여 준다. */
export default function ReferenceCheck({ references, active, readings, onSelect, onReplace }: {
  references: Photo[]; active: Photo; readings: Record<string, ReferenceReading>; onSelect: (id: string) => void;
  /** 손으로 자른(또는 원본으로 되돌린) 사진으로 바꾼다. */
  onReplace: (photo: Photo) => void;
}) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [cropping, setCropping] = useState(false);
  const reading = readings[active.uri];
  const observation = reading && 'observation' in reading ? reading.observation : null;
  // 회전 정보까지 적용된 비율은 읽은 결과가 더 정확하다.
  const aspect = observation?.frameAspect ?? active.width / active.height;
  const width = Math.min(area.width, area.height * aspect);
  const height = width / aspect;
  const caution = cautionPhrase(reading);
  const good = reading?.status === 'ready' && !caution;
  const bad = caution != null || (reading != null && reading.status !== 'ready' && reading.status !== 'reading' && reading.status !== 'unsupported');

  if (cropping) {
    return <CropEditor key={active.id} photo={active} onCancel={() => setCropping(false)}
      onDone={(photo) => { setCropping(false); onReplace(photo); }} />;
  }

  return <View style={s.root}>
    <View style={s.stage} onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width, height: layout.height })}>
      {width > 0 && <View style={{ width, height, borderRadius: 10, overflow: 'hidden' }}>
        <Image source={{ uri: active.uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" accessibilityLabel="고른 레퍼런스 사진" />
        {observation && <ObservationMarks observation={observation} width={width} height={height} />}
      </View>}
    </View>
    <View accessibilityLiveRegion="polite" style={[s.status, good && s.good, bad && s.bad]}>
      {reading?.status === 'reading' && <ActivityIndicator size="small" color="#777B70" />}
      <Text style={s.statusText}>{caution ?? readingPhrase(reading)}{good && reading?.status === 'ready' ? ` (${CROP_PHRASES[reading.recipe.crop]}${reading.recipe.lens == null ? '' : `, ${reading.recipe.lens}배로 찍은 사진`})` : ''}</Text>
    </View>
    {reading?.status !== 'reading' && <Pressable accessibilityRole="button" onPress={() => setCropping(true)} style={s.cropButton}>
      <Text style={s.cropText}>{active.original ? '자른 부분 고치기' : '직접 자르기'}</Text>
    </Pressable>}
    {references.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.stripArea} contentContainerStyle={s.strip}>
      {references.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`레퍼런스 ${index + 1} 고르기`}
        accessibilityState={{ selected: photo.id === active.id }} onPress={() => onSelect(photo.id)} style={[s.thumb, photo.id === active.id && s.selected]}>
        <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      </Pressable>)}
    </ScrollView>}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, gap: 12 }, stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 10, padding: 14, backgroundColor: '#EEEDE4' }, good: { backgroundColor: '#E1EFDC' }, bad: { backgroundColor: '#F0E4D9' },
  statusText: { flex: 1, fontSize: 14, lineHeight: 21, color: '#262722' },
  cropButton: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 }, cropText: { fontSize: 14, color: '#C34D31', textDecorationLine: 'underline' },
  stripArea: { flexGrow: 0 }, strip: { gap: 8 }, thumb: { width: 54, height: 70, borderRadius: 7, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' }, selected: { borderColor: '#C34D31' },
});
