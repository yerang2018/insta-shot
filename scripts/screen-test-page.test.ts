import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PHRASES, STRONG_PHRASES } from '../src/domain/phrases.ts';

/** 시험 화면(scripts/screen-test/index.html)에 적힌 "폰에 떠야 하는 문장"이 앱의 문장과 같은지 본다. */
test('screen test page expects sentences the app can actually show', () => {
  const html = readFileSync(new URL('./screen-test/index.html', import.meta.url), 'utf8');
  const wanted = [...html.matchAll(/want:\s*\[([^\]]*)\]/g)]
    .flatMap((match) => [...match[1]!.matchAll(/'([^']+)'/g)].map((item) => item[1]!));
  assert.ok(wanted.length >= 10, `문장 ${wanted.length}개`);
  const known = new Set<string>([...Object.values(PHRASES), ...Object.values(STRONG_PHRASES)]);
  for (const sentence of wanted) assert.ok(known.has(sentence), `앱에 없는 문장: "${sentence}"`);
  assert.ok(html.includes(PHRASES.hold), '초록불 문장');
});
