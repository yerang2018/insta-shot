import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { Observation } from './domain/observation';
import { MIN_LANDMARK_CONFIDENCE } from './domain/recipe';

/** 폰이 찾은 사람 틀(노랑)과 관절 점(초록)을 사진 위에 그린다. width와 height는 사진이 화면에 그려진 크기. */
export default function ObservationMarks({ observation, width, height }: { observation: Observation; width: number; height: number }) {
  const { person, landmarks } = observation;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {person && <View style={[s.box, { left: person.x * width, top: person.y * height, width: person.width * width, height: person.height * height }]} />}
    {Object.entries(landmarks).map(([joint, point]) => point.confidence >= MIN_LANDMARK_CONFIDENCE
      ? <View key={joint} style={[s.joint, { left: point.x * width - 5, top: point.y * height - 5 }]} /> : null)}
  </View>;
}

const s = StyleSheet.create({
  box: { position: 'absolute', borderWidth: 2, borderRadius: 3, borderColor: '#FFD60A' },
  joint: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#30D158', borderWidth: 1, borderColor: '#0B2A14' },
});
