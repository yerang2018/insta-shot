import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RING_SECTORS, SETUP_WINDOW, type SetupSide } from './domain/selfie-setup';

const GREEN = '#30D158';
const YELLOW = '#FFD60A';
/** 눈금 수. 6도에 하나다. */
const TICKS = 60;
/** 더 돌려 달라고 한 쪽의 가운데 각도(화면 오른쪽이 0도, 시계 반대 방향). */
const SIDE_DEGREES: Record<SetupSide, number> = { right: 0, up: 90, left: 180, down: 270 };

/**
 * 내 얼굴 알려 주기 화면(DESIGN.md 12-3번 9). 예랑님이 보내 준 Face ID 설정 화면처럼 동그란 창 안에 얼굴이 보이고,
 * 고개가 향한 쪽의 눈금이 초록색으로 길어진다. 창 밖은 까맣게 덮는다. 누를 것은 없다(건너뛰기 단추는 이 위에 따로 얹는다).
 * ring은 칸마다 찬 정도(0~1)로, 0번 칸이 화면 오른쪽이고 시계 반대 방향으로 센다.
 */
export default function FaceCircle({ width, height, ring, phrase, note, toward, done }: {
  width: number; height: number; ring: readonly number[]; phrase: string | null; note: string;
  /** 한동안 안 찼을 때 더 돌려 달라고 하는 쪽. 그쪽의 빈 눈금을 노랗게 보여 준다. */
  toward: SetupSide | null;
  done: boolean;
}) {
  const diameter = Math.min(width * SETUP_WINDOW.diameter, height * 0.57), radius = diameter / 2;
  const cx = width * SETUP_WINDOW.x, cy = height * SETUP_WINDOW.y;
  // 창 밖을 덮는 판: 창을 둘러싼 네모 바깥은 네 장의 판으로, 네모와 동그라미 사이의 네 귀퉁이는 두꺼운 테두리를 가진 동그라미로 덮는다.
  // 겹치는 곳이 티 나지 않게 모두 까맣게 칠한다(Face ID 설정 화면도 창 밖이 한 가지 색이다).
  // 판은 창에서 조금(edge) 떨어진 데서 시작한다. 테두리 굵기가 화면 점에 맞춰 반올림되면 판이 창 안으로 삐져나와 동그라미가 깎여 보이기 때문이다.
  // 그 틈은 테두리(band)가 넉넉히 덮는다.
  const band = radius * 0.6, edge = 4;
  const short = diameter * 0.03, long = diameter * 0.065, gap = diameter * 0.022, thick = Math.max(2, diameter * 0.011);
  const fillAt = (degrees: number) => {
    // 칸과 칸 사이의 눈금은 두 칸을 섞어서 매끄럽게 보이게 한다.
    const at = degrees / (360 / RING_SECTORS), from = Math.floor(at) % RING_SECTORS, share = at - Math.floor(at);
    return (ring[from] ?? 0) * (1 - share) + (ring[(from + 1) % RING_SECTORS] ?? 0) * share;
  };
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.clip]}>
    <View style={[s.cover, { left: 0, right: 0, top: 0, height: Math.max(0, cy - radius - edge) }]} />
    <View style={[s.cover, { left: 0, right: 0, top: cy + radius + edge, bottom: 0 }]} />
    <View style={[s.cover, { left: 0, width: Math.max(0, cx - radius - edge), top: cy - radius - edge - 1, height: diameter + edge * 2 + 2 }]} />
    <View style={[s.cover, { left: cx + radius + edge, right: 0, top: cy - radius - edge - 1, height: diameter + edge * 2 + 2 }]} />
    <View style={{ position: 'absolute', left: cx - radius - band, top: cy - radius - band, width: diameter + band * 2, height: diameter + band * 2, borderRadius: radius + band, borderWidth: band, borderColor: '#000' }} />
    {Array.from({ length: TICKS }, (_, index) => {
      const degrees = index * 360 / TICKS, fill = done ? 1 : Math.max(0, Math.min(1, fillAt(degrees)));
      const full = fill >= 0.999, length = short + (long - short) * fill, out = radius + gap + length / 2;
      const turn = toward ? Math.abs(((degrees - SIDE_DEGREES[toward] + 540) % 360) - 180) : 180;
      const color = full ? GREEN : turn <= 36 ? YELLOW : `rgba(255,255,255,${(0.38 + 0.42 * fill).toFixed(2)})`;
      const angle = degrees * Math.PI / 180;
      return <View key={index} style={{
        position: 'absolute', width: thick, height: length, borderRadius: thick / 2, backgroundColor: color,
        left: cx + out * Math.cos(angle) - thick / 2, top: cy - out * Math.sin(angle) - length / 2,
        // 눈금은 세로 막대다. 바깥을 향하게 돌린다.
        transform: [{ rotate: `${90 - degrees}deg` }],
      }} />;
    })}
    <View style={[s.words, { top: cy + radius + gap + long + diameter * 0.05 }]}>
      {phrase && <Text accessibilityLiveRegion="polite" style={[s.phrase, done && { color: GREEN }]} adjustsFontSizeToFit numberOfLines={1}>{phrase}</Text>}
      <Text style={s.note} numberOfLines={1}>{note}</Text>
    </View>
  </View>;
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden' },
  cover: { position: 'absolute', backgroundColor: '#000' },
  words: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  phrase: { color: '#FFF', fontSize: 23, fontWeight: '700', textAlign: 'center' },
  note: { color: 'rgba(255,255,255,0.7)', fontSize: 14, marginTop: 6, textAlign: 'center' },
});
