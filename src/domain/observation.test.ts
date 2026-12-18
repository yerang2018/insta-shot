import assert from 'node:assert/strict';
import test from 'node:test';
import { fitGuideFrame, projectIntoGuide } from './observation.ts';
import { fakeObservation, placeInFrame } from './test-observations.ts';

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('비교 틀: 레퍼런스가 카메라보다 덜 길쭉하면 위아래를 잘라 낸다', () => {
  // 카메라 3:4(0.75), 레퍼런스 4:5(0.8)
  const guide = fitGuideFrame(0.75, 0.8);
  near(guide.x, 0);
  near(guide.width, 1);
  near(guide.height, 0.9375);
  near(guide.y, 0.03125);
});

test('비교 틀: 레퍼런스가 카메라보다 더 길쭉하면 양옆을 잘라 낸다', () => {
  // 카메라 3:4(0.75), 레퍼런스 9:16(0.5625)
  const guide = fitGuideFrame(0.75, 0.5625);
  near(guide.y, 0);
  near(guide.height, 1);
  near(guide.width, 0.75);
  near(guide.x, 0.125);
});

test('비교 틀: 비율이 같으면 화면 전체다', () => {
  assert.deepEqual(fitGuideFrame(0.8, 0.8), { x: 0, y: 0, width: 1, height: 1 });
});

test('비교 틀: 비율 값이 이상하면 화면 전체를 쓴다', () => {
  assert.deepEqual(fitGuideFrame(0, 0.8), { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(fitGuideFrame(0.75, Number.NaN), { x: 0, y: 0, width: 1, height: 1 });
});

test('비율이 다른 카메라 장면도 비교 틀 좌표로 옮기면 레퍼런스와 같은 숫자가 된다', () => {
  const reference = fakeObservation({ box: { x: 0.3, y: 0.1, width: 0.4, height: 0.8 } });
  const onCamera = placeInFrame(reference, 9 / 16);
  const projected = projectIntoGuide(onCamera, reference.frameAspect);

  assert.ok(projected.person);
  near(projected.person.x, 0.3);
  near(projected.person.y, 0.1);
  near(projected.person.width, 0.4);
  near(projected.person.height, 0.8);
  near(projected.landmarks.nose!.x, reference.landmarks.nose!.x);
  near(projected.landmarks.leftAnkle!.y, reference.landmarks.leftAnkle!.y);
  near(projected.frameAspect, 0.8);
  assert.deepEqual(projected.edges, { top: false, bottom: false, left: false, right: false });
});

test('비교 틀 밖으로 나간 관절은 버리고, 사람 틀은 잘라 내며 어느 쪽이 잘렸는지 알려 준다', () => {
  // 3:4 카메라에서 발목이 화면 맨 아래(98% 지점)에 걸쳐 있다. 4:5 비교 틀은 위아래가 잘리므로 발목이 틀 밖이다.
  const observation = fakeObservation({ box: { x: 0.3, y: 0.22, width: 0.4, height: 0.8 }, frameAspect: 0.75 });
  const projected = projectIntoGuide(observation, 0.8);

  assert.ok(projected.person);
  assert.equal(projected.edges.bottom, true);
  assert.equal(projected.edges.top, false);
  near(projected.person.y + projected.person.height, 1);
  assert.equal(projected.landmarks.leftAnkle, undefined);
  assert.equal(projected.landmarks.rightAnkle, undefined);
  assert.ok(projected.landmarks.leftKnee);
});

test('사람이 비교 틀에 전혀 안 걸리면 사람 없음으로 본다', () => {
  // 9:16 레퍼런스는 3:4 카메라의 양옆 12.5%씩을 쓰지 않는다. 그 바깥에만 서 있는 사람.
  const observation = fakeObservation({ box: { x: 0.0, y: 0.2, width: 0.1, height: 0.6 }, frameAspect: 0.75 });
  const projected = projectIntoGuide(observation, 0.5625);
  assert.equal(projected.person, null);
});

test('기울기 값은 그대로 따라온다', () => {
  const observation = fakeObservation({ box: { x: 0.3, y: 0.1, width: 0.4, height: 0.8 }, rollDegrees: 4 });
  assert.equal(projectIntoGuide(observation, 0.8).rollDegrees, 4);
  assert.equal(projectIntoGuide({ ...observation, rollDegrees: undefined }, 0.8).rollDegrees, undefined);
});
