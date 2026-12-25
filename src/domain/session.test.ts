/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { initialSession, mergeReferences, sessionReducer } from './session.ts';
import type { Photo } from './session.ts';

const photo = (id: string): Photo => ({ id, uri: `file:///${id}.jpg`, width: 1080, height: 1440 });

test('accumulating batches deduplicates asset ids and URIs and respects 10-photo cap', () => {
  const existing = [photo('a'), photo('b')];
  const added = [photo('a'), { ...photo('c'), uri: existing[1].uri }, ...Array.from({ length: 20 }, (_, i) => photo(`new-${i}`))];
  const result = mergeReferences(existing, added);
  assert.equal(result.length, 10);
  assert.deepEqual(result.slice(0, 2), existing);
  assert.equal(new Set(result.map((item) => item.uri)).size, 10);
});

test('does not enter camera or accept capture without any references', () => {
  const state = initialSession;
  assert.equal(sessionReducer(state, { type: 'open-camera' }).stage, 'references');
  assert.equal(sessionReducer(state, { type: 'captured', photo: photo('scene') }).scene, null);
});

test('one reference supports capture, retake, and cancellation', () => {
  let state = sessionReducer(initialSession, { type: 'add', photos: [photo('a')] });
  state = sessionReducer(state, { type: 'open-camera' });
  assert.equal(state.stage, 'camera');
  state = sessionReducer(state, { type: 'captured', photo: photo('scene') });
  // 찍어도 촬영 화면에 그대로 있다.
  assert.equal(state.stage, 'camera');
  assert.equal(state.scene?.id, 'scene');
  state = sessionReducer(state, { type: 'open-review' });
  assert.equal(state.stage, 'review');
  state = sessionReducer(state, { type: 'back' });
  assert.equal(state.stage, 'camera');
  state = sessionReducer(state, { type: 'open-review' });
  state = sessionReducer(state, { type: 'retake' });
  assert.equal(state.stage, 'camera');
  assert.equal(state.scene?.id, 'scene');
  assert.equal(state.references.length, 1);
});

test('the review needs a shot, and leaving the camera keeps the last shot', () => {
  let state = sessionReducer(initialSession, { type: 'add', photos: [photo('a'), photo('b')] });
  state = sessionReducer(state, { type: 'open-camera' });
  assert.equal(sessionReducer(state, { type: 'open-review' }).stage, 'camera');
  state = sessionReducer(state, { type: 'captured', photo: photo('scene') });
  state = sessionReducer(state, { type: 'back' });
  assert.equal(state.stage, 'check');
  assert.equal(state.scene?.id, 'scene');
  assert.equal(state.references.length, 2);
});

test('removing down to one reference keeps camera available, removing last returns to selection', () => {
  const state = { ...initialSession, stage: 'camera' as const, references: [photo('a'), photo('b')] };
  const oneLeft = sessionReducer(state, { type: 'remove', id: 'a' });
  assert.equal(oneLeft.stage, 'camera');
  const noneLeft = sessionReducer(oneLeft, { type: 'remove', id: 'b' });
  assert.equal(noneLeft.stage, 'references');
  assert.equal(sessionReducer(noneLeft, { type: 'open-camera' }).stage, 'references');
});

test('rejects malformed photos and can reset the full session', () => {
  assert.equal(mergeReferences([], [{ ...photo('bad'), width: 0 }]).length, 0);
  const state = { mode: 'reference' as const, themeId: null, selfie: false, stage: 'review' as const, references: [photo('a'), photo('b')], scene: photo('scene') };
  assert.deepEqual(sessionReducer(state, { type: 'reset' }), initialSession);
});

test('a reference can be swapped for its trimmed copy in place', () => {
  let state = sessionReducer(initialSession, { type: 'add', photos: [photo('a'), photo('b')] });
  state = sessionReducer(state, { type: 'replace', id: 'a', photo: { ...photo('a'), uri: 'file:///a-trimmed.jpg', height: 800 } });
  assert.deepEqual(state.references.map((item) => item.uri), ['file:///a-trimmed.jpg', photo('b').uri]);
  assert.equal(state.references[0]!.id, 'a');
});

test('reference check sits between selection and camera', () => {
  assert.equal(sessionReducer(initialSession, { type: 'open-check' }).stage, 'references');
  let state = sessionReducer(initialSession, { type: 'add', photos: [photo('a')] });
  state = sessionReducer(state, { type: 'open-check' });
  assert.equal(state.stage, 'check');
  state = sessionReducer(state, { type: 'open-camera' });
  state = sessionReducer(state, { type: 'back' });
  assert.equal(state.stage, 'check');
  assert.equal(sessionReducer(state, { type: 'back' }).stage, 'references');
});

test('recommend mode shoots without references and goes back to the start screen', () => {
  let state = sessionReducer(initialSession, { type: 'open-recommend' });
  assert.deepEqual([state.stage, state.mode], ['camera', 'recommend']);
  state = sessionReducer(state, { type: 'captured', photo: photo('scene') });
  assert.equal(state.scene?.id, 'scene');
  state = sessionReducer(state, { type: 'open-review' });
  assert.equal(state.stage, 'review');
  state = sessionReducer(state, { type: 'retake' });
  assert.equal(state.stage, 'camera');
  assert.equal(sessionReducer(state, { type: 'back' }).stage, 'references');
});

test('opening the camera with references leaves recommend mode, and references are kept in both', () => {
  let state = sessionReducer({ ...initialSession, references: [photo('a')] }, { type: 'open-recommend' });
  assert.equal(state.references.length, 1);
  state = sessionReducer(sessionReducer(state, { type: 'back' }), { type: 'open-camera' });
  assert.deepEqual([state.stage, state.mode], ['camera', 'reference']);
  assert.equal(sessionReducer(state, { type: 'back' }).stage, 'check');
});

test('a theme opens the camera right away, and leaving it for another mode forgets the theme', () => {
  let state = sessionReducer({ ...initialSession, references: [photo('a')] }, { type: 'open-theme', themeId: 'street' });
  assert.deepEqual([state.stage, state.mode, state.themeId], ['camera', 'recommend', 'street']);
  state = sessionReducer(state, { type: 'captured', photo: { ...photo('scene'), composition: { framing: 'full', side: 'center', torso: 0.2, noseY: 0.36, centerX: 0.5, themeId: 'street', cardId: 'street-1' } } });
  assert.equal(state.scene?.composition?.cardId, 'street-1');
  state = sessionReducer(state, { type: 'back' });
  assert.deepEqual([state.stage, state.themeId], ['references', 'street']);
  assert.equal(sessionReducer(state, { type: 'open-recommend' }).themeId, null);
  assert.equal(sessionReducer(state, { type: 'open-camera' }).themeId, null);
  assert.equal(sessionReducer(state, { type: 'open-theme', themeId: 'cafe' }).themeId, 'cafe');
});

test('selfie opens the camera on the front side without a reference, and other entries go back to the back camera', () => {
  let state = sessionReducer(initialSession, { type: 'open-selfie' });
  assert.deepEqual([state.stage, state.mode, state.selfie, state.themeId], ['camera', 'recommend', true, null]);
  state = sessionReducer(state, { type: 'captured', photo: { ...photo('scene'), selfie: true } });
  assert.equal(state.scene?.selfie, true);
  state = sessionReducer(state, { type: 'back' });
  assert.equal(sessionReducer(state, { type: 'open-recommend' }).selfie, false);
  assert.equal(sessionReducer(state, { type: 'open-theme', themeId: 'street' }).selfie, false);
  assert.equal(sessionReducer({ ...state, references: [photo('a')] }, { type: 'open-camera' }).selfie, false);
});
