/**
 * 셀카 표가 기준 셀카를 제대로 배웠는지 본다: 기준 셀카 한 장을 빼고 표를 다시 만든 뒤, 뺀 그 사진이 "지금 화면"이라면 몇 점을 받는지 잰다.
 * 기준 셀카는 예랑님이 가장 잘 나왔다고 고른 사진이므로, 거의 다 OK 선(SCORE_OK)을 넘어야 한다. 못 넘는 사진이 많으면 범위가 좁거나 묶음이 틀린 것이다.
 * 사진에는 폰 높이가 없어서 폰 높이는 점수에서 뺀다. 나머지(크기, 자리, 세로 인상, 위아래 각도, 기울기, 돌림, 밝기)는 앱과 같은 식으로 잰다.
 * 쓰는 법: node --experimental-strip-types scripts/check-selfies.ts local-notes/selfie-readings.json [--all]
 *   --all은 기준 셀카가 아닌 사진의 점수도 보여 준다. 읽은 값 파일은 커밋하지 않는다. 출력에는 파일 이름과 숫자만 나온다.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DEFAULT_SELFIE_CONFIG, flipSpot, rankSpots, SCORE_OK, selfieScore, selfieScoreParts, type SelfieConfig, type SelfieReading, type SelfieScoreParts, type SelfieTable } from '../src/domain/selfie.ts';
import { lookIndex, usablePitch } from '../src/domain/selfie-look.ts';
import { learnSelfies, measureSelfie, type SelfiePhoto } from './learn-selfies.ts';

export type SelfieCheck = {
  id: string; kind: string; standard: boolean;
  /** 고른 자리와 그 자리에서 받은 점수. 표에 맞는 자리가 없으면 null. */
  spot: string | null; score: number | null; parts: SelfieScoreParts | null;
};

/** 사진 한 장을 "지금 화면"으로 읽는다. 얼굴 크기와 자리를 못 믿는 사진, 뺀 사진은 null. */
export function photoReading(photo: SelfiePhoto, table: SelfieTable): SelfieReading | null {
  const measured = measureSelfie(photo);
  if (!measured || !measured.place) return null;
  return {
    faceHeight: measured.faceHeight, faceWidth: photo.face[2], faceX: measured.faceX, faceY: measured.faceY, roll: measured.roll, yaw: measured.yaw, scale: 1,
    light: measured.light, lower: measured.lower, look: table.look ? lookIndex(measured.shape, table.look) : null, pitch: usablePitch(measured.pitch) ? measured.pitch : null, lift: null, phoneRoll: null,
  };
}

/** 사진마다 그 사진을 뺀 표로 점수를 잰다. leaveOut이 false면 표에서 빼지 않는다. */
export function checkSelfies(photos: Record<string, SelfiePhoto>, config: SelfieConfig = DEFAULT_SELFIE_CONFIG, leaveOut = true, sameKind = true): SelfieCheck[] {
  const ids = Object.keys(photos), whole = learnSelfies(Object.values(photos));
  return ids.flatMap((id): SelfieCheck[] => {
    const photo = photos[id]!;
    const table = leaveOut ? learnSelfies(ids.filter((other) => other !== id).map((other) => photos[other]!)) : whole;
    const now = photoReading(photo, table);
    if (!now) return [];
    // 사진에는 폰 높이가 없다. 폰 높이가 있었다면 그 종류의 자리로 갔을 것이므로, 적어 둔 종류의 자리 가운데서 고른다(sameKind가 false면 모든 자리에서).
    const ranked = rankSpots(now, table);
    const best = (sameKind ? ranked.find((choice) => choice.spot.kind === photo.kind) : null) ?? ranked[0];
    const row = { id, kind: photo.kind, standard: photo.standard === true };
    if (!best) return [{ ...row, spot: null, score: null, parts: null }];
    const spot = best.flipped ? flipSpot(best.spot) : best.spot;
    return [{ ...row, spot: spot.id, score: selfieScore(now, spot, config, true, table.faceLight, null, true), parts: selfieScoreParts(now, spot, config, true, table.faceLight, null, true) }];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) { console.error('읽은 값 파일을 적어 주세요.'); process.exit(1); }
  const photos = JSON.parse(readFileSync(file, 'utf8')) as Record<string, SelfiePhoto>;
  const rows = checkSelfies(photos);
  const show = (list: SelfieCheck[], title: string) => {
    const scored = list.filter((row) => row.score != null), ok = scored.filter((row) => row.score! >= SCORE_OK);
    const sorted = scored.map((row) => row.score!).sort((a, b) => a - b);
    console.log(`${title}: ${scored.length}장 가운데 OK(${SCORE_OK} 이상) ${ok.length}장, 가운데 점수 ${sorted[Math.floor(sorted.length / 2)] ?? '-'}, 가장 낮은 점수 ${sorted[0] ?? '-'}`);
    for (const row of scored.filter((item) => item.score! < SCORE_OK).sort((a, b) => a.score! - b.score!)) {
      const worst = Object.entries(row.parts!).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]).map(([key, value]) => `${key} ${value.toFixed(2)}`).join(', ');
      console.log(`  ${row.id} (${row.kind}) → ${row.spot} ${row.score}점: ${worst}`);
    }
  };
  show(rows.filter((row) => row.standard), '기준 셀카');
  if (process.argv.includes('--all')) show(rows.filter((row) => !row.standard), '그 밖의 셀카');
  // 폰 높이를 모른 채 자세만 보고 자리를 고르면, 적어 둔 종류와 같은 종류를 고르는지.
  const free = checkSelfies(photos, DEFAULT_SELFIE_CONFIG, true, false).filter((row) => row.standard && row.spot);
  console.log(`폰 높이 없이 자세만으로 고른 자리가 적어 둔 종류와 같은 기준 셀카: ${free.filter((row) => row.spot!.startsWith(`${row.kind}-`)).length}/${free.length}`);
  if (process.argv.includes('--all')) for (const row of free.filter((item) => !item.spot!.startsWith(`${item.kind}-`))) console.log(`  ${row.id} (${row.kind}) → ${row.spot}`);
}
