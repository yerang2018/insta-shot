import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findTiles, samePhoto, type Pixels } from './sort-selfies/grid.ts';
import { BAD_REASONS, GOOD_REASONS } from './sort-selfies/reasons.ts';
import { createSorter, type SortFile } from './sort-selfies/server.ts';

/** 바탕색 하나로 채운 화면. 여기에 사진 칸과 글자를 그린다. */
function screen(width: number, height: number, background: number) {
  const data = new Uint8ClampedArray(width * height * 4).fill(background);
  // 사진처럼 값이 들쭉날쭉한 칸. seed가 다르면 다른 사진이다.
  const photo = (x0: number, y0: number, w: number, h: number, seed: number) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) {
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[at + c] = 60 + ((x * 7 + y * 13 + seed * 31 + c * 17) % 130);
    }
  };
  const image: Pixels = { data, width, height };
  return { image, photo };
}

/** 아이폰 13 프로필 화면: 위에 머리글, 가운데 3열, 맨 아래 줄은 화면 밖으로 잘린다. */
function phone(background: number, gap = 3) {
  const made = screen(1170, 2532, background), tile = (1170 - gap * 2) / 3, high = Math.round(tile / 0.75);
  made.photo(60, 60, 220, 50, 1); // 시계
  made.photo(40, 200, 700, 90, 2); // 머리글
  const top = 500;
  for (let row = 0; row < 4; row++) for (let column = 0; column < 3; column++) made.photo(Math.round(column * (tile + gap)), top + row * (high + gap), Math.round(tile), high, 10 + row * 3 + column);
  return { ...made, tile, high, top };
}

test('아이폰 프로필 화면에서 온전한 칸만 위에서부터 찾는다', () => {
  for (const background of [255, 0]) {
    const { image, tile, high, top } = phone(background);
    const tiles = findTiles(image);
    assert.equal(tiles.length, 9, `바탕 ${background}: ${tiles.length}칸`); // 네 번째 줄은 화면 밖으로 잘렸다
    // 가장자리는 두 픽셀씩 덜어 내므로 칸보다 크면 안 되고, 5픽셀 넘게 작아도 안 된다.
    assert.ok(tiles[0]!.y >= top && tiles[0]!.y <= top + 4 && tiles[0]!.x <= 1);
    for (const box of tiles) { assert.ok(box.width <= tile + 1 && box.width >= tile - 5, `너비 ${box.width}`); assert.ok(box.height <= high && box.height >= high - 6, `높이 ${box.height}`); }
  }
});

test('줄여서 녹화된 화면에서도 가는 줄을 찾고, 머리글에 가린 줄은 뺀다', () => {
  const { image } = phone(255), width = 886, height = 1918, data = new Uint8ClampedArray(width * height * 4);
  // 넓이 평균으로 줄인다. 3픽셀짜리 줄이 2.3픽셀이 되면서 옆 사진과 섞인다.
  const ratio = image.width / width;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
    let sum = 0, count = 0;
    for (let v = Math.floor(y * ratio); v < (y + 1) * ratio && v < image.height; v++) for (let u = Math.floor(x * ratio); u < (x + 1) * ratio; u++) { sum += image.data[(v * image.width + u) * 4 + c]!; count++; }
    data[(y * width + x) * 4 + c] = sum / count;
  }
  assert.equal(findTiles({ data, width, height }).length, 9);
  // 첫 줄의 위쪽을 흰 머리글이 덮으면 그 줄만 빠진다.
  for (let y = 0; y < 450; y++) for (let x = 0; x < width * 4; x++) data[y * width * 4 + x] = 255;
  assert.equal(findTiles({ data, width, height }).length, 6);
});

test('컴퓨터 화면에서 옆 메뉴가 있어도 바둑판을 찾는다', () => {
  const { image, photo } = screen(2400, 1500, 255);
  for (let i = 0; i < 6; i++) photo(40, 80 + i * 200, 160, 50, i); // 옆 메뉴
  photo(700, 60, 900, 120, 90); // 프로필 머리글
  for (let row = 0; row < 2; row++) for (let column = 0; column < 4; column++) photo(500 + column * 404, 260 + row * 537, 400, 533, 20 + row * 4 + column);
  const tiles = findTiles(image);
  assert.equal(tiles.length, 8);
  assert.deepEqual(tiles[0], { x: 500, y: 260, width: 400, height: 533 });
  photo(40, 770, 160, 60, 95); // 메뉴 글자가 바둑판의 가로줄과 같은 높이에 있어도 찾는다
  assert.equal(findTiles(image).length, 8);
});

test('흰 벽 앞에서 찍어 가장자리가 하얀 사진이 있어도 칸을 놓치지 않는다', () => {
  const { image, photo } = screen(1170, 1200, 255);
  for (let row = 0; row < 2; row++) for (let column = 0; column < 3; column++) {
    const white = row === 0 && column === 1 ? 60 : 0; // 가운데 사진의 왼쪽 60픽셀이 흰색
    photo(column * 391 + white, 80 + row * 521, 388 - white, 517, row * 3 + column);
  }
  const tiles = findTiles(image);
  assert.equal(tiles.length, 6);
  assert.ok(tiles.every((box) => box.width >= 388 - 61));
});

test('사진 한 장짜리 캡처는 바둑판이 아니다', () => {
  const { image, photo } = screen(1170, 2532, 255);
  photo(0, 400, 1170, 1462, 5); photo(40, 200, 400, 80, 6); photo(40, 1950, 900, 60, 7);
  assert.deepEqual(findTiles(image), []);
});

test('게시물 캡처의 머리글 빈 곳이 칸 한 줄처럼 보여도 자르지 않는다', () => {
  // 2026-12-27 기준 셀카 캡처 하나가 세 조각으로 잘렸다: 칸 간격과 맞는 흰 줄이 우연히 한 번 나왔다.
  const { image, photo } = screen(1170, 2532, 255);
  for (let column = 0; column < 3; column++) photo(column * 391, 156, 388, 517, column);
  photo(0, 760, 1170, 1462, 9);
  assert.deepEqual(findTiles(image).filter((box) => box.height > 0).length, 0);
});

test('같은 사진을 두 번 캡처하면 같은 사진으로 본다', () => {
  const one = Array.from({ length: 256 }, (_, i) => (i * 37) % 200), again = one.map((value, i) => value + (i % 3) - 1), other = one.map((value) => (value + 60) % 200);
  assert.equal(samePhoto(one, again), true);
  assert.equal(samePhoto(one, other), false);
  assert.equal(samePhoto([], []), false);
});

const thumb = (seed: number) => Array.from({ length: 256 }, (_, i) => (i * 37 + seed * 53) % 200);
const read = (height: number, frameAspect = 0.75) => JSON.stringify({ frameAspect, face: { box: { x: 0.3, y: 0.2, width: 0.3, height }, roll: 0, yaw: 0, pitch: 5 } });

test('나누기 화면의 서버: 자른 사진을 모으고, 겹친 것은 빼고, 판단과 이유를 남긴다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sort-selfies-test-'));
  mkdirSync(join(root, 'inbox', 'a'), { recursive: true });
  writeFileSync(join(root, 'inbox', 'a', 'one.png'), 'x'); writeFileSync(join(root, 'inbox', 'two.jpg'), 'y'); writeFileSync(join(root, 'inbox', '메모.txt'), 'z');
  // 얼굴 읽기는 맥북에서만 되므로, 여기서는 세 번째 사진만 얼굴이 작다고 적어 준다.
  const server = createSorter(root, async (photos) => { for (const file of readdirSync(photos).filter((name) => name.endsWith('.jpg'))) writeFileSync(join(photos, file.replace('.jpg', '.json')), read(file.startsWith('s0003') ? 0.05 : 0.3)); });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown) => { const reply = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { code: reply.status, body: reply.ok ? await reply.json() as Record<string, unknown> : null }; };
  try {
    assert.deepEqual((await (await fetch(`${base}/state`)).json() as { waiting: string[] }).waiting, ['a/one.png', 'two.jpg']);
    const jpeg = Buffer.from('사진').toString('base64');
    assert.deepEqual((await post('/cut', { path: 'a/one.png', tiles: [{ jpeg, thumb: thumb(1) }, { jpeg, thumb: thumb(2) }, { jpeg, thumb: thumb(1) }] })).body, { added: 2, same: 1 });
    assert.deepEqual((await post('/cut', { path: 'a/one.png', tiles: [{ jpeg, thumb: thumb(9) }] })).body, { added: 0, same: 0 }, '한 번 자른 파일은 다시 자르지 않는다');
    assert.deepEqual((await post('/cut', { path: '../밖.jpg', whole: { thumb: thumb(5) } })).body, { added: 0, same: 0 }, '폴더 밖의 파일은 받지 않는다');
    assert.deepEqual((await post('/cut', { path: 'two.jpg', whole: { thumb: thumb(3) } })).body, { added: 1, same: 0 });
    const state = (await post('/read', {})).body as { photos: unknown[]; hidden: unknown };
    assert.deepEqual(state.photos, [{ id: 's0001', group: 'a' }, { id: 's0002', group: 'a' }]);
    assert.deepEqual(state.hidden, { '얼굴이 너무 작음': 1 });
    await post('/choose', { id: 's0001', is: 'bad', reasons: ['mid-long', 'other', '없는 이유', 'good-angle'], note: ' 턱이 들림 ' });
    await post('/choose', { id: 's0002', is: 'good', reasons: [] });
    assert.equal((await post('/choose', { id: 's9999', is: 'good' })).code, 404);
    const saved = JSON.parse(readFileSync(join(root, 'sort.json'), 'utf8')) as SortFile;
    assert.deepEqual(saved.choices, { s0001: { is: 'bad', reasons: ['mid-long', 'other'], note: '턱이 들림' }, s0002: { is: 'good' } });
    await post('/choose', { id: 's0002' });
    assert.equal('s0002' in (JSON.parse(readFileSync(join(root, 'sort.json'), 'utf8')) as SortFile).choices, false, '되돌리면 판단이 지워진다');
    assert.equal((await fetch(`${base}/choose`, { method: 'POST', body: '{}' })).status, 415, '다른 웹사이트가 보낼 수 있는 모양은 받지 않는다');
    for (const path of ['/', '/grid.js', '/reasons.js', '/photo?id=s0001']) assert.equal((await fetch(base + path)).status, 200, path);
  } finally { server.close(); rmSync(root, { recursive: true, force: true }); }
});

test('이유마다 단추 키가 겹치지 않는다', () => {
  for (const list of [BAD_REASONS, GOOD_REASONS]) { assert.equal(new Set(list.map((reason) => reason.key)).size, list.length); assert.equal(new Set(list.map((reason) => reason.id)).size, list.length); }
});
