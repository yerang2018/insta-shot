import { formatReport, gradeSheet } from '../src/domain/answer-sheet.ts';
import { loadSheet, sheetExists } from './answer-sheet-files.ts';

/**
 * 정답 시험지 채점기.
 * 실행: npm run grade            (기본 폴더 "시험지")
 *       npm run grade -- 폴더경로
 * 시험지 폴더에는 사람 얼굴이 나온 사진이 들어 있으니 GitHub에 올리지 않는다(.gitignore에 들어 있음).
 */

const root = process.argv[2] ?? '시험지';

if (!sheetExists(root)) {
  console.log(`"${root}" 폴더가 없어요.`);
  console.log('시험지 폴더를 만들고, 그 안에 레퍼런스마다 폴더를 하나씩 만들어 주세요.');
  console.log('예: 시험지/01-돌담길/레퍼런스.jpg, 비슷-1.jpg, 다름-멀다.jpg');
  process.exit(1);
}

const sheet = loadSheet(root);
console.log(formatReport(gradeSheet(sheet.cases)));

if (sheet.pendingImages.length > 0) {
  console.log('');
  console.log(`아직 숫자로 바꾸지 않은 사진 ${sheet.pendingImages.length}장 (채점하려면 먼저 맥북에서 사진 읽기를 돌려야 해요)`);
  for (const image of sheet.pendingImages) console.log(`- ${image}`);
}
if (sheet.unreadable.length > 0) {
  console.log('');
  console.log('읽지 못한 숫자 파일');
  for (const file of sheet.unreadable) console.log(`- ${file}`);
}
