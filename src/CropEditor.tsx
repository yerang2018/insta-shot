import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { dragBox, FULL_BOX, isFullBox, type CropCorner } from './domain/crop-box';
import type { NormalizedBox } from './domain/pose-comparison';
import type { Photo } from './domain/session';

/** 손가락으로 잡는 모서리 크기(pt). */
const HANDLE = 44;

/**
 * 레퍼런스를 손으로 자른다. 자동 자르기가 틀렸거나 못 잘랐을 때 쓴다.
 * 늘 자르기 전 원본에서 자르므로, 몇 번을 다시 잘라도 화질이 떨어지지 않고 "원본으로"로 되돌릴 수 있다.
 */
export default function CropEditor({ photo, onDone, onCancel }: {
  photo: Photo; onDone: (photo: Photo) => void; onCancel: () => void;
}) {
  const given = photo.original ?? { uri: photo.uri, width: photo.width, height: photo.height };
  // 사진 고르기 창이 알려 준 크기가 0이거나 회전 전 크기일 수 있어서, 파일의 실제 크기를 다시 읽는다.
  const [size, setSize] = useState<{ width: number; height: number } | null>(given.width > 0 && given.height > 0 ? { width: given.width, height: given.height } : null);
  useEffect(() => {
    let alive = true;
    Image.getSize(given.uri, (width, height) => { if (alive && width > 0 && height > 0) setSize({ width, height }); }, () => {});
    return () => { alive = false; };
  }, [given.uri]);
  const source = { uri: given.uri, width: size?.width ?? 0, height: size?.height ?? 0 };
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [box, setBox] = useState<NormalizedBox>(photo.original && photo.crop ? photo.crop : FULL_BOX);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const aspect = size ? size.width / size.height : 0;
  const width = aspect > 0 ? Math.max(0, Math.min(area.width, area.height * aspect)) : 0;
  const height = aspect > 0 ? width / aspect : 0;
  const live = useRef({ box, width, height });
  live.current = { box, width, height };

  const responders = useMemo(() => {
    const make = (corner: CropCorner) => {
      let start = FULL_BOX;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => { start = live.current.box; },
        onPanResponderMove: (_, gesture) => {
          const { width: w, height: h } = live.current;
          if (w > 0 && h > 0) setBox(dragBox(start, corner, gesture.dx / w, gesture.dy / h));
        },
      });
    };
    return { topLeft: make('topLeft'), topRight: make('topRight'), bottomLeft: make('bottomLeft'), bottomRight: make('bottomRight'), move: make('move') };
  }, []);

  const apply = async () => {
    const base = { id: photo.id, focalLength35mm: photo.focalLength35mm, manual: true };
    if (!size) return;
    if (isFullBox(box)) { onDone({ ...base, ...source }); return; }
    setSaving(true); setError(null);
    try {
      const crop = {
        originX: Math.round(box.x * source.width), originY: Math.round(box.y * source.height),
        width: Math.round(box.width * source.width), height: Math.round(box.height * source.height),
      };
      const rendered = await ImageManipulator.manipulate(source.uri).crop(crop).renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
      onDone({ ...base, uri: saved.uri, width: saved.width, height: saved.height, original: source, crop: box });
    } catch {
      setError('사진을 자르지 못했어요. 다시 해 볼까요?');
      setSaving(false);
    }
  };

  const left = box.x * width, top = box.y * height, boxWidth = box.width * width, boxHeight = box.height * height;
  const handle = (corner: Exclude<CropCorner, 'move'>, x: number, y: number, label: string) => (
    <View {...responders[corner].panHandlers} accessibilityLabel={label}
      style={[s.handle, { left: x - HANDLE / 2, top: y - HANDLE / 2 }]}>
      <View style={s.handleDot} />
    </View>
  );

  return <View style={s.root}>
    <View style={s.stage} onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width - HANDLE, height: layout.height - HANDLE })}>
      {width <= 0 && <ActivityIndicator color="#777B70" />}
      {width > 0 && <View style={{ width, height }}>
        <Image source={{ uri: source.uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" accessibilityLabel="자르기 전 원본 사진" />
        {/* 틀 바깥은 어둡게 */}
        <View pointerEvents="none" style={[s.shade, { left: 0, top: 0, width, height: top }]} />
        <View pointerEvents="none" style={[s.shade, { left: 0, top: top + boxHeight, width, height: height - top - boxHeight }]} />
        <View pointerEvents="none" style={[s.shade, { left: 0, top, width: left, height: boxHeight }]} />
        <View pointerEvents="none" style={[s.shade, { left: left + boxWidth, top, width: width - left - boxWidth, height: boxHeight }]} />
        <View {...responders.move.panHandlers} accessibilityLabel="자를 부분, 끌어서 옮기기"
          style={[s.frame, { left, top, width: boxWidth, height: boxHeight }]} />
        {handle('topLeft', left, top, '왼쪽 위 모서리')}
        {handle('topRight', left + boxWidth, top, '오른쪽 위 모서리')}
        {handle('bottomLeft', left, top + boxHeight, '왼쪽 아래 모서리')}
        {handle('bottomRight', left + boxWidth, top + boxHeight, '오른쪽 아래 모서리')}
      </View>}
    </View>
    <Text style={s.hint}>{error ?? '네 모서리를 끌어서 사진 부분만 남겨 주세요.'}</Text>
    <View style={s.actions}>
      <Pressable accessibilityRole="button" disabled={saving} onPress={onCancel} style={s.secondary}><Text style={s.secondaryText}>취소</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={saving} onPress={() => setBox(FULL_BOX)} style={s.secondary}><Text style={s.secondaryText}>원본으로</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={saving || !size} onPress={apply} style={s.primary}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.primaryText}>이렇게 자르기</Text>}
      </Pressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, gap: 12 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  frame: { position: 'absolute', borderWidth: 2, borderColor: '#FFFFFF' },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' },
  handleDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#C34D31' },
  hint: { fontSize: 14, lineHeight: 21, color: '#262722', textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8 },
  secondary: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingVertical: 14, backgroundColor: '#EEEDE4' },
  secondaryText: { fontSize: 15, color: '#262722' },
  primary: { flex: 1.4, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingVertical: 14, backgroundColor: '#C34D31' },
  primaryText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
