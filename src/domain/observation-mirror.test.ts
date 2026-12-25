import assert from 'node:assert/strict';
import test from 'node:test';
import { mirrorObservation, projectIntoGuide, type Observation } from './observation.ts';

const near = (a: number | undefined, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} != ${b}`);

const scene: Observation = {
  frameAspect: 0.75,
  person: { x: 0.1, y: 0.2, width: 0.3, height: 0.7 },
  landmarks: { nose: { x: 0.25, y: 0.3, confidence: 0.9 }, leftShoulder: { x: 0.35, y: 0.4, confidence: 0.8 } },
  face: { box: { x: 0.2, y: 0.22, width: 0.1, height: 0.12 }, roll: 10, yaw: -30, pitch: 15, quality: 0.5 },
  rollDegrees: 4,
  mirrored: true,
};

test('좌우로 뒤집으면 x는 1-x, 왼쪽·오른쪽 관절이 바뀌고 roll·yaw는 부호가 바뀐다(pitch는 그대로)', () => {
  const flipped = mirrorObservation(scene);
  near(flipped.person?.x, 0.6);
  near(flipped.landmarks.nose?.x, 0.75);
  near(flipped.landmarks.rightShoulder?.x, 0.65);
  assert.equal(flipped.landmarks.leftShoulder, undefined);
  near(flipped.face?.box.x, 0.7);
  assert.equal(flipped.face?.roll, -10);
  assert.equal(flipped.face?.yaw, 30);
  assert.equal(flipped.face?.pitch, 15);
  assert.equal(flipped.rollDegrees, -4);
  assert.equal(flipped.mirrored, false);
  // 두 번 뒤집으면 처음과 같다.
  const twice = mirrorObservation(flipped);
  near(twice.person?.x, 0.1);
  near(twice.landmarks.leftShoulder?.x, 0.35);
  near(twice.face?.box.x, 0.2);
  assert.equal(twice.face?.yaw, -30);
  assert.equal(twice.mirrored, true);
});

test('비교 틀로 옮길 때 얼굴 틀도 함께 옮긴다(자르지 않음)', () => {
  const projected = projectIntoGuide(scene, 0.8);
  // 3:4 장면에서 4:5 틀은 위아래를 조금 잘라 낸다(높이 0.9375).
  assert.ok(projected.face);
  assert.ok(Math.abs(projected.face.box.y - (0.22 - 0.03125) / 0.9375) < 1e-9);
  assert.equal(projected.face.yaw, -30);
  assert.equal(projected.mirrored, true);
});
