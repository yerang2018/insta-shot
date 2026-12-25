import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import type { FigureShape } from './domain/theme-figure';

/**
 * 제안 포즈를 그린 사람 그림(DESIGN.md 12-2번). 사진이 아니라 관절 자리로 그린 인형이다.
 * width×height 틀 안에 그리고 틀 밖은 자른다. 조각이 겹쳐도 얼룩지지 않게 통째로 옅게 한다.
 */
export default function PoseFigure({ shapes, width, height, color = '#FFFFFF', opacity = 1, style }: {
  shapes: readonly FigureShape[]; width: number; height: number; color?: string; opacity?: number; style?: StyleProp<ViewStyle>;
}) {
  return <View pointerEvents="none" needsOffscreenAlphaCompositing style={[{ width, height, overflow: 'hidden', opacity }, style]}>
    {shapes.map((shape, index) => {
      if (shape.kind === 'head') {
        const radius = shape.radius * height;
        return <View key={index} style={{ position: 'absolute', left: shape.at.x * width - radius, top: shape.at.y * height - radius, width: radius * 2, height: radius * 2, borderRadius: radius, backgroundColor: color }} />;
      }
      const fromX = shape.from.x * width, fromY = shape.from.y * height, toX = shape.to.x * width, toY = shape.to.y * height;
      const thick = shape.thickness * height, body = shape.kind === 'body';
      // 팔다리는 관절 바깥으로 굵기의 절반만큼 둥글게 나가고, 몸통은 어깨와 골반에서 조금만 나간다.
      const length = Math.hypot(toX - fromX, toY - fromY) + thick * (body ? 0.3 : 1);
      return <View key={index} style={{
        position: 'absolute', width: length, height: thick, borderRadius: thick * (body ? 0.3 : 0.5), backgroundColor: color,
        left: (fromX + toX) / 2 - length / 2, top: (fromY + toY) / 2 - thick / 2,
        transform: [{ rotate: `${Math.atan2(toY - fromY, toX - fromX)}rad` }],
      }} />;
    })}
  </View>;
}
