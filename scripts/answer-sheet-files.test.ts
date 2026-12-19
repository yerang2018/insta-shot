import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { formatReport, gradeSheet } from '../src/domain/answer-sheet.ts';
import { fakeObservation } from '../src/domain/test-observations.ts';
import { loadSheet, sheetExists } from './answer-sheet-files.ts';

const BOX = { x: 0.3, y: 0.1, width: 0.4, height: 0.8 };

test('시험지 폴더를 읽어서 채점까지 한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'answer-sheet-'));
  try {
    // 맥은 한글 폴더와 파일 이름을 자모로 풀어서 저장한다. 그 상황을 흉내 낸다.
    const folder = join(root, '01-돌담길'.normalize('NFD'));
    mkdirSync(folder);
    const write = (name: string, value: unknown) => writeFileSync(join(folder, name.normalize('NFD')), JSON.stringify(value));

    write('레퍼런스.json', fakeObservation({ box: BOX }));
    write('비슷-1.json', fakeObservation({ box: { ...BOX, x: 0.31 } }));
    write('다름-멀다.json', fakeObservation({ box: { x: 0.36, y: 0.12, width: 0.28, height: 0.56 } }));
    write('깨진파일.json', { hello: 'world' });
    writeFileSync(join(folder, '레퍼런스.jpg'), '');
    writeFileSync(join(folder, '비슷-1.jpg'), '');
    writeFileSync(join(folder, '다름-멀다.jpg'), '');
    writeFileSync(join(folder, '다름-오른쪽.jpg'.normalize('NFD')), '');
    writeFileSync(join(folder, '.DS_Store'), '');
    mkdirSync(join(root, '02-빈폴더'));
    writeFileSync(join(root, '메모.txt'), '');

    assert.equal(sheetExists(root), true);
    assert.equal(sheetExists(join(root, '없는폴더')), false);

    const sheet = loadSheet(root);
    assert.equal(sheet.cases.length, 1);
    assert.equal(sheet.cases[0].name, '01-돌담길');
    assert.ok(sheet.cases[0].reference);
    assert.deepEqual(sheet.cases[0].shots.map((shot) => shot.file).sort(), ['다름-멀다.json', '비슷-1.json']);
    assert.deepEqual(sheet.pendingImages, ['01-돌담길/다름-오른쪽.jpg']);
    assert.deepEqual(sheet.unreadable, ['01-돌담길/깨진파일.json']);

    const report = gradeSheet(sheet.cases);
    assert.equal(report.graded, 2);
    assert.equal(report.instructionCorrect, 2);
    assert.match(formatReport(report), /합격과 탈락 판정: 2장 정답 \(100%\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
