import assert from 'node:assert/strict';
import test from 'node:test';
import { afterTry, MAX_SAVE_TRIES, waitFor, type WaitingPhoto } from './save-queue.ts';

test('찍은 순서대로 줄을 서고, 같은 사진은 두 번 서지 않는다', () => {
  let queue: WaitingPhoto[] = [];
  queue = waitFor(queue, 'a'); queue = waitFor(queue, 'b'); queue = waitFor(queue, 'a');
  assert.deepEqual(queue.map((photo) => photo.uri), ['a', 'b']);
});

test('저장된 사진만 빠지고 나머지는 순서 그대로 기다린다', () => {
  const queue = afterTry([{ uri: 'a', tries: 0 }, { uri: 'b', tries: 0 }, { uri: 'c', tries: 0 }], 'b', true);
  assert.deepEqual(queue.map((photo) => photo.uri), ['a', 'c']);
});

test('저장하지 못한 사진은 남아서 다음에 다시 저장한다', () => {
  const queue = afterTry([{ uri: 'a', tries: 0 }, { uri: 'b', tries: 0 }], 'a', false);
  assert.deepEqual(queue, [{ uri: 'a', tries: 1 }, { uri: 'b', tries: 0 }]);
});

test('같은 사진이 정해진 횟수만큼 안 되면 그만 붙든다', () => {
  let queue: WaitingPhoto[] = waitFor([], 'a');
  for (let i = 1; i < MAX_SAVE_TRIES; i++) { queue = afterTry(queue, 'a', false); assert.equal(queue.length, 1); }
  assert.deepEqual(afterTry(queue, 'a', false), []);
  // 그 뒤 비교 화면의 단추로 다시 넣으면 처음부터 센다.
  assert.deepEqual(waitFor([], 'a'), [{ uri: 'a', tries: 0 }]);
});
