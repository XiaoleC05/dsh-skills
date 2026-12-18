import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSkillDocument } from '../src/frontmatter.js';
import { createZip, readZip } from '../src/zip.js';
import { SkillConsoleService } from '../src/service.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'awesome-design-md');

async function listFiles(dir, relative = '') {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(abs, rel));
    else if (entry.isFile()) out.push({ rel, abs });
  }
  return out;
}

test('awesome-design-md: valid DSH skill with complete 134-entry catalog and license notices', async () => {
  const raw = await fs.readFile(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  const doc = parseSkillDocument(raw);
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.name, 'awesome-design-md');
  assert.match(doc.description, /134 curated DESIGN\.md analyses/);
  assert.match(doc.description, /品牌\/网站风格/);
  assert.match(doc.whenToUse, /awesome-design-md collection/);
  assert.match(doc.body, /references\/index\.md/);
  assert.match(doc.body, /references\/selection-guide\.md/);
  assert.match(doc.body, /f263c872e7ca1d41581cfee762df0017ce9018cc/);
  assert.match(doc.body, /71 files omit Responsive Behavior/);
  assert.match(doc.body, /getdesign\.md License/);

  const designDir = path.join(SKILL_DIR, 'references', 'designs');
  const designFiles = (await fs.readdir(designDir)).filter((name) => name.endsWith('.md')).sort();
  assert.equal(designFiles.length, 134);
  const slugs = designFiles.map((name) => name.replace(/\.md$/, ''));

  const index = await fs.readFile(path.join(SKILL_DIR, 'references', 'index.md'), 'utf8');
  const listed = [...index.matchAll(/\[`([^`]+)`\]\(designs\/([^)]+)\.md\)/g)];
  assert.equal(listed.length, 134);
  assert.deepEqual(new Set(listed.map((match) => match[1])), new Set(slugs));
  for (const match of listed) assert.equal(match[2], match[1]);

  const categoryHeadings = [...index.matchAll(/^## (?!Notes$)(.+)$/gm)].map((match) => match[1]);
  assert.equal(categoryHeadings.length, 11);
  assert.ok(categoryHeadings.some((heading) => heading.startsWith('AI & LLM Platforms (')));
  assert.ok(categoryHeadings.some((heading) => heading.startsWith('Productivity & SaaS (16)')));
  assert.match(index, /\*\*Anthropic\*\* \| \[`anthropic`\]\(designs\/anthropic\.md\) .* \| A \| yes \|/);
  assert.match(index, /\*\*Stripe\*\* \| \[`stripe`\]\(designs\/stripe\.md\) .* \| A \| no \|/);
  assert.match(index, /\*\*Slack\*\* \| \[`slack`\]\(designs\/slack\.md\) .* \| A \| no \|/);
  assert.match(index, /\*\*Kraken\*\* \| \[`kraken`\]\(designs\/kraken\.md\) .* \| B \| no \|/);

  // Every copied analysis is LF-only and has the expected shape for its format.
  const proFromDocs = [];
  let formatA = 0;
  let formatB = 0;
  for (const slug of slugs) {
    const text = await fs.readFile(path.join(designDir, `${slug}.md`), 'utf8');
    assert.ok(text.length > 500, slug);
    assert.ok(!text.includes('\r'), `${slug} must be LF-only`);
    if (text.startsWith('---\n')) {
      formatA += 1;
      const close = text.indexOf('\n---\n', 4);
      assert.ok(close > 0, `${slug} frontmatter closes`);
      const frontmatter = text.slice(4, close);
      assert.match(frontmatter, /^name:/m, slug);
      assert.match(frontmatter, /^description:/m, slug);
      if (/^license:\s*.*getdesign\.md License/im.test(frontmatter)) {
        assert.match(frontmatter, /^analyzedBy:\s*getdesign\.md\s*$/im, slug);
        proFromDocs.push(slug);
      }
      assert.match(text, /^## Overview\s*$/m, slug);
      assert.match(text, /^## Colors\s*$/m, slug);
      assert.match(text, /^## Typography\s*$/m, slug);
      assert.match(text, /^## Components\s*$/m, slug);
    } else {
      formatB += 1;
      assert.match(text, /^# Design System Inspired by /, slug);
      assert.match(text, /^## 1\. Visual Theme & Atmosphere/m, slug);
      assert.match(text, /^## 9\. Agent Prompt Guide/m, slug);
    }
  }
  assert.equal(formatA, 124);
  assert.equal(formatB, 10);
  assert.equal(proFromDocs.length, 50);
  assert.deepEqual(proFromDocs.sort(), [
    'algolia', 'anthropic', 'arc', 'basecamp', 'bitbucket', 'character', 'chase', 'circleci', 'databricks', 'deepseek',
    'deloitte', 'docker', 'dribbble', 'gamma', 'gemini', 'ghost', 'gitbook', 'github', 'gitlab', 'huggingface',
    'jenkins', 'langchain', 'loom', 'mckinsey', 'midjourney', 'mixpanel', 'monday', 'netlify', 'nuxt', 'openai',
    'palantir', 'paypal', 'perplexity', 'planetscale', 'prisma', 'ramp', 'replit', 'retool', 'sketch', 'snowflake',
    'squareup', 'storybook', 'suno', 'svelte', 'tailwindcss', 'threads', 'todoist', 'v0', 'vite', 'ysl',
  ]);

  const notices = await fs.readFile(path.join(SKILL_DIR, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  assert.match(notices, /VoltAgent\/awesome-design-md/);
  assert.match(notices, /50 of the 134 analyses carry a `DESIGN\.md Pro` marker/);
  const listedPro = [...notices.matchAll(/^- `([^`]+)`$/gm)].map((match) => match[1]).sort();
  assert.deepEqual(listedPro, proFromDocs);
  assert.match(notices, /getdesign\.md\/license/);
  assert.match(notices, /not official design systems/i);

  const license = await fs.readFile(path.join(SKILL_DIR, 'LICENSE'), 'utf8');
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 VoltAgent/);

  const sources = await fs.readFile(path.join(SKILL_DIR, 'references', 'SOURCES.md'), 'utf8');
  assert.match(sources, /f263c872e7ca1d41581cfee762df0017ce9018cc/);
  assert.match(sources, /Design directories and DESIGN\.md files: 134/);
  assert.match(sources, /`slack` is present upstream but unlisted/);
  assert.match(sources, /Files without a Responsive Behavior section: 71/);
  assert.match(sources, /omit.*README|stub README/i);

  // Every slug used by selection-guide.md exists in the catalog.
  const guide = await fs.readFile(path.join(SKILL_DIR, 'references', 'selection-guide.md'), 'utf8');
  const known = new Set(slugs);
  const tokens = [...guide.matchAll(/`([a-z0-9][a-z0-9.-]*)`/g)].map((match) => match[1]);
  const missing = tokens.filter((token) => !known.has(token) && !['index.md'].includes(token));
  assert.deepEqual(missing, [], 'selection-guide must only name real design slugs');
});

test('awesome-design-md: imports through the Skills Console at bundle limits and exports back', async () => {
  const files = await listFiles(SKILL_DIR);
  assert.ok(files.length <= 200, `skill has ${files.length} files; ZIP import limit is 200`);
  const entries = [];
  for (const file of files) {
    entries.push({ name: `awesome-design-md/${file.rel}`, data: await fs.readFile(file.abs) });
  }
  const zip = createZip(entries);
  assert.ok(zip.length <= 10 * 1024 * 1024, `compressed skill ZIP is ${zip.length} bytes; upload limit is 10 MiB`);
  const archive = readZip(zip);
  assert.equal(archive.entries.length, files.length);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-skills-awesome-'));
  try {
    const libraryDir = path.join(dir, 'skills');
    await fs.mkdir(libraryDir, { recursive: true });
    const service = new SkillConsoleService({
      libraryDir,
      agentsHome: path.join(dir, 'agents'),
      getWorkspaces: () => [],
      getRegistrySkills: async () => ({ skills: [], complete: true }),
    });
    const result = await service.importSkill('awesome-design-md.zip', zip.toString('base64'), 'skip');
    assert.deepEqual(result, {
      status: 'imported',
      id: 'lib:dir:awesome-design-md',
      name: 'awesome-design-md',
      filesCount: files.length,
    });
    const state = await service.getState();
    assert.equal(state.counts.total, 1);
    assert.equal(state.counts.library, 1);
    assert.equal(state.counts.invalid, 0);
    assert.equal(state.skills[0].valid, true);
    assert.equal(state.skills[0].editable, true);
    assert.equal(state.skills[0].kind, 'bundle');

    const detail = (await service.getDetail(result.id)).skill;
    assert.equal(detail.name, 'awesome-design-md');
    assert.equal(detail.files.length, files.length);
    assert.equal(detail.raw, await fs.readFile(path.join(SKILL_DIR, 'SKILL.md'), 'utf8'));
    assert.match(detail.body, /^# Awesome Design MD/);
    const importedStripe = await fs.readFile(path.join(libraryDir, 'awesome-design-md', 'references', 'designs', 'stripe.md'), 'utf8');
    assert.equal(importedStripe, await fs.readFile(path.join(SKILL_DIR, 'references', 'designs', 'stripe.md'), 'utf8'));
    assert.equal(await fs.readFile(path.join(libraryDir, 'awesome-design-md', 'LICENSE'), 'utf8'), await fs.readFile(path.join(SKILL_DIR, 'LICENSE'), 'utf8'));

    const exported = await service.exportSkill(result.id);
    assert.equal(exported.filename, 'awesome-design-md.zip');
    assert.equal(exported.filesCount, files.length);
    const exportedZip = readZip(exported.buffer);
    assert.ok(exportedZip.entries.some((entry) => entry.path === 'awesome-design-md/references/designs/deepseek.md'));
    assert.ok(exportedZip.entries.some((entry) => entry.path === 'awesome-design-md/THIRD_PARTY_NOTICES.md'));

    // A second import with the default skip policy leaves the first intact.
    const skipped = await service.importSkill('awesome-design-md.zip', zip.toString('base64'), 'skip');
    assert.equal(skipped.status, 'skipped');
    assert.equal(skipped.reason, 'conflict');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
