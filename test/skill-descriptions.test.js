import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseSkillDocument } from '../src/frontmatter.js';

const SKILLS_DIR = path.join(import.meta.dirname, '..', 'skills');

test('vendored skills expose concise Chinese descriptions for the /skill menu', async () => {
  const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true });
  const names = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  assert.ok(names.length >= 15, 'expected the vendored skill collection');
  for (const name of names) {
    const raw = await fs.readFile(path.join(SKILLS_DIR, name, 'SKILL.md'), 'utf8');
    const doc = parseSkillDocument(raw);
    assert.deepEqual(doc.errors, [], `${name}: SKILL.md frontmatter must be valid`);
    assert.equal(doc.name, name);
    assert.match(doc.description, /[\u4e00-\u9fff]/, `${name}: description must contain Chinese`);
    // /skill renders the description on one truncated line; keep it scannable.
    assert.ok([...doc.description].length <= 60, `${name}: description should stay within 60 characters`);
    if (doc.whenToUse.trim() !== '') {
      assert.match(doc.whenToUse, /[\u4e00-\u9fff]/, `${name}: whenToUse must contain Chinese`);
    }
  }
});
