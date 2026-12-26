/**
 * 예랑님이 나눠 준 셀카에서, 괜찮은 쪽과 안 괜찮은 쪽의 숫자가 실제로 다른지 잰다(DESIGN.md 12-3의 11번).
 * 쓰는 법: npm run compare-selfies            (기본 폴더 local-notes/selfie-sort)
 * 사진을 보여 주지 않고 숫자만 출력한다. 표를 바꾸지는 않는다. 결과를 보고 사람이 기준을 정한다.
 *
 * 읽는 법
 *   가름: 괜찮은 사진 한 장과 안 괜찮은 사진 한 장을 뽑았을 때 이 숫자가 둘을 가르는 비율. 50%면 상관없는 숫자, 100%면 늘 가른다.
 *   같은 사람끼리만 짝을 지은 값도 따로 잰다. 생김새가 아니라 찍은 방법의 차이는 이쪽에 나타난다.
 *   우연: 이유 없이 섞어도 이만큼 갈릴 확률. 숫자를 여러 개 보므로 1%보다 작을 때만 믿는다.
 */
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PhotoReading } from '../intake-selfies/intake.ts';
import { measureSelfie } from '../learn-selfies.ts';
import { BAD_REASONS, UNMEASURED } from './reasons.ts';
import { notSelfie, type SortFile } from './server.ts';

export const MEASURES: Record<string, string> = {
  pitch: '위아래 각도(+가 위에서)', turn: '고개 돌림', tilt: '고개 기울기', size: '얼굴 크기', height: '얼굴 세로 자리', side: '가운데에서 벗어남',
  light: '얼굴 밝기', contrast: '얼굴이 배경보다 밝은 정도', wide: '얼굴 폭 비율', lower: '턱 쪽 길이', jaw: '턱선 폭', noseL: '코 길이', eyeMouth: '눈~입 길이',
};
export type Sample = { group: string; good: boolean; reasons: string[]; values: Partial<Record<string, number>> };
export type Finding = {
  measure: string; good: number; bad: number; goodCount: number; badCount: number;
  /** 가르는 비율(0.5~1)과 안 괜찮은 쪽이 큰지. withinPairs는 같은 사람끼리 지은 짝의 수이고, 짝이 없으면 within은 null. */
  split: number; badHigher: boolean; within: number | null; withinPairs: number; chance: number;
};

/** 이보다 적으면 견주지 않는다. */
export const MIN_EACH = 8;
const SHUFFLES = 2000;

/** 사진 한 장에서 견줄 숫자. 자리와 크기는 표를 만들 때와 같은 식(3:4 화면)으로 옮긴다. */
export function valuesOf(reading: PhotoReading): Sample['values'] {
  const { box, roll, yaw, pitch, quality, light, shape } = reading.face!, landscape = reading.frameAspect >= 1;
  const measured = measureSelfie({ kind: 'eye', a: reading.frameAspect, face: [box.x, box.y, box.width, box.height], roll, yaw, pitch, quality, light: light ? [light.face, light.frame] : null,
    lower: shape?.lower, jaw: shape?.jaw, noseL: shape?.noseL, eyeMouth: shape?.eyeMouth, ...(landscape ? { noPlace: '가로 사진' } : {}) });
  if (!measured) return {};
  const values: Record<string, number | null | undefined> = {
    pitch: measured.pitch, turn: Math.abs(yaw), tilt: Math.abs(roll), 
    // 가로 사진은 세로 화면으로 옮길 수 없어 크기와 자리는 견주지 않는다.
    size: landscape ? null : measured.faceHeight, height: landscape ? null : measured.faceY, side: landscape ? null : Math.abs(measured.faceX - 0.5),
    light: measured.light, contrast: light ? light.face - light.frame : null, wide: measured.shape ? shape?.wide : null, lower: measured.shape?.lower, jaw: measured.shape?.jaw, noseL: measured.shape?.noseL, eyeMouth: measured.shape?.eyeMouth,
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])));
}

const middle = (list: number[]) => { const sorted = [...list].sort((a, b) => a - b), half = sorted.length >> 1; return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2; };

/** 안 괜찮은 쪽이 더 큰 짝의 비율. 같은 값은 절반으로 센다. */
function badWins(good: readonly number[], bad: readonly number[]): number {
  let wins = 0;
  for (const g of good) for (const b of bad) wins += b > g ? 1 : b === g ? 0.5 : 0;
  return wins;
}

/** 늘 같은 결과가 나오게 하는 작은 난수. */
function dice(seed: number): () => number {
  let state = seed;
  return () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 숫자 하나로 두 쪽을 견준다. 어느 한쪽이 MIN_EACH장보다 적으면 null. */
export function compareOne(samples: readonly Sample[], measure: string): Finding | null {
  const rows = samples.filter((sample) => sample.values[measure] != null).map((sample) => ({ group: sample.group, good: sample.good, value: sample.values[measure]! }));
  const good = rows.filter((row) => row.good).map((row) => row.value), bad = rows.filter((row) => !row.good).map((row) => row.value);
  if (good.length < MIN_EACH || bad.length < MIN_EACH) return null;
  const share = badWins(good, bad) / (good.length * bad.length);
  let wins = 0, pairs = 0;
  for (const group of new Set(rows.map((row) => row.group))) {
    const mine = rows.filter((row) => row.group === group), g = mine.filter((row) => row.good).map((row) => row.value), b = mine.filter((row) => !row.good).map((row) => row.value);
    wins += badWins(g, b); pairs += g.length * b.length;
  }
  const badHigher = share >= 0.5, random = dice(7), all = rows.map((row) => row.value);
  let asFar = 0;
  for (let turn = 0; turn < SHUFFLES; turn++) {
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j]!, all[i]!]; }
    if (Math.abs(badWins(all.slice(0, good.length), all.slice(good.length)) / (good.length * bad.length) - 0.5) >= Math.abs(share - 0.5) - 1e-9) asFar++;
  }
  return { measure, good: middle(good), bad: middle(bad), goodCount: good.length, badCount: bad.length, split: badHigher ? share : 1 - share, badHigher,
    within: pairs ? (badHigher ? wins / pairs : 1 - wins / pairs) : null, withinPairs: pairs, chance: (asFar + 1) / (SHUFFLES + 1) };
}

export function compareSamples(samples: readonly Sample[], measures: readonly string[] = Object.keys(MEASURES)): Finding[] {
  return measures.flatMap((measure) => compareOne(samples, measure) ?? []).sort((a, b) => b.split - a.split);
}

/** 표정처럼 앱이 재지 못하는 이유로만 떨어진 사진. 각도의 나쁜 예가 아니다. */
export const onlyUnmeasured = (sample: Sample) => !sample.good && sample.reasons.length > 0 && sample.reasons.every((id) => UNMEASURED.has(id));

export function loadSamples(root: string): Sample[] {
  const sort = JSON.parse(readFileSync(join(root, 'sort.json'), 'utf8')) as SortFile;
  return sort.photos.flatMap((photo): Sample[] => {
    const choice = sort.choices[photo.id], path = join(root, 'photos', `${photo.file.slice(0, -extname(photo.file).length)}.json`);
    if (!choice || choice.is === 'skip' || !existsSync(path)) return [];
    const reading = JSON.parse(readFileSync(path, 'utf8')) as PhotoReading;
    return notSelfie(reading) ? [] : [{ group: photo.group, good: choice.is === 'good', reasons: choice.reasons ?? [], values: valuesOf(reading) }];
  });
}

const line = (one: Finding) => `  ${one.chance < 0.01 ? '●' : ' '} ${MEASURES[one.measure]}: 괜찮음 ${one.good.toFixed(2)} (${one.goodCount}장), 안 괜찮음 ${one.bad.toFixed(2)} (${one.badCount}장) · 가름 ${Math.round(one.split * 100)}%`
  + ` · 같은 사람끼리 ${one.within == null ? '짝 없음' : `${Math.round(one.within * 100)}% (짝 ${one.withinPairs})`} · 우연 ${(one.chance * 100).toFixed(1)}%`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const samples = loadSamples(process.argv[2] ?? 'local-notes/selfie-sort'), used = samples.filter((sample) => !onlyUnmeasured(sample)), good = used.filter((sample) => sample.good);
  console.log(`괜찮음 ${good.length}장, 안 괜찮음 ${used.length - good.length}장 (표정이나 기타로만 떨어진 ${samples.length - used.length}장은 뺌). ●는 우연일 확률이 1%보다 작은 것.`);
  console.log('\n전체'); for (const one of compareSamples(used)) console.log(line(one));
  for (const reason of BAD_REASONS) {
    const bad = samples.filter((sample) => sample.reasons.includes(reason.id));
    if (!bad.length || !reason.measures.length) { if (bad.length) console.log(`\n${reason.label}: ${bad.length}장 (앱이 아직 재지 못함)`); continue; }
    console.log(`\n${reason.label}: ${bad.length}장${bad.length < MIN_EACH ? ` (${MIN_EACH}장보다 적어 견주지 않음)` : ''}`);
    for (const one of compareSamples([...good, ...bad], reason.measures)) console.log(line(one));
  }
}
