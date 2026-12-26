/**
 * 셀카를 한 장씩 보며 "괜찮음 / 안 괜찮음"과 그 이유로 나누는 화면(DESIGN.md 12-3의 11번). 맥북 안에서만 열린다.
 * 쓰는 법: npm run sort-selfies            (기본 폴더 local-notes/selfie-sort)
 *          npm run sort-selfies -- 폴더 [--port 4180]
 *
 * 폴더 모양
 *   inbox/      받은 것을 넣는 곳. 바둑판을 내리며 찍은 화면 기록, 바둑판 캡처, 사진 한 장 모두 된다. 한 사람(계정)의 것은 한 폴더에 모은다(inbox/a, inbox/b).
 *               폴더 이름에 계정 이름이나 사람 이름을 쓰지 않는다.
 *   photos/     한 장씩 자른 사진과 읽은 값(.json). 이 도구가 만든다.
 *   sort.json   어느 사진이 누구 묶음인지, 예랑님이 무엇으로 나눴는지. 이 도구가 만든다.
 * 사진과 이 파일들은 커밋하지 않는다(local-notes 아래에 둔다). 밖으로 보내는 것은 없다.
 */
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { samePhoto, type Box } from './grid.ts';
import { knownReasons } from './reasons.ts';
import { MIN_FACE_HEIGHT, type PhotoReading } from '../intake-selfies/intake.ts';

/** 예랑님의 판단 한 장. reasons는 reasons.ts의 이름, note는 "기타"에 직접 쓴 글이다. */
export type Choice = { is: 'good' | 'bad' | 'skip'; reasons?: string[]; note?: string };
/** 읽은 값. content는 화면 캡처에서 사진이 있는 부분(0~1)이고, 캡처가 아니면 없다. */
type Reading = PhotoReading & { content?: Box };

export type SortFile = {
  /** 처리한 inbox 파일. 다시 켜도 또 자르지 않는다. */
  done: string[];
  photos: { id: string; file: string; group: string; thumb: number[] }[];
  choices: Record<string, Choice>;
};

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/jpeg' };
const VIDEO_TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.mov': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm' };
const isUsable = (name: string) => { const ending = extname(name).toLowerCase(); return ending in TYPES || ending in VIDEO_TYPES; };
const MAX_BODY = 80_000_000;

/** inbox의 사진과 화면 기록들. 폴더 한 겹까지 본다. 묶음은 폴더 이름이고, 폴더 없이 넣은 것은 파일마다 따로 묶는다. */
export function listInbox(root: string): { path: string; group: string }[] {
  const inbox = join(root, 'inbox');
  if (!existsSync(inbox)) return [];
  return readdirSync(inbox).filter((name) => !name.startsWith('.')).sort().flatMap((name) => {
    if (statSync(join(inbox, name)).isDirectory()) return readdirSync(join(inbox, name)).filter(isUsable).sort().map((file) => ({ path: `${name}/${file}`, group: name }));
    return isUsable(name) ? [{ path: name, group: name }] : [];
  });
}

/** 읽은 값으로 보아 셀카일 수 없는 사진이면 그 이유. 각도는 따지지 않는다(이상한 각도도 "안 괜찮음"의 예가 된다). */
export function notSelfie(reading: PhotoReading): string | null {
  if (!reading.face) return '얼굴 없음';
  if (reading.frameAspect >= 1.05) return '가로 사진';
  return reading.face.box.height < MIN_FACE_HEIGHT ? '얼굴이 너무 작음' : null;
}

export function createSorter(root: string, read: ((photos: string) => Promise<void>) | null): Server {
  const photosDir = join(root, 'photos'), sortPath = join(root, 'sort.json');
  mkdirSync(join(root, 'inbox'), { recursive: true }); mkdirSync(photosDir, { recursive: true });
  const sort: SortFile = existsSync(sortPath) ? JSON.parse(readFileSync(sortPath, 'utf8')) as SortFile : { done: [], photos: [], choices: {} };
  // 쓰는 도중에 꺼져도 나눠 둔 것이 사라지지 않게, 옆에 다 쓴 다음 이름을 바꾼다.
  const save = () => { writeFileSync(`${sortPath}.new`, JSON.stringify(sort)); renameSync(`${sortPath}.new`, sortPath); };
  const readingOf = (file: string): Reading | null => {
    const path = join(photosDir, `${file.slice(0, -extname(file).length)}.json`);
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as Reading : null;
  };
  /** 아이폰 원본(HEIC)은 브라우저가 못 여는 경우가 있어 맥북의 sips로 바꾼다. 돌려준 파일은 임시 파일이다. */
  const openable = (path: string): string => {
    if (extname(path).toLowerCase() !== '.heic') return path;
    const out = join(mkdtempSync(join(tmpdir(), 'sort-selfies-')), 'photo.jpg');
    execFileSync('sips', ['-s', 'format', 'jpeg', path, '--out', out], { stdio: 'ignore' });
    return out;
  };

  const state = () => {
    const done = new Set(sort.done);
    const shown: { id: string; group: string; content?: Box }[] = [], hidden: Record<string, number> = {};
    for (const photo of sort.photos) {
      const reading = readingOf(photo.file), why = reading && notSelfie(reading);
      if (why) hidden[why] = (hidden[why] ?? 0) + 1; else shown.push({ id: photo.id, group: photo.group, ...(reading?.content ? { content: reading.content } : {}) });
    }
    return { waiting: listInbox(root).map((item) => item.path).filter((path) => !done.has(path)), photos: shown, hidden, choices: sort.choices };
  };

  /** more가 true면 같은 파일에서 더 보낼 칸이 있다(화면 기록은 멈춘 화면마다 나누어 보낸다). */
  type Cut = { tiles?: { jpeg: string; thumb: number[] }[]; whole?: { thumb: number[] }; more?: boolean };
  const cut = (path: string, body: Cut) => {
    const item = listInbox(root).find((one) => one.path === path);
    if (!item || sort.done.includes(path)) return { added: 0, same: 0 };
    let added = 0, same = 0;
    const add = (thumb: number[], write: (file: string) => void, ending: string) => {
      if (sort.photos.some((photo) => samePhoto(photo.thumb, thumb))) { same++; return; }
      const id = `s${String(sort.photos.length + 1).padStart(4, '0')}`, file = `${id}${ending}`;
      write(join(photosDir, file)); sort.photos.push({ id, file, group: item.group, thumb }); added++;
    };
    for (const tile of body.tiles ?? []) add(tile.thumb, (file) => writeFileSync(file, Buffer.from(tile.jpeg, 'base64')), '.jpg');
    if (body.whole) {
      const from = openable(join(root, 'inbox', path));
      add(body.whole.thumb, (file) => copyFileSync(from, file), extname(from).toLowerCase());
    }
    if (!body.more) sort.done.push(path);
    save();
    return { added, same };
  };

  const bodyOf = async (request: IncomingMessage) => {
    const parts: Buffer[] = []; let size = 0;
    for await (const part of request) { size += (part as Buffer).length; if (size > MAX_BODY) throw new Error('너무 큼'); parts.push(part as Buffer); }
    return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') as Record<string, unknown>;
  };

  return createServer(async (request, response) => {
    const send = (code: number, type: string, body: string | Buffer) => { response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); response.end(body); };
    const json = (value: unknown) => send(200, 'application/json', JSON.stringify(value));
    try {
      // 다른 웹사이트가 이 화면에 몰래 말을 걸지 못하게, 이 컴퓨터 주소로 온 것만 받는다.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.host ?? '')) return send(403, 'text/plain', '');
      const url = new URL(request.url ?? '/', 'http://localhost'), here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
      if (request.method === 'POST') {
        if (request.headers['content-type'] !== 'application/json') return send(415, 'text/plain', '');
        const body = await bodyOf(request);
        if (url.pathname === '/cut') return json(cut(String(body.path), body as Cut));
        if (url.pathname === '/read') { if (read && sort.photos.some((photo) => !readingOf(photo.file))) await read(photosDir); return json(state()); }
        if (url.pathname === '/choose') {
          const id = String(body.id), is = body.is;
          if (!sort.photos.some((photo) => photo.id === id)) return send(404, 'text/plain', '');
          if (is === 'good' || is === 'bad' || is === 'skip') {
            const reasons = knownReasons(is, body.reasons), note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';
            sort.choices[id] = { is, ...(reasons.length ? { reasons } : {}), ...(note ? { note } : {}) };
          } else delete sort.choices[id];
          save(); return json({ ok: true });
        }
        return send(404, 'text/plain', '');
      }
      if (url.pathname === '/') return send(200, 'text/html; charset=utf-8', readFileSync(here('./page.html')));
      if (url.pathname === '/grid.js' || url.pathname === '/reasons.js') return send(200, 'text/javascript; charset=utf-8', stripTypeScriptTypes(readFileSync(here(`.${url.pathname.replace('.js', '.ts')}`), 'utf8')));
      if (url.pathname === '/state') return json(state());
      if (url.pathname === '/inbox') {
        const item = listInbox(root).find((one) => one.path === url.searchParams.get('path'));
        const video = item && VIDEO_TYPES[extname(item.path).toLowerCase()];
        if (item && video) {
          // 브라우저가 영상의 원하는 때로 건너뛰려면 조각으로 받을 수 있어야 한다.
          const path = join(root, 'inbox', item.path), size = statSync(path).size, range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
          const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
          if (start > end) { response.writeHead(416, { 'content-range': `bytes */${size}` }); response.end(); return; }
          response.writeHead(range ? 206 : 200, { 'content-type': video, 'accept-ranges': 'bytes', 'content-length': end - start + 1, 'cache-control': 'no-store', ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
          createReadStream(path, { start, end }).on('error', () => response.destroy()).pipe(response);
          return;
        }
        if (item) return send(200, TYPES[extname(item.path).toLowerCase()]!, readFileSync(openable(join(root, 'inbox', item.path))));
      }
      if (url.pathname === '/photo') {
        const photo = sort.photos.find((one) => one.id === url.searchParams.get('id'));
        if (photo) return send(200, TYPES[extname(photo.file).toLowerCase()]!, readFileSync(join(photosDir, photo.file)));
      }
      return send(404, 'text/plain', '');
    } catch (error) { console.error(error); send(500, 'text/plain', ''); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), portAt = args.indexOf('--port');
  const port = portAt >= 0 ? Number(args.splice(portAt, 2)[1]) : 4180, root = args[0] ?? 'local-notes/selfie-sort';
  // 얼굴 읽기는 앱과 같은 눈(PoseReader)이라 맥북에서만 된다. 다른 컴퓨터에서는 읽지 않고 모두 보여 준다.
  const run = fileURLToPath(new URL('../extract-observations/run.sh', import.meta.url));
  const read = process.platform === 'darwin' ? (photos: string) => new Promise<void>((done, fail) => execFile('sh', [run, photos], { maxBuffer: 1 << 26 }, (error) => error ? fail(error) : done())) : null;
  createSorter(root, read).listen(port, '127.0.0.1', () => console.log(`셀카 나누기: http://127.0.0.1:${port}  (폴더 ${root})`));
}
