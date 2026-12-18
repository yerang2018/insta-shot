import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePoses } from './pose-comparison.ts';
import { compareLimbs } from './pose-limbs.ts';
import { ARMS_UP, fakeObservation, STANDING } from './test-observations.ts';

const BOX = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
const standing = fakeObservation({ box: BOX });

test('같은 자세는 100점이다', () => {
  const result = compareLimbs(standing.landmarks, standing.landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.score, 100);
  assert.equal(result.comparedLimbs, 10);
});

test('사람 크기와 자리가 달라도 자세가 같으면 100점이다', () => {
  const smallAndShifted = fakeObservation({ box: { x: 0.6, y: 0.4, width: 0.2, height: 0.4 } });
  const result = compareLimbs(standing.landmarks, smallAndShifted.landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.score, 100);
});

test('두 팔을 번쩍 든 자세는 크게 감점하고, 어느 쪽을 고쳐야 하는지 알려 준다', () => {
  const armsUp = fakeObservation({ box: BOX, pose: ARMS_UP });

  // 레퍼런스는 팔을 내린 자세인데 지금은 팔을 들고 있다 → 내려야 한다.
  const tooHigh = compareLimbs(standing.landmarks, armsUp.landmarks, 0.8);
  assert.equal(tooHigh.status, 'compared');
  if (tooHigh.status !== 'compared') return;
  assert.ok(tooHigh.score < 70, `점수 ${tooHigh.score}`);
  assert.match(tooHigh.worst.limb, /Arm|Forearm/);
  assert.equal(tooHigh.worst.adjustment, 'lower');

  // 반대로 레퍼런스가 팔을 든 자세면 올려야 한다.
  const tooLow = compareLimbs(armsUp.landmarks, standing.landmarks, 0.8);
  assert.equal(tooLow.status, 'compared');
  if (tooLow.status !== 'compared') return;
  assert.equal(tooLow.worst.adjustment, 'raise');
});

test('기존 위치 비교 방식은 팔을 든 자세를 90점 넘게 통과시킨다 (방향 비교로 바꾼 이유)', () => {
  const armsUp = fakeObservation({ box: BOX, pose: ARMS_UP });
  const byPosition = comparePoses(
    { bounds: BOX, landmarks: standing.landmarks },
    { bounds: BOX, landmarks: armsUp.landmarks },
  );
  assert.equal(byPosition.status, 'compared');
  if (byPosition.status !== 'compared') return;
  assert.ok(byPosition.score > 90, `위치 비교 점수 ${byPosition.score}`);
});

test('팔 하나만 완전히 달라도 묻히지 않는다', () => {
  const oneArmUp = fakeObservation({
    box: BOX,
    pose: { ...STANDING, leftElbow: ARMS_UP.leftElbow, leftWrist: ARMS_UP.leftWrist },
  });
  const result = compareLimbs(standing.landmarks, oneArmUp.landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.ok(result.score < 75, `점수 ${result.score}`);
  assert.match(result.worst.limb, /^left/);
});

test('관절이 조금씩 떨리는 정도로는 점수가 거의 안 깎인다', () => {
  const jittered = fakeObservation({ box: BOX });
  let sign = 1;
  for (const point of Object.values(jittered.landmarks)) {
    point.x += 0.004 * sign;
    point.y -= 0.004 * sign;
    sign = -sign;
  }
  const result = compareLimbs(standing.landmarks, jittered.landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.ok(result.score >= 90, `점수 ${result.score}`);
});

test('또렷하게 보이는 부위가 너무 적으면 판단하지 않는다', () => {
  const fewJoints = fakeObservation({
    box: BOX,
    hidden: ['leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'],
  });
  const result = compareLimbs(standing.landmarks, fewJoints.landmarks, 0.8);
  assert.deepEqual(result, { status: 'insufficient-data', comparedLimbs: 2 });

  const blurry = fakeObservation({ box: BOX, confidence: 0.1 });
  assert.equal(compareLimbs(standing.landmarks, blurry.landmarks, 0.8).status, 'insufficient-data');
});

test('한쪽이 잘려 있어도 양쪽 모두에 보이는 부위끼리만 비교한다', () => {
  const kneeUp = fakeObservation({ box: BOX, hidden: ['leftAnkle', 'rightAnkle'] });
  const result = compareLimbs(standing.landmarks, kneeUp.landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.comparedLimbs, 8);
  assert.equal(result.score, 100);
});
