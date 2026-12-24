import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePoses } from './pose-comparison.ts';
import { compareLimbs, limbLine, looksSeatedFacing, postureOf } from './pose-limbs.ts';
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

/** 왼쪽과 오른쪽 이름표를 맞바꾼다. 카메라를 마주 본 사람은 자기 왼팔이 화면 오른쪽에 보인다. */
function facingCamera(pose: typeof STANDING): typeof STANDING {
  const swapped = { ...pose };
  for (const part of ['Shoulder', 'Elbow', 'Wrist', 'Hip', 'Knee', 'Ankle'] as const) {
    swapped[`left${part}`] = pose[`right${part}`];
    swapped[`right${part}`] = pose[`left${part}`];
  }
  return swapped;
}

test('어느 쪽 팔인지는 관절 이름표가 아니라 화면에 보이는 자리로 알려 준다', () => {
  const screenLeftArmUp = { ...STANDING, leftElbow: ARMS_UP.leftElbow, leftWrist: ARMS_UP.leftWrist };

  // 뒷모습처럼 이름표의 왼쪽이 화면 왼쪽에 있는 경우.
  const fromBehind = compareLimbs(standing.landmarks, fakeObservation({ box: BOX, pose: screenLeftArmUp }).landmarks, 0.8);
  assert.equal(fromBehind.status, 'compared');
  if (fromBehind.status !== 'compared') return;
  assert.match(fromBehind.worst.limb, /^left/);
  assert.equal(fromBehind.worst.screenSide, 'left');

  // 카메라를 마주 본 경우. 같은 화면 왼쪽 팔이지만 이름표는 오른팔이다.
  const reference = fakeObservation({ box: BOX, pose: facingCamera(STANDING) });
  const facing = compareLimbs(
    reference.landmarks,
    fakeObservation({ box: BOX, pose: facingCamera(screenLeftArmUp) }).landmarks,
    0.8,
  );
  assert.equal(facing.status, 'compared');
  if (facing.status !== 'compared') return;
  assert.match(facing.worst.limb, /^right/);
  assert.equal(facing.worst.screenSide, 'left');
});

test('옆모습이라 왼쪽 오른쪽을 가릴 수 없으면 쪽을 말하지 않는다', () => {
  const profile = {
    ...STANDING,
    leftShoulder: { x: 0.5, y: 0.2 },
    rightShoulder: { x: 0.505, y: 0.2 },
    leftElbow: ARMS_UP.leftElbow,
    leftWrist: ARMS_UP.leftWrist,
  };
  const reference = fakeObservation({ box: BOX, pose: { ...profile, leftElbow: STANDING.leftElbow, leftWrist: STANDING.leftWrist } });
  const result = compareLimbs(reference.landmarks, fakeObservation({ box: BOX, pose: profile }).landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.match(result.worst.limb, /^left/);
  assert.equal(result.worst.screenSide, null);
});

test('위아래는 비슷하고 옆으로만 다른 팔에는 벌리라고 한다', () => {
  // 레퍼런스는 팔을 화면 왼쪽으로 쭉 뻗었고, 지금은 같은 높이에서 몸 안쪽(화면 오른쪽)으로 뻗었다.
  const armOut = { ...STANDING, leftElbow: { x: 0.12, y: 0.2 }, leftWrist: { x: -0.05, y: 0.2 } };
  const armAcross = { ...STANDING, leftElbow: { x: 0.45, y: 0.2 }, leftWrist: { x: 0.6, y: 0.2 } };
  const wide = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };
  const result = compareLimbs(
    fakeObservation({ box: wide, pose: armOut }).landmarks,
    fakeObservation({ box: wide, pose: armAcross }).landmarks,
    0.8,
  );
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.match(result.worst.limb, /^left(UpperArm|Forearm)$/);
  assert.equal(result.worst.adjustment, 'out');
});

test('무릎을 바깥으로 벌린 다리는 모으라고 한다', () => {
  const kneeBent = { ...STANDING, leftKnee: { x: 0.25, y: 0.7 }, leftAnkle: { x: 0.36, y: 0.9 } };
  const result = compareLimbs(standing.landmarks, fakeObservation({ box: BOX, pose: kneeBent }).landmarks, 0.8);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.match(result.worst.limb, /^left(Thigh|Shin)$/);
  assert.equal(result.worst.adjustment, 'in');
  assert.equal(result.worst.side, 'left');
  assert.equal(result.worst.screenSide, 'left');
});

test('몸이 기운 방향은 화면 기준 왼쪽 오른쪽으로 알려 준다', () => {
  // 어깨와 머리만 화면 오른쪽으로 옮겨서 몸통이 오른쪽으로 기운 사람을 만든다.
  const lean = (shift: number) => {
    const pose = { ...STANDING };
    for (const joint of ['nose', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'] as const) {
      pose[joint] = { x: STANDING[joint].x + shift, y: STANDING[joint].y };
    }
    return fakeObservation({ box: BOX, pose }).landmarks;
  };
  const leaningRight = compareLimbs(lean(0.25), standing.landmarks, 0.8);
  assert.equal(leaningRight.status, 'compared');
  if (leaningRight.status !== 'compared') return;
  const torso = leaningRight.limbs.find((item) => item.limb === 'torso');
  assert.ok(torso);
  // 레퍼런스가 오른쪽으로 기울었고 지금은 꼿꼿하다 → 화면 오른쪽으로 더 기울여야 한다.
  assert.equal(torso.adjustment, 'lean-right');
  assert.equal(torso.screenSide, null);

  const leaningLeft = compareLimbs(lean(-0.25), standing.landmarks, 0.8);
  assert.equal(leaningLeft.status, 'compared');
  if (leaningLeft.status !== 'compared') return;
  assert.equal(leaningLeft.limbs.find((item) => item.limb === 'torso')?.adjustment, 'lean-left');
});

test('강조할 부위의 시작점과 끝점을 돌려주고, 안 보이면 그리지 않는다', () => {
  const landmarks = { leftShoulder: { x: 0.4, y: 0.3, confidence: 0.9 }, leftElbow: { x: 0.35, y: 0.45, confidence: 0.9 } };
  const line = limbLine(landmarks, 'leftUpperArm');
  assert.deepEqual(line?.map(({ x, y }) => [x, y]), [[0.4, 0.3], [0.35, 0.45]]);
  assert.equal(limbLine(landmarks, 'leftForearm'), null);
});

test('몸을 기울일 쪽은 찍히는 사람 기준으로 말한다', () => {
  const lean = (pose: typeof STANDING, shift: number) => {
    const moved = { ...pose };
    for (const joint of ['nose', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'] as const) {
      moved[joint] = { x: pose[joint].x + shift, y: pose[joint].y };
    }
    return fakeObservation({ box: BOX, pose: moved }).landmarks;
  };
  const torsoSide = (pose: typeof STANDING) => {
    const result = compareLimbs(lean(pose, 0.25), lean(pose, 0), 0.8);
    return result.status === 'compared' ? result.limbs.find((item) => item.limb === 'torso')?.side : undefined;
  };
  // 둘 다 화면 오른쪽으로 기울여야 한다. 마주 본 사람에게는 자기 왼쪽, 뒤돌아선 사람에게는 자기 오른쪽이다.
  assert.equal(torsoSide(facingCamera(STANDING)), 'left');
  assert.equal(torsoSide(STANDING), 'right');
});

test('앞뒤가 반대면 팔다리보다 먼저 돌아서라고 한다', () => {
  const front = fakeObservation({ box: BOX, pose: facingCamera(STANDING) }).landmarks;
  const toBack = compareLimbs(standing.landmarks, front, 0.8);
  const toFront = compareLimbs(front, standing.landmarks, 0.8);
  assert.equal(toBack.status === 'compared' && toBack.worst.adjustment, 'turn-back');
  assert.equal(toFront.status === 'compared' && toFront.worst.adjustment, 'turn-front');
});

test('팔이 꺾인 방향은 같아도 손 높이가 다르면 손을 올리라고 한다 (팔꿈치가 카메라 쪽으로 나온 엄지척)', () => {
  const at = (x: number, y: number) => ({ x, y, confidence: 0.9 });
  const body = { nose: at(0.5, 0.15), leftShoulder: at(0.6, 0.3), rightShoulder: at(0.4, 0.3), leftElbow: at(0.65, 0.45), leftWrist: at(0.66, 0.6) };
  // 레퍼런스: 오른손이 어깨 높이. 지금: 팔꿈치가 내려가 있어 손이 가슴 높이인데 아래팔 방향은 똑같다.
  const reference = { ...body, rightElbow: at(0.38, 0.4), rightWrist: at(0.42, 0.3) };
  const current = { ...body, rightElbow: at(0.38, 0.48), rightWrist: at(0.42, 0.38) };
  const result = compareLimbs(reference, current, 1);
  assert.equal(result.status, 'compared');
  if (result.status !== 'compared') return;
  assert.equal(result.worst.limb, 'rightForearm');
  assert.equal(result.worst.adjustment, 'raise');
  assert.equal(result.worst.side, 'right');
  assert.ok(result.worst.differenceDegrees > 25, String(result.worst.differenceDegrees));
  // 손 높이가 같으면 손 높이 때문에 깎이지 않는다.
  const same = compareLimbs(reference, reference, 1);
  assert.equal(same.status === 'compared' ? same.score : null, 100);
});

/** 무릎을 골반 높이로 올려 앉은 자세를 만든다. */
function seated(observation: ReturnType<typeof fakeObservation>) {
  const landmarks = { ...observation.landmarks };
  for (const side of ['left', 'right'] as const) {
    const hip = landmarks[`${side}Hip`]!, knee = landmarks[`${side}Knee`]!;
    landmarks[`${side}Knee`] = { ...knee, y: hip.y + 0.01 };
  }
  return { ...observation, landmarks };
}

test('선 사람과 앉은 사람을 가린다', () => {
  assert.equal(postureOf(standing.landmarks, 0.75), 'standing');
  assert.equal(postureOf(seated(standing).landmarks, 0.75), 'sitting');
});

test('무릎이 안 보이면 앉았는지 모른다고 한다', () => {
  const { leftKnee: _l, rightKnee: _r, ...upper } = standing.landmarks;
  assert.equal(postureOf(upper, 0.75), null);
});

test('두 다리의 판정이 다르거나 앉았다는 무릎이 흐리면 모른다고 한다', () => {
  const landmarks = { ...standing.landmarks };
  landmarks.leftKnee = { ...landmarks.leftKnee!, y: landmarks.leftHip!.y };
  assert.equal(postureOf(landmarks, 0.75), null);
  const faint = seated(standing).landmarks;
  faint.leftKnee = { ...faint.leftKnee!, confidence: 0.17 };
  faint.rightKnee = { ...faint.rightKnee!, confidence: 0.17 };
  assert.equal(postureOf(faint, 0.75), null);
});

test('정면으로 의자에 앉은 사람(짧아 보이는 허벅지, 긴 정강이)은 섰다고 하지 않는다', () => {
  const landmarks = { ...standing.landmarks };
  for (const side of ['left', 'right'] as const) {
    const hip = landmarks[`${side}Hip`]!, ankle = landmarks[`${side}Ankle`]!;
    landmarks[`${side}Knee`] = { ...landmarks[`${side}Knee`]!, y: hip.y + 0.42 * (ankle.y - hip.y) };
  }
  assert.equal(postureOf(landmarks, 0.75), null);
  assert.equal(looksSeatedFacing(landmarks), true);
  assert.equal(looksSeatedFacing(standing.landmarks), false);
});
