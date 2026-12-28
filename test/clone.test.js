import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { SkillConsoleService } from '../src/service.js';
import { createApiHandler } from '../src/http.js';

async function makeEnv() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-skills-clone-'));
  const projectDir = path.join(dir, 'project');
  const libraryDir = path.join(dir, 'skills');
  const agentsHome = path.join(dir, 'agents');
  await fs.mkdir(path.join(projectDir, '.dsh', 'skills', 'source-skill', 'references'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.dsh', 'skills', 'source-skill', 'scripts'), { recursive: true });
  await fs.mkdir(libraryDir, { recursive: true });
  const raw = [
    '---',
    'name: source-skill',
    'description: Source skill with resources',
    'whenToUse: When testing clone',
    'metadata:',
    '  owner: original',
    'custom-block:',
    '  - keep',
    '  - exact',
    '---',
    '',
    '## Steps',
    '',
    'Read references/notes.md.',
    '',
  ].join('\n');
  await fs.writeFile(path.join(projectDir, '.dsh', 'skills', 'source-skill', 'SKILL.md'), raw, 'utf8');
  const note = 'Resource bytes — 中文资料\nline 2\n';
  const script = 'echo "check"\n';
  await fs.writeFile(path.join(projectDir, '.dsh', 'skills', 'source-skill', 'references', 'notes.md'), note, 'utf8');
  await fs.writeFile(path.join(projectDir, '.dsh', 'skills', 'source-skill', 'scripts', 'check.sh'), script, 'utf8');
  const registry = new Map([
    ['virtual-one', {
      name: 'virtual-one',
      description: 'A registry-only skill',
      content: 'Do the virtual thing.',
      invocation: { modelInvocable: true, userInvocable: false },
      source: 'runtime',
      provider: 'runtime',
    }],
  ]);
  const service = new SkillConsoleService({
    libraryDir,
    agentsHome,
    getWorkspaces: () => [{ path: projectDir, title: 'demo' }],
    getRegistrySkills: async () => ({ skills: [], complete: true }),
    getRegistrySkill: async (name) => registry.get(name),
  });
  return { dir, projectDir, libraryDir, raw, note, script, service };
}

function regId(name, cwd = null) {
  return 'reg:' + Buffer.from(JSON.stringify({ name, cwd }), 'utf8').toString('base64url');
}

test('clone: copies an external bundle with resources and preserved unknown frontmatter', async () => {
  const env = await makeEnv();
  try {
    const state = await env.service.getState();
    const source = state.skills.find((s) => s.name === 'source-skill');
    assert.ok(source, 'external bundle is discovered');
    // Managed project skills are editable inside their own project.
    assert.equal(source.editable, true);
    assert.equal(source.readOnly, false);
    assert.ok(source.id.startsWith('proj:dir:'));

    const result = await env.service.cloneSkill({ id: source.id, name: 'source-skill-copy' });
    assert.equal(result.name, 'source-skill-copy');
    assert.equal(result.id, 'lib:dir:source-skill-copy');
    assert.equal(result.filesCount, 3);
    assert.equal(result.skill.editable, true);
    assert.equal(result.skill.valid, true);

    const copyDir = path.join(env.libraryDir, 'source-skill-copy');
    const copiedRaw = await fs.readFile(path.join(copyDir, 'SKILL.md'), 'utf8');
    assert.equal(copiedRaw, env.raw.replace('name: source-skill', 'name: "source-skill-copy"'));
    assert.ok(copiedRaw.includes('metadata:\n  owner: original'));
    assert.ok(copiedRaw.includes('custom-block:\n  - keep\n  - exact'));
    assert.equal(await fs.readFile(path.join(copyDir, 'references', 'notes.md'), 'utf8'), env.note);
    assert.equal(await fs.readFile(path.join(copyDir, 'scripts', 'check.sh'), 'utf8'), env.script);

    // Source remains untouched.
    const sourceRaw = await fs.readFile(path.join(env.projectDir, '.dsh', 'skills', 'source-skill', 'SKILL.md'), 'utf8');
    assert.equal(sourceRaw, env.raw);

    // Name conflict is reported, never overwritten.
    await assert.rejects(() => env.service.cloneSkill({ id: source.id, name: 'source-skill-copy' }), (err) => {
      assert.equal(err.code, 'conflict');
      assert.equal(err.status, 409);
      return true;
    });
    assert.equal(await fs.readFile(path.join(copyDir, 'SKILL.md'), 'utf8'), copiedRaw);

    const detail = await env.service.getDetail(result.id);
    assert.equal(detail.skill.name, 'source-skill-copy');
    assert.deepEqual(detail.skill.files.map((f) => f.path).sort(), ['SKILL.md', 'references/notes.md', 'scripts/check.sh']);
  } finally {
    await fs.rm(env.dir, { recursive: true, force: true });
  }
});

test('clone: virtual registry skills, name validation and occupied folder conflict', async () => {
  const env = await makeEnv();
  try {
    const result = await env.service.cloneSkill({ id: regId('virtual-one'), name: 'virtual-copy' });
    assert.equal(result.id, 'lib:dir:virtual-copy');
    const raw = await fs.readFile(path.join(env.libraryDir, 'virtual-copy', 'SKILL.md'), 'utf8');
    assert.match(raw, /^---\n/);
    assert.match(raw, /name: "virtual-copy"/);
    assert.match(raw, /description: "A registry-only skill"/);
    assert.match(raw, /user-invocable: false/);
    assert.match(raw, /Do the virtual thing\./);

    await assert.rejects(() => env.service.cloneSkill({ id: regId('virtual-one'), name: 'Bad Name' }), (err) => {
      assert.equal(err.status, 422);
      assert.equal(err.code, 'invalid_skill');
      assert.equal(err.fieldErrors.name, 'invalid_name');
      return true;
    });
    await assert.rejects(() => env.service.cloneSkill({ id: regId('virtual-one'), name: 'con' }), (err) => {
      assert.equal(err.fieldErrors.name, 'reserved_name');
      return true;
    });
    await assert.rejects(() => env.service.cloneSkill({ id: regId('missing'), name: 'missing-copy' }), (err) => {
      assert.equal(err.status, 404);
      return true;
    });

    await fs.mkdir(path.join(env.libraryDir, 'occupied'), { recursive: true });
    await fs.writeFile(path.join(env.libraryDir, 'occupied', 'notes.txt'), 'keep me', 'utf8');
    await assert.rejects(() => env.service.cloneSkill({ id: regId('virtual-one'), name: 'occupied' }), (err) => {
      assert.equal(err.status, 409);
      assert.equal(err.code, 'conflict');
      return true;
    });
    assert.equal(await fs.readFile(path.join(env.libraryDir, 'occupied', 'notes.txt'), 'utf8'), 'keep me');
    assert.deepEqual((await fs.readdir(env.libraryDir)).sort(), ['occupied', 'virtual-copy']);
  } finally {
    await fs.rm(env.dir, { recursive: true, force: true });
  }
});

test('clone: HTTP route is owner-only, requires JSON POST and returns the created id', async () => {
  const env = await makeEnv();
  const handler = createApiHandler(env.service, { logger: { error() {} } });
  const server = http.createServer((req, res) => {
    const owner = req.headers['x-test-owner'] === '1';
    Promise.resolve(handler(req, res, owner ? { principal: { kind: 'owner' } } : undefined)).catch(() => {
      res.statusCode = 500;
      res.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(base + '/skills-console/api/clone', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-owner': '1', ...headers },
    body: JSON.stringify(body),
  });
  try {
    const source = (await env.service.getState()).skills.find((s) => s.name === 'source-skill');
    const forbidden = await fetch(base + '/skills-console/api/clone', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: source.id, name: 'nope' }),
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json()).error.code, 'forbidden');

    const wrongType = await post({ id: source.id, name: 'http-copy' }, { 'content-type': 'text/plain' });
    assert.equal(wrongType.status, 415);

    const response = await post({ id: source.id, name: 'http-copy' });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.id, 'lib:dir:http-copy');
    assert.equal(payload.name, 'http-copy');
    assert.equal(payload.filesCount, 3);
    assert.equal(await fs.readFile(path.join(env.libraryDir, 'http-copy', 'references', 'notes.md'), 'utf8'), env.note);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(env.dir, { recursive: true, force: true });
  }
});
