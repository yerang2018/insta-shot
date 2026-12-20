import assert from 'node:assert/strict';
import test from 'node:test';
import {
  comparePoses,
  type NormalizedBox,
  type PoseJoint,
  type PoseSnapshot,
} from './pose-comparison.ts';

const relativeLandmarks: Record<PoseJoint, { x: number; y: number }> = {
  nose: { x: 0.5, y: 0.08 },
  leftShoulder: { x: 0.3, y: 0.25 },
  rightShoulder: { x: 0.7, y: 0.25 },
  leftElbow: { x: 0.2, y: 0.45 },
  rightElbow: { x: 0.8, y: 0.45 },
  leftWrist: { x: 0.1, y: 0.55 },
  rightWrist: { x: 0.9, y: 0.55 },
  leftHip: { x: 0.38, y: 0.6 },
  rightHip: { x: 0.62, y: 0.6 },
  leftKnee: { x: 0.38, y: 0.8 },
  rightKnee: { x: 0.62, y: 0.8 },
  leftAnkle: { x: 0.38, y: 0.98 },
  rightAnkle: { x: 0.62, y: 0.98 },
};

function makePose(bounds: NormalizedBox, visibleJoints = Object.keys(relativeLandmarks) as PoseJoint[]): PoseSnapshot {
  return {
    bounds,
    landmarks: Object.fromEntries(visibleJoints.map((joint) => {
      const point = relativeLandmarks[joint];
      return [joint, {
        x: bounds.x + point.x * bounds.width,
        y: bounds.y + point.y * bounds.height,
        confidence: 0.9,
      }];
    })),
  };
}

test('compares body pose independently of camera placement and subject size', () => {
  const reference = makePose({ x: 0.25, y: 0.2, width: 0.5, height: 0.6 });
  const current = makePose({ x: 0.4, y: 0.3, width: 0.2, height: 0.3 });

  const result = comparePoses(reference, current);

  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.score, 100);
  assert.equal(result.nextAction, 'move-closer');
  assert.equal(result.comparedLandmarks, 13);
});

test('recommends moving the camera opposite the subject offset in the frame', () => {
  const reference = makePose({ x: 0.25, y: 0.2, width: 0.5, height: 0.6 });
  const current = makePose({ x: 0.45, y: 0.2, width: 0.5, height: 0.6 });

  const result = comparePoses(reference, current);

  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.nextAction, 'pan-camera-right');
});

test('withholds coaching when too few landmarks meet the confidence threshold', () => {
  const reference = makePose({ x: 0.25, y: 0.2, width: 0.5, height: 0.6 });
  const current = makePose(
    { x: 0.25, y: 0.2, width: 0.5, height: 0.6 },
    ['nose', 'leftShoulder', 'rightShoulder'],
  );
  current.landmarks.nose!.confidence = 0.2;

  const result = comparePoses(reference, current);

  assert.deepEqual(result, {
    status: 'insufficient-data',
    reason: 'too-few-landmarks',
    score: null,
    comparedLandmarks: 2,
  });
});

test('asks the user to adjust the pose when framing matches but joint positions do not', () => {
  const bounds = { x: 0.25, y: 0.2, width: 0.5, height: 0.6 };
  const reference = makePose(bounds);
  const current = makePose(bounds);
  for (const [joint, point] of Object.entries(current.landmarks)) {
    if (point) point.y = bounds.y + (1 - relativeLandmarks[joint as PoseJoint].y) * bounds.height;
  }

  const result = comparePoses(reference, current);

  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.ok(result.score < 70);
  assert.equal(result.nextAction, 'adjust-pose');
});

test('reports missing poses and invalid bounds instead of inventing a comparison', () => {
  const pose = makePose({ x: 0.25, y: 0.2, width: 0.5, height: 0.6 });
  const missingPose = comparePoses(null, pose);
  assert.equal(missingPose.status, 'insufficient-data');
  if (missingPose.status === 'insufficient-data') {
    assert.equal(missingPose.reason, 'pose-missing');
  }

  const invalidBounds = comparePoses(pose, {
    ...pose,
    bounds: { x: 0.9, y: 0.2, width: 0.2, height: 0.6 },
  });
  assert.equal(invalidBounds.status, 'insufficient-data');
  if (invalidBounds.status === 'insufficient-data') {
    assert.equal(invalidBounds.reason, 'invalid-bounds');
  }
});
