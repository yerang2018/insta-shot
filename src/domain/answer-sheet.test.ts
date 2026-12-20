import assert from 'node:assert/strict';
import test from 'node:test';
import {
  expectationFromFileName,
  formatReport,
  gradeSheet,
  isReferenceFileName,
  parseObservation,
  type SheetCase,
} from './answer-sheet.ts';
import { DEFAULT_GUIDANCE_CONFIG } from './guidance.ts';
import type { NormalizedBox } from './pose-comparison.ts';
import { ARMS_UP, fakeObservation } from './test-observations.ts';

const REF_BOX: NormalizedBox = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };

function scaledBox(ratio: number): NormalizedBox {
  const width = REF_BOX.width * ratio;
  const height = REF_BOX.height * ratio;
  const noseY = REF_BOX.y + 0.08 * REF_BOX.height;
  return { x: 0.5 - width / 2, y: noseY - 0.08 * height, width, height };
}

const reference = fakeObservation({ box: REF_BOX });

test('파일 이름에서 정답을 읽는다', () => {
  assert.deepEqual(expectationFromFileName('비슷-1.jpg'), { kind: 'pass' });
  assert.deepEqual(expectationFromFileName('합격.json'), { kind: 'pass' });
  assert.deepEqual(expectationFromFileName('다름-멀다.jpg'), { kind: 'fail', reason: '멀다', accepted: ['move-closer'] });
  assert.deepEqual(expectationFromFileName('다름-왼쪽-2.json'), { kind: 'fail', reason: '왼쪽', accepted: ['pan-camera-left'] });
  assert.deepEqual(expectationFromFileName('탈락_가깝다.png'), { kind: 'fail', reason: '가깝다', accepted: ['move-back'] });
  assert.deepEqual(expectationFromFileName('다름-3.jpg'), { kind: 'fail', reason: null, accepted: null });
  assert.deepEqual(expectationFromFileName('다름.jpg'), { kind: 'fail', reason: null, accepted: null });
  assert.deepEqual(expectationFromFileName('다름-어색함.jpg'), { kind: 'fail', reason: '어색함', accepted: null });
  assert.equal(expectationFromFileName('IMG_1234.jpg'), null);
  assert.equal(expectationFromFileName('레퍼런스.jpg'), null);
});

test('맥에서 자모로 풀려 저장된 한글 파일 이름도 읽는다', () => {
  const decomposed = '다름-멀다.jpg'.normalize('NFD');
  assert.notEqual(decomposed, '다름-멀다.jpg');
  assert.deepEqual(expectationFromFileName(decomposed), { kind: 'fail', reason: '멀다', accepted: ['move-closer'] });
  assert.equal(isReferenceFileName('레퍼런스.json'.normalize('NFD')), true);
  assert.equal(isReferenceFileName('Reference.JSON'), true);
  assert.equal(isReferenceFileName('비슷-1.json'), false);
});

test('글자로 저장된 관측값을 읽고, 형식이 틀리면 거른다', () => {
  assert.deepEqual(parseObservation(JSON.parse(JSON.stringify(reference))), reference);
  assert.deepEqual(
    parseObservation({ frameAspect: 0.75, person: null, landmarks: { nose: { x: 0.5, y: 0.2 } }, rollDegrees: 2 }),
    { frameAspect: 0.75, person: null, landmarks: {}, rollDegrees: 2 },
  );
  assert.equal(parseObservation(null), null);
  assert.equal(parseObservation({ person: null }), null);
  assert.equal(parseObservation({ frameAspect: 0.8, person: { x: 0.1, y: 0.1, width: 'wide', height: 0.5 } }), null);
});

test('앱 판정이 예랑님 정답과 같으면 전부 정답이다', () => {
  const cases: SheetCase[] = [{
    name: '01-돌담길',
    reference,
    shots: [
      { file: '비슷-1.json', observation: fakeObservation({ box: scaledBox(0.97) }) },
      { file: '비슷-2.json', observation: fakeObservation({ box: { ...REF_BOX, x: 0.32 } }) },
      { file: '다름-멀다.json', observation: fakeObservation({ box: scaledBox(0.7) }) },
      { file: '다름-가깝다.json', observation: fakeObservation({ box: scaledBox(1.2) }) },
      { file: '다름-왼쪽.json', observation: fakeObservation({ box: { ...REF_BOX, x: 0.15 } }) },
      { file: '다름-오른쪽.json', observation: fakeObservation({ box: { ...REF_BOX, x: 0.45 } }) },
      { file: '다름-포즈.json', observation: fakeObservation({ box: REF_BOX, pose: ARMS_UP }) },
      { file: '다름.json', observation: fakeObservation({ box: scaledBox(0.6) }) },
    ],
  }];
  const report = gradeSheet(cases);
  assert.equal(report.graded, 8);
  assert.equal(report.skipped, 0);
  assert.equal(report.verdictCorrect, 8);
  assert.equal(report.instructionCorrect, 8);
  assert.equal(report.verdictAccuracy, 1);
});

test('합격선이 너무 넉넉하면 탈락 사진에 초록불이 켜지고, 채점에서 잡힌다', () => {
  const cases: SheetCase[] = [{
    name: '02-카페',
    reference,
    shots: [
      { file: '비슷-1.json', observation: fakeObservation({ box: REF_BOX }) },
      // 예랑님 눈에는 멀어서 탈락인데, 크기 차이가 8%라 지금 합격선(10%)으로는 통과한다.
      { file: '다름-멀다.json', observation: fakeObservation({ box: scaledBox(0.92) }) },
    ],
  }];

  const loose = gradeSheet(cases);
  assert.equal(loose.verdictCorrect, 1);
  assert.equal(loose.verdictAccuracy, 0.5);
  const wrong = loose.results.find((item) => item.verdict === 'wrong-verdict')!;
  assert.equal(wrong.file, '다름-멀다.json');
  assert.match(wrong.note, /탈락이어야 하는데 앱이 초록불을 켬/);
  assert.match(wrong.note, /사람 크기 -8% \(합격선 10%/);

  // 합격선을 6%로 줄이면 맞힌다.
  const strict = gradeSheet(cases, { ...DEFAULT_GUIDANCE_CONFIG, scaleTolerance: 0.06 });
  assert.equal(strict.verdictAccuracy, 1);
});

test('합격 사진을 탈락시키는 경우와 안내만 다른 경우를 구분한다', () => {
  const cases: SheetCase[] = [{
    name: '03-전시',
    reference,
    shots: [
      { file: '비슷-1.json', observation: fakeObservation({ box: scaledBox(0.85) }) },
      // 왼쪽으로 치우친 게 문제라고 적었지만, 사람도 작아서 앱은 거리부터 말한다.
      { file: '다름-왼쪽.json', observation: fakeObservation({ box: { ...scaledBox(0.8), x: 0.1 } }) },
    ],
  }];
  const report = gradeSheet(cases);
  assert.equal(report.verdictCorrect, 1);
  assert.equal(report.instructionCorrect, 0);

  const [passShot, failShot] = report.results;
  assert.equal(passShot.verdict, 'wrong-verdict');
  assert.match(passShot.note, /합격이어야 하는데 앱이 "한 걸음 앞으로"라고 함/);
  assert.equal(failShot.verdict, 'wrong-instruction');
  assert.match(failShot.note, /기대 "카메라를 왼쪽으로 살짝", 실제 "한 걸음 앞으로"/);
});

test('채점할 수 없는 사진은 이유와 함께 건너뛴다', () => {
  const cases: SheetCase[] = [
    {
      name: '04-기울기',
      reference,
      shots: [
        { file: '다름-기울어짐.json', observation: fakeObservation({ box: REF_BOX }) },
        { file: '다름-기울어짐-2.json', observation: fakeObservation({ box: REF_BOX, rollDegrees: 8 }) },
        { file: 'IMG_0001.json', observation: fakeObservation({ box: REF_BOX }) },
      ],
    },
    { name: '05-레퍼런스없음', reference: null, shots: [{ file: '비슷-1.json', observation: reference }] },
    {
      name: '06-사람없는레퍼런스',
      reference: { frameAspect: 0.8, person: null, landmarks: {} },
      shots: [{ file: '비슷-1.json', observation: reference }],
    },
  ];
  const report = gradeSheet(cases);
  assert.equal(report.graded, 1);
  assert.equal(report.skipped, 4);
  assert.equal(report.instructionCorrect, 1);
  assert.deepEqual(report.results.map((item) => item.verdict), ['skipped', 'correct', 'skipped', 'skipped', 'skipped']);
  assert.match(report.results[0].note, /기울기는 사진만으로 알 수 없어서/);
});

test('사람을 못 찾은 합격 사진은 판정 오류로 잡힌다 (눈이 틀린 경우)', () => {
  const report = gradeSheet([{
    name: '07-뒷모습',
    reference,
    shots: [{ file: '비슷-1.json', observation: { frameAspect: 0.8, person: null, landmarks: {} } }],
  }]);
  assert.equal(report.results[0].verdict, 'wrong-verdict');
  assert.match(report.results[0].note, /사람이 화면에 안 보여요/);
  assert.match(report.results[0].note, /사람을 찾지 못함/);
});

test('성적표를 글로 만든다', () => {
  const report = gradeSheet([{
    name: '02-카페',
    reference,
    shots: [
      { file: '비슷-1.json', observation: fakeObservation({ box: REF_BOX }) },
      { file: '다름-멀다.json', observation: fakeObservation({ box: scaledBox(0.92) }) },
      { file: '메모.json', observation: reference },
    ],
  }]);
  const text = formatReport(report);
  assert.match(text, /채점한 사진 2장 \(건너뜀 1장\)/);
  assert.match(text, /합격과 탈락 판정: 1장 정답 \(50%\)/);
  assert.match(text, /판정이 틀린 사진/);
  assert.match(text, /- 02-카페\/다름-멀다\.json: 탈락이어야 하는데 앱이 초록불을 켬/);
  assert.match(text, /건너뛴 사진/);

  assert.match(formatReport(gradeSheet([])), /채점할 사진이 없어요/);
});
