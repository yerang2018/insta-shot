// 화면 녹화를 앱의 판단 그대로 다시 돌려 본다(맥북 전용 시험 도구).
// 1) ffmpeg로 녹화에서 카메라 화면 부분만 초당 N장 잘라 내고  2) npm run read-photos -- <폴더> 로 읽은 뒤
// 3) node --experimental-strip-types scripts/replay-frames.ts <레퍼런스.json> <폴더> [초당 장수=5]
// 문장이 바뀐 순간, 초록불이 켜진 비율, 문장이 몇 번 바뀌었는지를 찍는다. 사진과 녹화는 저장소에 올리지 않는다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseObservation } from '../src/domain/answer-sheet.ts';
import { DEFAULT_GUIDANCE_CONFIG } from '../src/domain/guidance.ts';
import { createGuidanceSession } from '../src/domain/guidance-session.ts';
import { buildRecipe } from '../src/domain/recipe.ts';

export type ReplayLine = { atMs: number; phrase: string; ready: boolean };
export type ReplaySummary = { lines: ReplayLine[]; frames: number; readyShare: number; changes: number; firstReadyMs: number | null };

function load(path: string) {
  const observation = parseObservation(JSON.parse(readFileSync(path, 'utf8')));
  if (!observation) throw new Error(`읽을 수 없는 파일: ${path}`);
  delete observation.content;
  return observation;
}

export function replay(referencePath: string, folder: string, fps = 5, checkPose = true): ReplaySummary {
  const built = buildRecipe(load(referencePath));
  if (!built.ok) throw new Error(`레퍼런스로 쓸 수 없음: ${built.reason}`);
  const session = createGuidanceSession(built.recipe, { ...DEFAULT_GUIDANCE_CONFIG, checkPose });
  const files = readdirSync(folder).filter((name) => name.endsWith('.json')).sort();
  const lines: ReplayLine[] = [];
  let ready = 0, firstReadyMs: number | null = null;
  files.forEach((name, index) => {
    const atMs = Math.round((index * 1000) / fps);
    const output = session.update(load(join(folder, name)), atMs);
    if (output.ready) { ready += 1; firstReadyMs ??= atMs; }
    const last = lines.at(-1);
    if (!last || last.phrase !== output.phrase || last.ready !== output.ready) lines.push({ atMs, phrase: output.phrase, ready: output.ready });
  });
  return { lines, frames: files.length, readyShare: files.length ? ready / files.length : 0, changes: Math.max(0, lines.length - 1), firstReadyMs };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [referencePath, folder, fps] = process.argv.slice(2);
  if (!referencePath || !folder) { console.error('사용법: replay-frames.ts <레퍼런스.json> <장면 폴더> [초당 장수]'); process.exit(1); }
  const summary = replay(referencePath, folder, fps ? Number(fps) : 5);
  for (const line of summary.lines) console.log(`${(line.atMs / 1000).toFixed(1).padStart(6)}s ${line.ready ? '●' : '○'} ${line.phrase}`);
  console.log(`장면 ${summary.frames}개, 문장 바뀜 ${summary.changes}번, 초록불 ${(summary.readyShare * 100).toFixed(0)}%, 처음 초록불 ${summary.firstReadyMs == null ? '없음' : `${(summary.firstReadyMs / 1000).toFixed(1)}s`}`);
}
