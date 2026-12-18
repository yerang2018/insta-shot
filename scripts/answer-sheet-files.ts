import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isReferenceFileName, parseObservation, type SheetCase } from '../src/domain/answer-sheet.ts';

/**
 * 시험지 폴더를 읽는다.
 *
 *   시험지/
 *     01-돌담길/
 *       레퍼런스.jpg   레퍼런스.json
 *       비슷-1.jpg     비슷-1.json
 *       다름-멀다.jpg  다름-멀다.json
 *
 * .json은 사진을 "눈"(애플 Vision)으로 읽어 숫자로 바꾼 관측값이다. 사진 옆에 같은 이름으로 둔다.
 * 채점은 .json만 본다. 사진만 있고 .json이 없는 것은 "아직 숫자로 안 바꾼 사진"으로 따로 알려 준다.
 */

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.heic', '.webp']);

export type LoadedSheet = {
  cases: SheetCase[];
  /** 사진은 있는데 관측값(.json)이 아직 없는 파일. */
  pendingImages: string[];
  /** 읽지 못한 .json 파일. */
  unreadable: string[];
};

const nfc = (text: string) => text.normalize('NFC');
const extension = (fileName: string) => (/\.[^.]+$/.exec(fileName)?.[0] ?? '').toLowerCase();
const withoutExtension = (fileName: string) => nfc(fileName).replace(/\.[^.]+$/, '');

export function loadSheet(root: string): LoadedSheet {
  const sheet: LoadedSheet = { cases: [], pendingImages: [], unreadable: [] };
  const folders = readdirSync(root)
    .filter((name) => !name.startsWith('.') && statSync(join(root, name)).isDirectory())
    .sort((a, b) => nfc(a).localeCompare(nfc(b), 'ko'));

  for (const folder of folders) {
    const files = readdirSync(join(root, folder)).filter((name) => !name.startsWith('.')).sort();
    const jsonFiles = files.filter((name) => extension(name) === '.json');
    const converted = new Set(jsonFiles.map(withoutExtension));
    for (const image of files.filter((name) => IMAGE_EXTENSIONS.has(extension(name)))) {
      if (!converted.has(withoutExtension(image))) sheet.pendingImages.push(`${nfc(folder)}/${nfc(image)}`);
    }

    const item: SheetCase = { name: nfc(folder), reference: null, shots: [] };
    for (const file of jsonFiles) {
      let observation = null;
      try {
        observation = parseObservation(JSON.parse(readFileSync(join(root, folder, file), 'utf8')));
      } catch {
        observation = null;
      }
      if (observation == null) {
        sheet.unreadable.push(`${nfc(folder)}/${nfc(file)}`);
      } else if (isReferenceFileName(file)) {
        item.reference = observation;
      } else {
        item.shots.push({ file: nfc(file), observation });
      }
    }
    if (item.reference != null || item.shots.length > 0) sheet.cases.push(item);
  }
  return sheet;
}

export function sheetExists(root: string): boolean {
  return existsSync(root) && statSync(root).isDirectory();
}
