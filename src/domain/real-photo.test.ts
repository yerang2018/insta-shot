import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gradeSheet, parseObservation, type SheetCase } from './answer-sheet.ts';
import { createGuidanceSession } from './guidance-session.ts';
import { buildRecipe } from './recipe.ts';

/**
 * 실제 사람 사진에서 읽은 숫자로 하는 시험.
 *
 * fixtures 폴더에는 사진이 없고 숫자만 있다. 공개 사진을 정해진 만큼 다시 잘라서(멀리, 가까이, 왼쪽 등)
 * 답을 아는 상태로 만든 뒤, 대신 쓰는 눈(MediaPipe)으로 읽은 값이다. 만드는 법은 scripts/cloud-eye/README.md.
 * 아이폰의 눈(Apple Vision)으로 읽은 값이 아니므로, 여기서 통과해도 아이폰 정확도가 증명된 것은 아니다.
 */

function readFixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as T;
}

type RawShot = { file: string; observation: unknown };
type RawCase = { name: string; reference: unknown; shots: RawShot[] };
type RawFrame = { t: number; truth: { scale: number; dx: number; dy: number }; observation: unknown };
type RawSequence = { name: string; reference: unknown; frames: RawFrame[] };

const sheet: SheetCase[] = readFixture<{ cases: RawCase[] }>('real-sheet.json').cases.map((item) => ({
  name: item.name,
  reference: parseObservation(item.reference),
  shots: item.shots.flatMap((shot) => {
    const observation = parseObservation(shot.observation);
    return observation ? [{ file: shot.file, observation }] : [];
  }),
}));

function cropOf(item: SheetCase): string {
  const built = item.reference ? buildRecipe(item.reference) : null;
  return built?.ok ? built.recipe.crop : 'none';
}

test('real photos: every case has a usable reference and all 14 re-framings', () => {
  assert.equal(sheet.length, 22);
  for (const item of sheet) {
    assert.notEqual(cropOf(item), 'none', `${item.name}의 레퍼런스에서 레시피를 만들지 못함`);
    assert.equal(item.shots.length, 14, `${item.name}`);
  }
});

test('real photos: full-body references are graded without a single mistake', () => {
  const fullBody = sheet.filter((item) => cropOf(item) === 'full-body');
  assert.ok(fullBody.length >= 5, `전신 레퍼런스 ${fullBody.length}개`);
  const report = gradeSheet(fullBody);
  const wrong = report.results.filter((item) => item.verdict !== 'correct');
  assert.deepEqual(wrong.map((item) => `${item.caseName}/${item.file}: ${item.note}`), []);
});

test('real photos: overall pass or fail is right at least 98 percent of the time', () => {
  const report = gradeSheet(sheet);
  assert.equal(report.skipped, 0);
  assert.equal(report.graded, 308);
  assert.ok(report.verdictAccuracy != null && report.verdictAccuracy >= 0.98, `판정 ${report.verdictCorrect}/${report.graded}`);
});

test('real photos: the instruction is also right at least 95 percent of the time', () => {
  const report = gradeSheet(sheet);
  assert.ok(report.instructionAccuracy != null && report.instructionAccuracy >= 0.95, `안내 ${report.instructionCorrect}/${report.graded}`);
});

test('real photos: look-alike shots are almost never failed', () => {
  // "비슷" 사진에 초록불이 안 켜지는 실수는 사용자를 헛걸음시킨다. 3% 아래로 묶어 둔다.
  const report = gradeSheet(sheet);
  const passShots = report.results.filter((item) => item.file.startsWith('비슷'));
  const missed = passShots.filter((item) => item.verdict === 'wrong-verdict');
  assert.ok(missed.length / passShots.length <= 0.03, `비슷한 사진 ${passShots.length}장 중 ${missed.length}장을 탈락시킴`);
});

test('real photos: with the outline alone (no joints) the rules still mostly work', () => {
  // 뒷모습이나 긴 코트처럼 관절을 못 믿는 경우. 사람 틀만으로 구도 안내가 돌아가야 한다는 설계 원칙을 잰다.
  // 같은 사진을 다시 자른 것이라 팔 모양이 같다. 팔 모양이 다르면 너비 잣대는 이보다 덜 맞는다.
  const outlineOnly = sheet.map((item) => ({
    ...item,
    reference: item.reference && { ...item.reference, landmarks: {} },
    shots: item.shots.map((shot) => ({ ...shot, observation: { ...shot.observation, landmarks: {} } })),
  }));
  const report = gradeSheet(outlineOnly);
  assert.ok(report.verdictAccuracy != null && report.verdictAccuracy >= 0.95, `판정 ${report.verdictCorrect}/${report.graded}`);
  assert.ok(report.instructionAccuracy != null && report.instructionAccuracy >= 0.9, `안내 ${report.instructionCorrect}/${report.graded}`);
});

test('real photos: a live outline that misses the head does not change the answers', () => {
  // 실시간 눈이 머리를 놓쳐 사람 틀 위쪽이 20% 짧게 나온 경우. 관절이 있으면 틀 하나가 틀려도 다른 잣대가 잡아 준다.
  const shortOutline = sheet.map((item) => ({
    ...item,
    shots: item.shots.map((shot) => {
      const person = shot.observation.person;
      return person
        ? { ...shot, observation: { ...shot.observation, person: { ...person, y: person.y + person.height * 0.2, height: person.height * 0.8 } } }
        : shot;
    }),
  }));
  const report = gradeSheet(shortOutline);
  assert.ok(report.verdictAccuracy != null && report.verdictAccuracy >= 0.98, `판정 ${report.verdictCorrect}/${report.graded}`);
  assert.ok(report.instructionAccuracy != null && report.instructionAccuracy >= 0.95, `안내 ${report.instructionCorrect}/${report.graded}`);
});

const sequences = readFixture<{ sequences: RawSequence[] }>('real-sequences.json').sequences;

/**
 * 12초 동안 카메라를 움직인 것처럼 사진을 다시 자른 순서.
 * 0~4초 멀리 왼쪽에서 다가가며 가운데로 → 4~8초 멈춤(정답 자리) → 8~10초 옆으로 벗어남 → 10~12초 멈춤.
 * 안내가 0.6초쯤 늦게 따라오고 초록불은 0.7초 머문 뒤 켜지므로, 멈춘 구간은 5.5초부터 본다.
 */
function replay(sequence: RawSequence) {
  const reference = parseObservation(sequence.reference);
  assert.ok(reference, `${sequence.name} 레퍼런스`);
  const built = buildRecipe(reference);
  assert.ok(built.ok, `${sequence.name} 레시피`);
  const session = createGuidanceSession(built.recipe);
  let lastPhrase: string | null = null;
  let lastChangeAt = -Infinity;
  const phrases: { at: number; phrase: string }[] = [];
  let rapidChanges = 0;
  let readyFlips = 0;
  let wasReady = false;
  let holdFrames = 0;
  let holdReady = 0;
  const steadyScaleErrors: number[] = [];
  for (const frame of sequence.frames) {
    const observation = parseObservation(frame.observation);
    if (!observation) continue;
    const output = session.update(observation, frame.t);
    if (output.phrase !== lastPhrase) {
      if (lastPhrase != null && frame.t - lastChangeAt < 500) rapidChanges += 1;
      lastChangeAt = frame.t;
      lastPhrase = output.phrase;
      phrases.push({ at: frame.t, phrase: output.phrase });
    }
    if (output.ready !== wasReady) { readyFlips += 1; wasReady = output.ready; }
    if (frame.t >= 5500 && frame.t < 8000) {
      holdFrames += 1;
      if (output.ready) holdReady += 1;
      if (output.measurement.status === 'measured') steadyScaleErrors.push(Math.abs(output.measurement.scaleRatio / frame.truth.scale - 1));
    }
  }
  return { phrases, rapidChanges, readyFlips, holdFrames, holdReady, steadyScaleErrors };
}

for (const sequence of sequences) {
  test(`real camera move ${sequence.name}: sentences do not flicker`, () => {
    const run = replay(sequence);
    assert.equal(run.rapidChanges, 0, run.phrases.map((item) => `${item.at}ms ${item.phrase}`).join(' / '));
    assert.ok(run.phrases.length <= 8, `문장이 ${run.phrases.length}번 바뀜`);
  });

  test(`real camera move ${sequence.name}: green stays on while the camera holds the right spot`, () => {
    const run = replay(sequence);
    assert.ok(run.holdFrames >= 20);
    assert.equal(run.holdReady, run.holdFrames);
    // 켜짐 한 번, 꺼짐 한 번.
    assert.equal(run.readyFlips, 2);
  });

  test(`real camera move ${sequence.name}: measured size stays within 6 percent of the truth while holding`, () => {
    const run = replay(sequence);
    assert.ok(Math.max(...run.steadyScaleErrors) <= 0.06, `최대 오차 ${(Math.max(...run.steadyScaleErrors) * 100).toFixed(1)}%`);
  });

  test(`real camera move ${sequence.name}: the story goes closer, then ready, then back to the right`, () => {
    const run = replay(sequence);
    const order = run.phrases.map((item) => item.phrase);
    const closer = order.findIndex((phrase) => phrase.includes('앞으로'));
    const ready = order.findIndex((phrase) => phrase.includes('지금'));
    const right = order.findLastIndex((phrase) => phrase.includes('오른쪽'));
    assert.ok(closer >= 0 && ready > closer && right > ready, order.join(' / '));
  });
}
