import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('client.js matches its source modules, stylesheet and locale files', () => {
  execFileSync(process.execPath, ['scripts/build-client.mjs', '--check'], { cwd: root });
});

test('each UI message is available under the same key in Chinese and English', async () => {
  const [zh, en] = await Promise.all(['zh', 'en'].map(async (locale) => {
    const contents = await readFile(resolve(root, 'locale', locale + '.json'), 'utf8');
    return JSON.parse(contents).messages;
  }));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en)) {
    assert.ok(zh[key].trim() && en[key].trim(), key);
    const vars = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(vars(zh[key]), vars(en[key]), key);
  }
});
