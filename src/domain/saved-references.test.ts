import assert from 'node:assert/strict';
import test from 'node:test';
import { fileNameOf, packReferences, unpackReferences } from './saved-references.ts';
import type { Photo } from './session.ts';

const plain: Photo = { id: 'a', uri: 'file:///old/ImagePicker/A%201.jpg', width: 1200, height: 1600, focalLength35mm: 26 };
const cropped: Photo = {
  id: 'b', uri: 'file:///old/ImageManipulator/B.jpg', width: 1170, height: 1560, focalLength35mm: null, manual: true,
  original: { uri: 'file:///old/ImagePicker/B-full.png', width: 1170, height: 2532 }, crop: { x: 0, y: 0.18, width: 1, height: 0.62 },
};
const here = (file: string) => `file:///new/references/${encodeURIComponent(file)}`;

test('적어 뒀다가 다시 읽으면 주소만 새 폴더로 바뀌고 나머지는 같다', () => {
  const { saved, files } = packReferences([plain, cropped], 'b');
  assert.deepEqual(files, [plain.uri, cropped.uri, cropped.original!.uri]);
  const { photos, activeId } = unpackReferences(JSON.parse(JSON.stringify(saved)), here);
  assert.equal(activeId, 'b');
  assert.deepEqual(photos, [
    { ...plain, uri: 'file:///new/references/A%201.jpg' },
    { ...cropped, uri: 'file:///new/references/B.jpg', original: { ...cropped.original!, uri: 'file:///new/references/B-full.png' } },
  ]);
  // 앱을 새로 깔아 폴더가 또 바뀌어도 같은 이름으로 적힌다.
  assert.deepEqual(packReferences(photos, 'b').saved, saved);
});

test('파일이 없는 사진은 빼고, 원본만 없으면 잘린 사진은 남긴다', () => {
  const { saved } = packReferences([plain, cropped], 'a');
  const { photos, activeId } = unpackReferences(saved, (file) => (file === 'B.jpg' ? here(file) : null));
  assert.equal(activeId, null);
  assert.equal(photos.length, 1);
  assert.equal(photos[0]!.id, 'b');
  assert.equal(photos[0]!.original, undefined);
  assert.equal(photos[0]!.crop, undefined);
});

test('깨진 내용은 빈 목록으로 본다', () => {
  for (const broken of [null, 'text', 3, {}, { version: 2, photos: [] }, { version: 1, photos: 'x' }, { version: 1, photos: [null, 5, { id: 'a' }, { id: 'a', file: '../x', width: 1, height: 1 }, { id: '', file: 'x', width: 1, height: 1 }, { id: 'a', file: 'x', width: 0, height: 5 }] }]) {
    assert.deepEqual(unpackReferences(broken, here), { photos: [], activeId: null });
  }
});

test('주소에서 파일 이름만 꺼낸다', () => {
  assert.equal(fileNameOf('file:///a/b/c%20d.jpg?x=1'), 'c d.jpg');
  assert.equal(fileNameOf('file:///a/100%.jpg'), '100%.jpg');
});
