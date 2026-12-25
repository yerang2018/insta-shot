/**
 * 예랑님이 맥북으로 보낸 "기준이 될 셀카" 폴더를 한 번에 잰다.
 * 1) 폴더의 사진을 앱과 같은 눈(read-photos)으로 읽는다. 인스타그램 화면 캡처도 사진 부분만 알아서 잘라 잰다.
 * 2) 쓸 수 없는 사진을 걸러 내고, 쓸 사진은 셀카 표 재료(scripts/learn-selfies.ts의 SelfiePhoto)와 같은 모양의 줄로 적는다.
 * 쓰는 법: node --experimental-strip-types scripts/intake-selfies/intake.ts 폴더 [--no-read]
 *   폴더 안에 intake.jsonl(한 줄에 한 장)을 쓰고, 몇 장을 쓰고 몇 장을 왜 뺐는지 출력한다. --no-read는 이미 읽은 .json을 그대로 쓴다.
 * 사진과 이 파일은 커밋하지 않는다(local-notes 아래에 둔다). 줄에는 숫자와 파일 이름만 들어간다.
 * kind(폰을 어디에 들고 찍었는지)는 원래 사람이 정한다. 여기서는 pitch·roll·yaw로 어림한 값을 넣고 kindGuessed: true를 붙인다.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** read-photos가 쓰는 .json 가운데 여기서 쓰는 부분. */
export type PhotoReading = {
  frameAspect: number;
  face?: {
    box: { x: number; y: number; width: number; height: number };
    roll: number; yaw: number; pitch: number; quality?: number;
    light?: { face: number; frame: number };
    shape?: { lower: number; side: number; wide: number; jaw?: number; noseL?: number; eyeMouth?: number };
  };
};

export type IntakeLine = {
  id: string; kind: 'eye' | 'high' | 'low' | 'tilted' | 'turn'; kindGuessed: true; standard: true;
  a: number; face: [number, number, number, number]; roll: number; yaw: number; pitch: number; quality: number | null;
  light: [number, number] | null; lower: number | null; wide: number | null; jaw: number | null; noseL: number | null; eyeMouth: number | null;
  note?: string;
};

export type IntakeResult = { line: IntakeLine } | { skip: string };

/** 얼굴 틀 높이가 사진 높이의 이 비율보다 작으면 비율을 믿을 수 없어 뺀다. */
export const MIN_FACE_HEIGHT = 0.1;
/** 얼굴 틀이 사진 밖으로 이만큼 넘으면 얼굴이 잘린 것으로 본다(값은 쓰되 메모를 단다). */
const CUT_MARGIN = 0.01;

const r4 = (value: number) => Math.round(value * 10000) / 10000;
const r1 = (value: number) => Math.round(value * 10) / 10;

/**
 * 폰을 어디에 들고 찍었는지 어림한다. 크게 기울였으면 tilted, 크게 돌렸으면 turn, 카메라가 위면 high, 아래면 low, 아니면 eye.
 * pitch는 +가 카메라가 얼굴보다 위다(PoseReader). 경계는 셀카 표에 사람이 붙인 이름과 견줘 정한 어림값이다.
 */
export function guessKind(roll: number, yaw: number, pitch: number): IntakeLine['kind'] {
  if (Math.abs(roll) >= 25) return 'tilted';
  if (Math.abs(yaw) >= 35) return 'turn';
  if (pitch >= 10) return 'high';
  if (pitch <= -8) return 'low';
  return 'eye';
}

/** 한 장의 읽은 값을 줄로 바꾸거나, 뺄 이유를 돌려준다. */
export function intakeReading(id: string, reading: PhotoReading): IntakeResult {
  if (!(reading.frameAspect > 0)) return { skip: '사진 비율을 읽지 못함' };
  if (reading.frameAspect >= 1) return { skip: '가로 사진' };
  const face = reading.face;
  if (!face) return { skip: '얼굴 없음' };
  const { x, y, width, height } = face.box;
  if (height < MIN_FACE_HEIGHT) return { skip: '얼굴이 너무 작음' };
  const shape = face.shape;
  const look = shape?.jaw != null && shape.noseL != null && shape.eyeMouth != null;
  if (!look) return { skip: Math.abs(face.yaw) >= 45 ? '옆얼굴(고개 많이 돌림)' : Math.abs(face.roll) >= 45 ? '얼굴이 많이 기울어짐' : '얼굴 점을 믿기 어려움' };
  const notes: string[] = [];
  if (x < -CUT_MARGIN || y < -CUT_MARGIN || x + width > 1 + CUT_MARGIN || y + height > 1 + CUT_MARGIN) notes.push('얼굴이 사진 가장자리에서 잘림(크기·자리 값은 믿기 어려움)');
  const line: IntakeLine = {
    id, kind: guessKind(face.roll, face.yaw, face.pitch), kindGuessed: true, standard: true,
    a: r4(reading.frameAspect), face: [r4(x), r4(y), r4(width), r4(height)],
    roll: r1(face.roll), yaw: r1(face.yaw), pitch: r1(face.pitch), quality: face.quality != null ? r4(face.quality) : null,
    light: face.light ? [r4(face.light.face), r4(face.light.frame)] : null,
    lower: shape ? r4(shape.lower) : null, wide: shape ? r4(shape.wide) : null,
    jaw: r4(shape!.jaw!), noseL: r4(shape!.noseL!), eyeMouth: r4(shape!.eyeMouth!),
  };
  if (notes.length) line.note = notes.join('; ');
  return { line };
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.heic', '.webp']);

function main(args: string[]): void {
  const folder = args.find((arg) => !arg.startsWith('--'));
  if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) {
    console.log('쓰는 법: node --experimental-strip-types scripts/intake-selfies/intake.ts 폴더 [--no-read]');
    process.exit(1);
  }
  if (!args.includes('--no-read')) {
    const run = new URL('../extract-observations/run.sh', import.meta.url).pathname;
    execFileSync('sh', [run, folder], { stdio: 'ignore' });
  }
  const images = readdirSync(folder).filter((name) => IMAGE_EXTENSIONS.has(extname(name).toLowerCase())).sort();
  const seen = new Map<string, string>();
  const lines: IntakeLine[] = [];
  const skipped: [string, string][] = [];
  for (const name of images) {
    const id = basename(name, extname(name));
    const hash = createHash('sha1').update(readFileSync(join(folder, name))).digest('hex');
    const twin = seen.get(hash);
    if (twin) { skipped.push([id, `${twin}와 같은 파일`]); continue; }
    seen.set(hash, id);
    const jsonPath = join(folder, `${id}.json`);
    if (!existsSync(jsonPath)) { skipped.push([id, '읽은 값이 없음']); continue; }
    const result = intakeReading(id, JSON.parse(readFileSync(jsonPath, 'utf8')) as PhotoReading);
    if ('skip' in result) skipped.push([id, result.skip]); else lines.push(result.line);
  }
  writeFileSync(join(folder, 'intake.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n') + (lines.length ? '\n' : ''));
  console.log(`사진 ${images.length}장: 씀 ${lines.length}, 뺌 ${skipped.length}`);
  for (const [id, why] of skipped) console.log(`  뺌  ${id}  ${why}`);
  for (const line of lines.filter((item) => item.note)) console.log(`  메모 ${line.id}  ${line.note}`);
  console.log(`줄 파일: ${join(folder, 'intake.jsonl')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
