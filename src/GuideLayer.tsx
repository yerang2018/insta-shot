import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fitGuideFrame } from './domain/observation';
import type { NormalizedBox } from './domain/pose-comparison';
import type { Recipe } from './domain/recipe';
import type { FigureShape } from './domain/theme-figure';
import PoseFigure from './PoseFigure';
import type { ScreenRotation } from './domain/tilt';

export type LimbLine = [{ x: number; y: number }, { x: number; y: number }];

const GREEN = '#30D158';
const YELLOW = '#FFD60A';

/**
 * 카메라 화면 위의 안내: 목표 사람 틀, 한 줄 안내, 수평선(설정에서 켰을 때만).
 * 레퍼런스 비율 바깥을 어둡게 덮지 않는다. 기본 카메라에 없는 표시라 예랑님이 빼 달라고 했다(2026-12-20).
 * 폰을 가로로 들면 rotation만큼 돌려 그려서 글자와 틀이 항상 똑바로 보인다.
 */
export default function GuideLayer({ width, height, frameAspect, rotation, recipe, phrase, ready, rollDegrees, showLevel, limb, figure, face, debug }: {
  width: number; height: number; frameAspect: number; rotation: ScreenRotation; recipe: Recipe | null;
  phrase: string | null; ready: boolean; rollDegrees: number | null; showLevel: boolean;
  /** 포즈 안내가 가리키는 팔다리(카메라 장면 좌표). */
  limb: LimbLine | null;
  /** 테마의 제안 포즈(레시피 틀 좌표). 옅게 보여 주기만 하고 초록불과는 상관없다. */
  figure?: readonly FigureShape[] | null;
  /** 셀카 안내의 목표 얼굴 틀(카메라 장면 좌표 0~1). 있으면 레시피의 틀 대신 이것을 그린다. */
  face?: NormalizedBox | null;
  debug: string | null;
}) {
  const turned = rotation === 90 || rotation === -90;
  const w = turned ? height : width, h = turned ? width : height;
  // 카메라 장면은 화면을 꽉 채우고 남는 쪽은 잘린다. 그 기준으로 좌표를 옮긴다.
  const frameW = Math.max(w, h * frameAspect), frameH = frameW / frameAspect;
  const originX = (w - frameW) / 2, originY = (h - frameH) / 2;
  const guide = recipe ? fitGuideFrame(frameAspect, recipe.aspect) : null;
  const box = guide && { left: originX + guide.x * frameW, top: originY + guide.y * frameH, width: guide.width * frameW, height: guide.height * frameH };
  const target = face ? { left: originX + face.x * frameW, top: originY + face.y * frameH, width: face.width * frameW, height: face.height * frameH }
    : box && recipe && {
      left: box.left + recipe.subject.x * box.width, top: box.top + recipe.subject.y * box.height,
      width: recipe.subject.width * box.width, height: recipe.subject.height * box.height,
    };
  const color = ready ? GREEN : '#FFFFFF';
  const level = rollDegrees != null && Math.abs(rollDegrees) < 1;

  return <View pointerEvents="none" style={[s.layer, { width: w, height: h, left: (width - w) / 2, top: (height - h) / 2, transform: [{ rotate: `${rotation}deg` }] }]}>
    {box && figure && <PoseFigure shapes={figure} width={box.width} height={box.height} opacity={ready ? 0.22 : 0.34} style={{ position: 'absolute', left: box.left, top: box.top }} />}
    {target && <View style={[s.target, target]}>
      {([['Left', 'Top'], ['Right', 'Top'], ['Left', 'Bottom'], ['Right', 'Bottom']] as const).map(([side, edge]) => <View key={side + edge} style={[s.corner, {
        [side.toLowerCase()]: 0, [edge.toLowerCase()]: 0, borderColor: color,
        [`border${side}Width`]: 3, [`border${edge}Width`]: 3, [`border${edge}${side}Radius`]: 10,
      }]} />)}
    </View>}
    {limb && <Segment from={{ x: originX + limb[0].x * frameW, y: originY + limb[0].y * frameH }} to={{ x: originX + limb[1].x * frameW, y: originY + limb[1].y * frameH }} />}
    {showLevel && rollDegrees != null && Math.abs(rollDegrees) < 20 && <View style={s.levelRow}>
      <View style={[s.levelSide, level && s.levelOn]} />
      <View style={[s.levelCenter, level && s.levelOn, { transform: [{ rotate: `${-rollDegrees}deg` }] }]} />
      <View style={[s.levelSide, level && s.levelOn]} />
    </View>}
    {phrase && <View accessibilityLiveRegion="polite" style={[s.pill, ready && s.pillReady]}>
      <Text style={[s.phrase, ready && s.phraseReady]} adjustsFontSizeToFit numberOfLines={1}>{phrase}</Text>
    </View>}
    {debug && <Text style={s.debug}>{debug}</Text>}
  </View>;
}

function Segment({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return <View style={[s.limb, { width: length + 8, left: (from.x + to.x) / 2 - length / 2 - 4, top: (from.y + to.y) / 2 - 4, transform: [{ rotate: `${angle}rad` }] }]} />;
}

const s = StyleSheet.create({
  layer: { position: 'absolute' },
  target: { position: 'absolute' }, corner: { position: 'absolute', width: 26, height: 26 },
  limb: { position: 'absolute', height: 8, borderRadius: 4, backgroundColor: '#FFD60ACC' },
  levelRow: { position: 'absolute', top: '50%', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  levelSide: { width: 22, height: 1, backgroundColor: '#FFFFFFB0' }, levelCenter: { width: 124, height: 1, backgroundColor: '#FFFFFFB0' }, levelOn: { backgroundColor: YELLOW },
  pill: { position: 'absolute', top: 14, alignSelf: 'center', maxWidth: '92%', paddingHorizontal: 20, paddingVertical: 11, borderRadius: 26, backgroundColor: '#000000A6' },
  pillReady: { backgroundColor: GREEN }, phrase: { color: '#FFF', fontSize: 23, fontWeight: '700', textAlign: 'center' }, phraseReady: { color: '#06210D' },
  debug: { position: 'absolute', left: 8, right: 8, bottom: 8, color: '#FFF', backgroundColor: '#000A', fontSize: 11, padding: 5, fontVariant: ['tabular-nums'] },
});
