import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { promises as fsp } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { CapabilityService, ENGINES, ENGINE_IDS, ENGINE_CONTROL } from '../src/capabilities.js';
import {
  skillContentHash,
  resolveEngineRoot,
} from '../src/capability-sources.js';
import { createApiHandler, API_PREFIX } from '../src/http.js';
import { normalizeNewlines } from '../src/frontmatter.js';
import * as plugin from '../index.js';

const EXTERNAL_ENGINES = ENGINE_IDS.filter((id) => id !== 'dsh');
const ACP_ENGINES = ['antigravity', 'grok-build', 'opencode', 'kimi-code', 'zcode', 'oh-my-pi', 'minimax-code'];

// ---------------------------------------------------------------- helpers

function sha16(text) {
  return createHash('sha256').update(normalizeNewlines(text), 'utf8').digest('hex').slice(0, 16);
}

function skillText({ name, description, body, extra = [] } = {}) {
  return ['---', `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(description ?? `${name} description`)}`, ...extra, '---', '', body ?? `Body for ${name}`, ''].join('\n');
}

async function writeFileDeep(file, content) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, content, 'utf8');
}

async function writeBundle(skillsDir, folder, { name = folder, description, body, raw, crlf = false } = {}) {
  const text = raw ?? skillText({ name, description, body });
  const file = path.join(skillsDir, folder, 'SKILL.md');
  await writeFileDeep(file, crlf ? text.replace(/\n/g, '\r\n') : text);
  return { file, text };
}

const OWNED_SKILL_DIR = {
  'claude-code': 'skills',
  codex: 'skills',
  pi: 'skills',
  antigravity: 'skills',
  'grok-build': 'managed-skills',
  opencode: 'skill',
  'kimi-code': 'skills',
  zcode: 'skills',
  'oh-my-pi': 'skills',
  'minimax-code': 'skills',
};

async function writeOwnedSkill(roots, engine, name, options = {}) {
  return writeBundle(path.join(roots[engine], OWNED_SKILL_DIR[engine]), name, options);
}

async function setup(t, { dshSkills = [], getDshState, engineRoots, env = {}, dshProfileDir, now } = {}) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-cap-'));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  const paths = {
    dir,
    storageDir: path.join(dir, 'storage'),
    home: path.join(dir, 'home'),
    profileDir: path.join(dir, 'profile'),
    roots: Object.fromEntries(EXTERNAL_ENGINES.map((id) => [id, path.join(dir, 'engines', id)])),
  };
  const state = { skills: dshSkills };
  const baseOptions = {
    storageDir: paths.storageDir,
    home: paths.home,
    env,
    engineRoots: engineRoots === undefined ? paths.roots : engineRoots,
    dshProfileDir: dshProfileDir === undefined ? paths.profileDir : dshProfileDir,
    getDshState: typeof getDshState === 'function' ? getDshState : async () => state,
  };
  if (now) baseOptions.now = now;
  const service = new CapabilityService(baseOptions);
  const newService = (extra = {}) => new CapabilityService({ ...baseOptions, ...extra });
  return { ...paths, state, baseOptions, service, newService };
}

function groupOf(caps, kind, name) {
  return caps[kind].find((group) => group.name.toLowerCase() === String(name).toLowerCase());
}

function variantOf(caps, kind, name) {
  const group = groupOf(caps, kind, name);
  assert.ok(group, `missing ${kind} group ${name}`);
  return group.variants[0];
}

function cellOf(caps, kind, name, engine) {
  return variantOf(caps, kind, name).engines[engine];
}

function five(cell) {
  return {
    supported: cell.supported,
    controllable: cell.controllable,
    baseline: cell.baseline,
    enabled: cell.enabled,
    overridden: cell.overridden,
  };
}

function assertCellShape(variant, { overridden = false } = {}) {
  assert.deepEqual(Object.keys(variant.engines), ENGINE_IDS);
  for (const id of ENGINE_IDS) {
    const cell = variant.engines[id];
    for (const key of ['supported', 'controllable', 'baseline', 'enabled', 'overridden']) {
      assert.equal(typeof cell[key], 'boolean', `${variant.name}.${id}.${key}`);
    }
    assert.equal(cell.overridden, overridden, `${variant.name}.${id}.overridden`);
    if (!cell.supported) {
      assert.equal(cell.reason, 'unsupported');
      assert.equal(cell.enabled, false);
      assert.equal(cell.controllable, false);
    } else if (!cell.controllable) {
      assert.ok(['not_controllable', 'native-discovery'].includes(cell.reason), `${variant.name}.${id}.reason=${cell.reason}`);
      assert.equal(cell.enabled, cell.baseline);
    } else {
      assert.equal(cell.reason, undefined);
    }
  }
}

async function expectError(promise, status, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.status, status, `status for ${code}`);
    assert.equal(err.code, code, `code; message=${err.message}`);
    return true;
  });
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

// capabilities.test.js only stands in for the skill service in HTTP tests; no real env is read.
function ownerPeer() {
  return { principal: { kind: 'owner' } };
}

function startHttpServer(handler, getPeer = () => ownerPeer()) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res, getPeer(req))).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      if (!res.writableEnded) res.end(String((err && err.stack) || err));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        server,
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function httpRequest(base, { method = 'GET', path: urlPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlPath, base);
    const options = { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { ...headers } };
    const req = http.request(options, (res) => {
      const parts = [];
      res.on('data', (chunk) => parts.push(chunk));
      res.on('end', () => {
        const buf = Buffer.concat(parts);
        let json;
        try {
          json = JSON.parse(buf.toString('utf8'));
        } catch {
          /* not JSON */
        }
        resolve({ status: res.statusCode, headers: res.headers, buf, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.end(body);
    else req.end();
  });
}

function jsonPost(extra = {}) {
  return { 'content-type': 'application/json', ...extra };
}

// ---------------------------------------------------------------- discovery + baseline

test('skills: scans all eleven engines, dedupes across engines by LF-normalized hash and resolves baselines', async (t) => {
  const env = await setup(t);
  const { roots, profileDir, dir, state } = env;
  const owned = {
    'claude-code': 'claude-only',
    codex: 'codex-only',
    pi: 'pi-only',
    antigravity: 'agy-only',
    'grok-build': 'grok-only',
    opencode: 'opencode-only',
    'kimi-code': 'kimi-only',
    zcode: 'zcode-only',
    'oh-my-pi': 'omp-only',
    'minimax-code': 'minimax-only',
  };
  for (const [engine, name] of Object.entries(owned)) await writeOwnedSkill(roots, engine, name);

  // flat *.md
  const flatFile = path.join(roots['claude-code'], 'skills', 'flat-claude.md');
  await writeFileDeep(flatFile, skillText({ name: 'flat-claude', description: 'Flat claude skill' }));

  // Same name and same LF-normalized content in four engines, one file with CRLF.
  const multiText = skillText({ name: 'multi-skill', description: 'Shared across engines', body: 'Shared body' });
  const multiFile = path.join(roots['claude-code'], 'skills', 'multi-skill', 'SKILL.md');
  await writeFileDeep(multiFile, multiText);
  await writeFileDeep(path.join(roots.codex, 'skills', 'multi-skill', 'SKILL.md'), multiText.replace(/\n/g, '\r\n'));
  await writeFileDeep(path.join(roots.pi, 'skills', 'multi-skill', 'SKILL.md'), multiText);
  await writeFileDeep(path.join(roots['kimi-code'], 'skills', 'multi-skill', 'SKILL.md'), multiText);

  // Pi DSH runtime skill lives under <profile>/pi-agent/skills.
  await writeBundle(path.join(profileDir, 'pi-agent', 'skills'), 'dsh-pi-only', { description: 'Pi runtime skill' });

  // Built-in skills: never pretend they have a switch.
  await writeBundle(path.join(roots.codex, 'skills', '.system'), 'codex-builtin', { description: 'Codex system skill' });
  await writeBundle(path.join(roots['minimax-code'], '.builtin-skills'), 'minimax-builtin', { description: 'Minimax builtin' });
  await writeBundle(path.join(roots['grok-build'], 'bundled', 'skills'), 'grok-builtin', { description: 'Grok bundled' });
  await writeBundle(path.join(roots.antigravity, 'antigravity', 'builtin', 'skills'), 'agy-builtin', { description: 'Antigravity builtin' });

  // DSH state: a file-backed library skill, a virtual registry skill and a built-in.
  const libFile = path.join(dir, 'dsh-library', 'dsh-lib', 'SKILL.md');
  const libText = skillText({ name: 'dsh-lib', description: 'DSH library skill', body: 'Library body' });
  await writeFileDeep(libFile, libText);
  state.skills.push(
    { id: 'lib:dir:dsh-lib', name: 'dsh-lib', description: 'DSH library skill', kind: 'bundle', source: 'library', origin: 'library', valid: true, path: libFile },
    { id: 'reg:virtual', name: 'dsh-virtual', description: 'Virtual DSH skill', kind: 'virtual', source: 'runtime', origin: 'other', valid: true, path: null },
    { id: 'reg:builtin', name: 'dsh-builtin', description: 'Built-in DSH skill', kind: 'virtual', source: 'bundled', origin: 'bundled', valid: true, path: null },
  );

  const caps = await env.service.getCapabilities();
  assert.equal(caps.ok, undefined);
  assert.deepEqual(caps.engines.map((e) => e.id), ENGINE_IDS);
  assert.deepEqual(caps.engines.map((e) => e.kind), ['native', ...Array(10).fill('external')]);
  assert.equal(caps.storageDir, path.resolve(env.storageDir));

  // Every external engine root was actually scanned.
  for (const [engine, name] of Object.entries(owned)) {
    const variant = variantOf(caps, 'skills', name);
    assert.ok(variant.bindings.some((b) => b.engine === engine), `${name} binding on ${engine}`);
    assert.equal(variant.origin, 'external');
    assert.equal(variant.valid, true);
    assertCellShape(variant);
    const owner = variant.engines[engine];
    assert.equal(owner.supported, true);
    assert.equal(owner.baseline, engine === 'pi' ? false : true);
    if (ACP_ENGINES.includes(engine)) {
      assert.equal(owner.controllable, false);
      assert.equal(owner.reason, 'native-discovery');
      assert.equal(owner.enabled, engine === 'pi' ? false : true);
    } else {
      assert.equal(owner.controllable, true);
      assert.equal(owner.enabled, engine === 'pi' ? false : true);
    }
    assert.equal(variant.engines.dsh.supported, false);
    assert.equal(variant.engines.dsh.reason, 'unsupported');
  }
  // Native ACP skills are visible to other external engines as ordinary files.
  assert.deepEqual(five(cellOf(caps, 'skills', 'agy-only', 'claude-code')), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  assert.deepEqual(five(cellOf(caps, 'skills', 'agy-only', 'opencode')), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  assert.equal(cellOf(caps, 'skills', 'agy-only', 'opencode').reason, undefined);

  // Flat *.md is parsed with the frontmatter parser.
  const flat = variantOf(caps, 'skills', 'flat-claude');
  assert.equal(flat.valid, true);
  assert.equal(flat.path, flatFile);
  assert.deepEqual(flat.bindings.map((b) => b.engine), ['claude-code']);
  assert.equal(flat.engines['claude-code'].baseline, true);

  // DSH Pi runtime skill: Pi native, baseline true, marked with the dsh-pi source.
  const dshPi = variantOf(caps, 'skills', 'dsh-pi-only');
  assert.equal(dshPi.engines.pi.supported, true);
  assert.equal(dshPi.engines.pi.controllable, true);
  assert.equal(dshPi.engines.pi.baseline, true);
  assert.equal(dshPi.bindings[0].engine, 'pi');
  assert.equal(dshPi.bindings[0].source, 'dsh-pi');

  // Claude/Codex/Pi built-ins are isolated and switchable; ACP-owned built-ins stay read-only.
  for (const [name, ownerEngine] of [
    ['codex-builtin', 'codex'],
    ['minimax-builtin', 'minimax-code'],
    ['grok-builtin', 'grok-build'],
    ['agy-builtin', 'antigravity'],
  ]) {
    const variant = variantOf(caps, 'skills', name);
    assertCellShape(variant);
    for (const engine of EXTERNAL_ENGINES) {
      const cell = variant.engines[engine];
      assert.equal(cell.supported, true, `${name} supported on ${engine}`);
      const acpOwned = engine === ownerEngine && ACP_ENGINES.includes(ownerEngine);
      assert.equal(cell.controllable, !acpOwned, `${name} controllable on ${engine}`);
      assert.equal(cell.reason, acpOwned ? 'native-discovery' : undefined, `${name} reason on ${engine}`);
      assert.equal(cell.baseline, engine === ownerEngine, `${name} baseline on ${engine}`);
      assert.equal(cell.enabled, engine === ownerEngine, `${name} enabled on ${engine}`);
    }
    assert.equal(variant.engines.dsh.supported, false);
    assert.equal(variant.engines.dsh.reason, 'unsupported');
  }

  // DSH file-backed library skill: content hash, DSH-origin id, baseline true everywhere.
  const dshLib = variantOf(caps, 'skills', 'dsh-lib');
  assert.equal(dshLib.origin, 'dsh');
  assert.ok(dshLib.id.startsWith('sk_dsh_'));
  assert.equal(dshLib.hash, sha16(libText));
  assert.equal(dshLib.path, libFile);
  assert.equal(dshLib.valid, true);
  assert.equal(dshLib.injectable, true);
  assert.equal(dshLib.virtual, false);
  assert.deepEqual(dshLib.bindings.map((b) => [b.engine, b.source, b.origin, b.path]), [['dsh', 'dsh-library', 'dsh', libFile]]);
  for (const engine of ENGINE_IDS) {
    assert.deepEqual(five(dshLib.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  }

  // Virtual DSH skill: no path, supported everywhere through the DSH skill tool.
  const dshVirtual = variantOf(caps, 'skills', 'dsh-virtual');
  assert.equal(dshVirtual.origin, 'dsh');
  assert.ok(dshVirtual.id.startsWith('sk_dsh_'));
  assert.equal(dshVirtual.virtual, true);
  assert.equal(dshVirtual.injectable, false);
  assert.equal('path' in dshVirtual, false);
  assert.equal(dshVirtual.description, 'Virtual DSH skill');
  for (const engine of ENGINE_IDS) {
    assert.deepEqual(five(dshVirtual.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  }

  // DSH built-in: enabled and switchable by the Host catalog filter/guard and unified instructions.
  const dshBuiltin = variantOf(caps, 'skills', 'dsh-builtin');
  for (const engine of ENGINE_IDS) {
    assert.deepEqual(five(dshBuiltin.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
    assert.equal(dshBuiltin.engines[engine].reason, undefined);
  }

  // multi-skill: one variant, four bindings, hash matched across LF and CRLF files.
  const multiGroup = groupOf(caps, 'skills', 'multi-skill');
  assert.ok(multiGroup);
  assert.equal(multiGroup.id, 'skill:multi-skill');
  assert.equal(multiGroup.conflict, false);
  assert.equal(multiGroup.duplicateCount, 4);
  assert.equal(multiGroup.variants.length, 1);
  const multi = multiGroup.variants[0];
  assert.equal(multi.hash, sha16(multiText));
  assert.equal(multi.hash, sha16(multiText.replace(/\n/g, '\r\n')));
  assert.equal(multi.id, `sk_${multi.hash}`);
  assert.equal(multi.origin, 'external');
  assert.equal(multi.valid, true);
  assert.equal(multi.injectable, true);
  assert.equal(multi.virtual, false);
  assert.deepEqual(multi.bindings.map((b) => b.engine), ['claude-code', 'codex', 'pi', 'kimi-code']);
  for (const binding of multi.bindings) {
    assert.equal(binding.origin, 'external');
    assert.equal(binding.source, 'user');
    assert.equal(typeof binding.label, 'string');
    assert.ok(binding.path);
  }
  assertCellShape(multi);
  for (const engine of ['claude-code', 'codex']) {
    assert.deepEqual(five(multi.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  }
  // Kimi Code is an ACP engine: its own native copy is visible but cannot be isolated by a toggle.
  assert.deepEqual(five(multi.engines['kimi-code']), { supported: true, controllable: false, baseline: true, enabled: true, overridden: false });
  assert.equal(multi.engines['kimi-code'].reason, 'native-discovery');
  assert.deepEqual(five(multi.engines.pi), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  for (const engine of ['antigravity', 'grok-build', 'opencode', 'zcode', 'oh-my-pi', 'minimax-code']) {
    assert.deepEqual(five(multi.engines[engine]), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  }
  assert.deepEqual(five(multi.engines.dsh), { supported: false, controllable: false, baseline: false, enabled: false, overridden: false });
  assert.equal(multi.engines.dsh.reason, 'unsupported');

  // Fresh policy and flat catalog.json.
  assert.deepEqual(caps.policy, { schemaVersion: 1, revision: 0, updatedAt: null, engines: {} });
  const catalog = await readJson(path.join(env.storageDir, 'catalog.json'));
  assert.deepEqual(Object.keys(catalog).sort(), ['engines', 'generatedAt', 'revision', 'schemaVersion', 'skills', 'summary', 'updatedAt']);
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.revision, 0);
  assert.equal(catalog.generatedAt, caps.generatedAt);
  assert.equal(catalog.updatedAt, caps.generatedAt);
  assert.deepEqual(catalog.engines, caps.engines);
  assert.ok(Array.isArray(catalog.skills));
  assert.equal(catalog.skills.some((entry) => Array.isArray(entry.variants)), false, 'catalog skills are flat variants');
  const flatMulti = catalog.skills.find((entry) => entry.id === multi.id);
  assert.ok(flatMulti);
  assert.equal(flatMulti.name, 'multi-skill');
  assert.equal(flatMulti.valid, true);
  assert.equal(flatMulti.injectable, true);
  assert.equal(flatMulti.virtual, false);
  assert.equal(flatMulti.path, multiFile);
  assert.deepEqual(flatMulti.engines, multi.engines);
  assert.deepEqual(flatMulti.bindings, multi.bindings);
  const flatVirtual = catalog.skills.find((entry) => entry.id === dshVirtual.id);
  assert.equal(flatVirtual.virtual, true);
  assert.equal(flatVirtual.injectable, false);
  assert.equal('path' in flatVirtual, false);
  assert.equal(catalog.skills.length, caps.skills.reduce((sum, group) => sum + group.variants.length, 0));
  assert.equal(catalog.summary.skills.total, caps.skills.length);
  assert.equal(catalog.summary.skills.variants, catalog.skills.length);
  const dshSupported = catalog.skills.filter((entry) => entry.engines.dsh.supported).length;
  assert.equal(dshSupported, 3);
  assert.equal(catalog.summary.engines.dsh.supported, dshSupported);
  assert.equal(ENGINE_CONTROL.dsh.externalSkills, false);
  assert.equal(ENGINE_CONTROL.antigravity.nativeUncontrollable, true);
});

test('skills: same name with different hashes conflicts, DSH ids stay stable, DSH and external copies merge', async (t) => {
  const env = await setup(t);
  const { roots, dir, state } = env;
  const textA = skillText({ name: 'dup-skill', description: 'Version A', body: 'A body' });
  const textB = skillText({ name: 'dup-skill', description: 'Version B', body: 'B body' });
  const aFile = path.join(roots['claude-code'], 'skills', 'dup-skill', 'SKILL.md');
  const codexFile = path.join(roots.codex, 'skills', 'dup-skill', 'SKILL.md');
  await writeFileDeep(aFile, textA);
  await writeFileDeep(codexFile, textA);
  const kimiFile = path.join(roots['kimi-code'], 'skills', 'dup-skill', 'SKILL.md');
  await writeFileDeep(kimiFile, textB);

  // Stable DSH variant id for the same name, even when its file content changes.
  const dshFile = path.join(dir, 'dsh', 'stable-dsh', 'SKILL.md');
  await writeFileDeep(dshFile, skillText({ name: 'stable-dsh', description: 'Stable', body: 'version one' }));
  state.skills.push({ name: 'stable-dsh', description: 'Stable', kind: 'bundle', source: 'user-dsh', origin: 'user', valid: true, path: dshFile });

  // A DSH skill and an external skill with the same name and content collapse into one DSH-origin variant.
  const sharedText = skillText({ name: 'shared-both', description: 'Shared by DSH and Claude', body: 'Shared body' });
  const sharedDshFile = path.join(dir, 'dsh', 'shared-both', 'SKILL.md');
  await writeFileDeep(sharedDshFile, sharedText);
  state.skills.push({ name: 'shared-both', description: 'Shared by DSH and Claude', kind: 'bundle', source: 'library', origin: 'library', valid: true, path: sharedDshFile });
  await writeFileDeep(path.join(roots['claude-code'], 'skills', 'shared-both', 'SKILL.md'), sharedText);

  // Case-insensitive grouping: the second file's frontmatter name is invalid (uppercase), but it still groups.
  await writeFileDeep(path.join(roots['claude-code'], 'skills', 'bundle-case', 'SKILL.md'), skillText({ name: 'bundle-case', description: 'lowercase name' }));
  await writeFileDeep(path.join(roots['claude-code'], 'skills', 'Bundle-Case.md'), skillText({ name: 'Bundle-Case', description: 'uppercase name' }));

  const caps = await env.service.getCapabilities();
  const group = groupOf(caps, 'skills', 'dup-skill');
  assert.ok(group);
  assert.equal(group.conflict, true);
  assert.equal(group.variants.length, 2);
  assert.equal(group.duplicateCount, 3);
  assertCellShape(group.variants[0]);
  assertCellShape(group.variants[1]);
  const variantA = group.variants.find((variant) => variant.hash === sha16(textA));
  const variantB = group.variants.find((variant) => variant.hash === sha16(textB));
  assert.ok(variantA);
  assert.ok(variantB);
  assert.equal(variantA.id, `sk_${variantA.hash}`);
  assert.equal(variantB.id, `sk_${variantB.hash}`);
  assert.deepEqual(variantA.bindings.map((b) => b.engine), ['claude-code', 'codex']);
  assert.deepEqual(variantB.bindings.map((b) => b.engine), ['kimi-code']);
  assert.equal(variantA.description, 'Version A');
  assert.equal(variantB.description, 'Version B');

  const stable = variantOf(caps, 'skills', 'stable-dsh');
  assert.ok(stable.id.startsWith('sk_dsh_'));
  const stableId = stable.id;
  const stableHash = stable.hash;
  assert.equal(stableHash, sha16(skillText({ name: 'stable-dsh', description: 'Stable', body: 'version one' })));
  await writeFileDeep(dshFile, skillText({ name: 'stable-dsh', description: 'Stable', body: 'version two' }));
  const caps2 = await env.service.getCapabilities();
  const stable2 = variantOf(caps2, 'skills', 'stable-dsh');
  assert.equal(stable2.id, stableId, 'DSH variant id stays stable for the same name');
  assert.notEqual(stable2.hash, stableHash);
  assert.equal(stable2.hash, sha16(skillText({ name: 'stable-dsh', description: 'Stable', body: 'version two' })));
  assert.equal(stable2.description, 'Stable');

  const shared = groupOf(caps2, 'skills', 'shared-both');
  assert.ok(shared);
  assert.equal(shared.conflict, false);
  assert.equal(shared.variants.length, 1);
  assert.equal(shared.duplicateCount, 2);
  const sharedVariant = shared.variants[0];
  assert.equal(sharedVariant.origin, 'dsh');
  assert.ok(sharedVariant.id.startsWith('sk_dsh_'));
  assert.equal(sharedVariant.hash, sha16(sharedText));
  assert.deepEqual(sharedVariant.bindings.map((b) => [b.engine, b.origin]).sort(), [['claude-code', 'external'], ['dsh', 'dsh']]);
  for (const engine of ENGINE_IDS) {
    assert.deepEqual(five(sharedVariant.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  }

  const caseGroups = caps2.skills.filter((g) => g.name.toLowerCase() === 'bundle-case');
  assert.equal(caseGroups.length, 1, 'case-insensitive name grouping');
  assert.equal(caseGroups[0].variants.length, 2);
  assert.equal(caseGroups[0].conflict, true);
  assert.equal(caseGroups[0].variants.some((variant) => variant.valid === false), true, 'invalid frontmatter names stay visible with valid:false');
});


test('policy: toggles persist sparse overrides, bump revision, update policy.json + catalog.json and clear at baseline', async (t) => {
  const env = await setup(t);
  const { roots, dir, state } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-skill', { description: 'Claude skill' });
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'second-skill', { description: 'Second Claude skill' });
  await writeBundle(path.join(roots.pi, 'skills'), 'pi-skill', { description: 'Pi user skill' });
  const libFile = path.join(dir, 'dsh', 'dsh-skill', 'SKILL.md');
  await writeFileDeep(libFile, skillText({ name: 'dsh-skill', description: 'DSH skill' }));
  state.skills.push({ name: 'dsh-skill', description: 'DSH skill', kind: 'bundle', source: 'library', origin: 'library', valid: true, path: libFile });

  let caps = await env.service.getCapabilities();
  assert.deepEqual(caps.policy, { schemaVersion: 1, revision: 0, updatedAt: null, engines: {} });
  const policyFile = path.join(env.storageDir, 'policy.json');
  const catalogFile = path.join(env.storageDir, 'catalog.json');
  assert.equal((await readJson(catalogFile)).revision, 0);

  const claudeVariant = variantOf(caps, 'skills', 'claude-skill');
  const claudeId = claudeVariant.id;
  const secondId = variantOf(caps, 'skills', 'second-skill').id;
  const piId = variantOf(caps, 'skills', 'pi-skill').id;
  const dshId = variantOf(caps, 'skills', 'dsh-skill').id;

  // Toggle claude-skill on for codex (baseline false -> override true), revision 1.
  let res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'codex', enabled: true });
  assert.equal(res.changed, true);
  assert.deepEqual(res.policy, { schemaVersion: 1, revision: 1, updatedAt: res.policy.updatedAt, engines: { codex: { skills: { [claudeId]: true } } } });
  assert.match(res.policy.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(res.capabilities).sort(), ['engines', 'generatedAt', 'policy', 'skills', 'storageDir', 'summary']);
  assert.ok(res.capabilities.engines.length === 11);
  let codexCell = cellOf(res.capabilities, 'skills', 'claude-skill', 'codex');
  assert.deepEqual(five(codexCell), { supported: true, controllable: true, baseline: false, enabled: true, overridden: true });
  assert.deepEqual(res.policy, await readJson(policyFile));
  let catalog = await readJson(catalogFile);
  assert.equal(catalog.revision, 1);
  assert.equal(catalog.skills.find((entry) => entry.id === claudeId).engines.codex.enabled, true);
  assert.deepEqual(catalog.skills.find((entry) => entry.id === claudeId).engines.codex, codexCell);

  // Toggle claude-skill off on claude-code (baseline true -> override false), revision 2.
  res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'claude-code', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 2);
  assert.equal(res.policy.engines['claude-code'].skills[claudeId], false);
  assert.equal(res.policy.engines.codex.skills[claudeId], true);
  let claudeCell = cellOf(res.capabilities, 'skills', 'claude-skill', 'claude-code');
  assert.deepEqual(five(claudeCell), { supported: true, controllable: true, baseline: true, enabled: false, overridden: true });
  assert.equal(res.capabilities.policy.revision, 2);
  assert.deepEqual(await readJson(policyFile), res.policy);
  catalog = await readJson(catalogFile);
  assert.equal(catalog.revision, 2);
  assert.equal(catalog.skills.find((entry) => entry.id === claudeId).engines['claude-code'].enabled, false);

  // Returning claude-code to its baseline removes only that override; revision 3.
  res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'claude-code', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 3);
  assert.equal('claude-code' in res.policy.engines, false);
  assert.equal(res.policy.engines.codex.skills[claudeId], true);
  claudeCell = cellOf(res.capabilities, 'skills', 'claude-skill', 'claude-code');
  assert.deepEqual(five(claudeCell), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });

  // Toggling a cell to the value it already has changes nothing and does not bump the revision.
  res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'claude-code', enabled: true });
  assert.equal(res.changed, false);
  assert.equal(res.policy.revision, 3);
  assert.deepEqual(res.policy.engines, { codex: { skills: { [claudeId]: true } } });
  catalog = await readJson(catalogFile);
  assert.equal(catalog.revision, 3);

  // Returning codex to baseline empties the policy entirely (sparse) and bumps revision 4.
  res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'codex', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 4);
  assert.deepEqual(res.policy.engines, {});
  assert.deepEqual(await readJson(policyFile), res.policy);

  // DSH-origin skill: baseline true for all engines, controllable per engine.
  res = await env.service.toggleCapability({ kind: 'skill', variantId: dshId, engine: 'codex', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 5);
  assert.equal(res.policy.engines.codex.skills[dshId], false);
  assert.equal(cellOf(res.capabilities, 'skills', 'dsh-skill', 'codex').enabled, false);
  assert.equal(cellOf(res.capabilities, 'skills', 'dsh-skill', 'claude-code').enabled, true);
  assert.equal(cellOf(res.capabilities, 'skills', 'dsh-skill', 'antigravity').enabled, true);
  assert.equal(cellOf(res.capabilities, 'skills', 'dsh-skill', 'antigravity').controllable, true);
  res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'antigravity', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 6);
  assert.equal(res.policy.engines.antigravity.skills[claudeId], true);
  assert.equal(cellOf(res.capabilities, 'skills', 'claude-skill', 'antigravity').enabled, true);
  assert.equal(cellOf(res.capabilities, 'skills', 'claude-skill', 'antigravity').overridden, true);

  // Persistence through a fresh service instance and through GET.
  const fresh = env.newService();
  caps = await fresh.getCapabilities();
  assert.equal(caps.policy.revision, 6);
  assert.equal(caps.policy.engines.codex.skills[dshId], false);
  assert.equal(caps.policy.engines.antigravity.skills[claudeId], true);
  assert.deepEqual(await readJson(policyFile), caps.policy);
  catalog = await readJson(catalogFile);
  assert.equal(catalog.revision, 6);
  for (const variant of catalog.skills) {
    if (variant.id === dshId) assert.equal(variant.engines.codex.enabled, false);
    if (variant.id === claudeId) {
      assert.equal(variant.engines.antigravity.enabled, true);
      assert.equal(variant.engines.antigravity.overridden, true);
    }
    if (variant.id === secondId || variant.id === piId) {
      for (const cell of Object.values(variant.engines)) assert.equal(cell.overridden, false);
    }
  }
  // Only differing cells are stored.
  assert.deepEqual(Object.keys(caps.policy.engines).sort(), ['antigravity', 'codex']);
  assert.deepEqual(caps.policy.engines.antigravity, { skills: { [claudeId]: true } });
  assert.deepEqual(caps.policy.engines.codex, { skills: { [dshId]: false } });
});

test('policy: invalid or uncontrollable toggles fail without changing policy or revision', async (t) => {
  const env = await setup(t);
  const { roots, state } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-skill', { description: 'Claude skill' });
  await writeBundle(path.join(roots.antigravity, 'skills'), 'agy-skill', { description: 'Antigravity native skill' });
  await writeBundle(path.join(roots.codex, 'skills', '.system'), 'codex-builtin', { description: 'Codex builtin skill' });
  await writeBundle(path.join(roots['grok-build'], 'bundled', 'skills'), 'grok-builtin', { description: 'Grok builtin skill' });
  state.skills.push({ name: 'dsh-builtin', description: 'DSH builtin', kind: 'virtual', source: 'bundled', origin: 'bundled', valid: true, path: null });

  const caps = await env.service.getCapabilities();
  const claudeSkill = variantOf(caps, 'skills', 'claude-skill');
  const agySkill = variantOf(caps, 'skills', 'agy-skill');
  const codexBuiltin = variantOf(caps, 'skills', 'codex-builtin');
  const grokBuiltin = variantOf(caps, 'skills', 'grok-builtin');
  const dshBuiltin = variantOf(caps, 'skills', 'dsh-builtin');
  const svc = env.service;

  // Structural validation -> 400 invalid_request.
  for (const bad of [null, [], 'x', {}, { kind: 'skill' }, { kind: 'nope', variantId: claudeSkill.id, engine: 'codex', enabled: true }, { kind: 'skill', variantId: '', engine: 'codex', enabled: true }, { kind: 'skill', variantId: claudeSkill.id, engine: '', enabled: true }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex', enabled: 'true' }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex', enabled: 1 }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex' }, { kind: 'mcp', variantId: claudeSkill.id, engine: 'codex', enabled: null }]) {
    await expectError(svc.toggleCapability(bad), 400, 'invalid_request');
  }
  // Unknown variant / unknown engine -> 404 not_found.
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: 'sk_missing', engine: 'codex', enabled: true }), 404, 'not_found');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: claudeSkill.id, engine: 'not-an-engine', enabled: true }), 404, 'not_found');

  // Unsupported / non-controllable cells -> 400 not_controllable.
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: claudeSkill.id, engine: 'dsh', enabled: true }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: agySkill.id, engine: 'antigravity', enabled: false }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: grokBuiltin.id, engine: 'grok-build', enabled: false }), 400, 'not_controllable');
  // The removed MCP kind is rejected by structural validation before variant lookup.
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: claudeSkill.id, engine: 'codex', enabled: true }), 400, 'invalid_request');
  // Codex bundled skills and DSH-owned skills/bundles are real switches for every external engine.
  assert.equal(codexBuiltin.engines.codex.controllable, true);
  assert.equal(dshBuiltin.engines.codex.controllable, true);

  // Nothing above changed the stored policy.
  const after = await svc.getCapabilities();
  assert.equal(after.policy.revision, 0);
  assert.deepEqual(after.policy.engines, {});
  await assert.rejects(fsp.stat(path.join(env.storageDir, 'policy.json')), { code: 'ENOENT' });
  assert.equal((await readJson(path.join(env.storageDir, 'catalog.json'))).revision, 0);

  // Sanity: the same external file skill is controllable on a non-owner ACP engine, and DSH items stay controllable there.
  let res = await svc.toggleCapability({ kind: 'skill', variantId: claudeSkill.id, engine: 'antigravity', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 1);
  res = await svc.toggleCapability({ kind: 'skill', variantId: agySkill.id, engine: 'claude-code', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 2);
});

test('policy: concurrent toggles and reads are serialized without lost updates', async (t) => {
  const env = await setup(t);
  const { roots } = env;
  const count = 8;
  for (let i = 0; i < count; i++) await writeBundle(path.join(roots['claude-code'], 'skills'), `concurrent-${i}`, { description: `Concurrent ${i}` });
  const initial = await env.service.getCapabilities();
  const ids = Array.from({ length: count }, (_, i) => variantOf(initial, 'skills', `concurrent-${i}`).id);

  const results = await Promise.all(ids.map((id) => env.service.toggleCapability({ kind: 'skill', variantId: id, engine: 'codex', enabled: true })));
  for (const res of results) assert.equal(res.changed, true);
  assert.deepEqual(results.map((res) => res.policy.revision).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);

  let caps = await env.service.getCapabilities();
  assert.equal(caps.policy.revision, 8);
  assert.equal(Object.keys(caps.policy.engines.codex.skills).length, count);
  for (const id of ids) {
    assert.equal(caps.policy.engines.codex.skills[id], true);
    assert.equal(caps.skills.find((group) => group.variants.some((variant) => variant.id === id)).variants.find((variant) => variant.id === id).engines.codex.enabled, true);
  }
  let catalog = await readJson(path.join(env.storageDir, 'catalog.json'));
  assert.equal(catalog.revision, 8);
  for (const id of ids) assert.equal(catalog.skills.find((entry) => entry.id === id).engines.codex.enabled, true);

  // Alternating overrides on one cell: the queue applies each in call order and clears at baseline.
  const firstId = ids[0];
  const toggles = [];
  for (let i = 0; i < 20; i++) toggles.push(env.service.toggleCapability({ kind: 'skill', variantId: firstId, engine: 'claude-code', enabled: i % 2 === 1 }));
  const reads = [env.service.getCapabilities(), env.service.getCapabilities()];
  const settled = await Promise.all([...toggles, ...reads]);
  for (const res of settled.slice(0, 20)) assert.equal(res.changed, true);
  caps = await env.service.getCapabilities();
  assert.equal(caps.policy.revision, 28);
  assert.equal('claude-code' in caps.policy.engines, false);
  assert.equal(caps.policy.engines.codex.skills[firstId], true);
  catalog = await readJson(path.join(env.storageDir, 'catalog.json'));
  assert.equal(catalog.revision, 28);
  assert.equal(catalog.skills.find((entry) => entry.id === firstId).engines['claude-code'].enabled, true);
  assert.equal(catalog.skills.find((entry) => entry.id === firstId).engines['claude-code'].overridden, false);
  assert.deepEqual(await readJson(path.join(env.storageDir, 'policy.json')), caps.policy);

  // Repeated identical toggles do not keep bumping the revision.
  const again = await Promise.all([
    env.service.toggleCapability({ kind: 'skill', variantId: firstId, engine: 'claude-code', enabled: false }),
    env.service.toggleCapability({ kind: 'skill', variantId: firstId, engine: 'claude-code', enabled: false }),
  ]);
  assert.equal(again[0].changed, true);
  assert.equal(again[1].changed, false);
  assert.equal(again[0].policy.revision, 29);
  assert.equal(again[1].policy.revision, 29);
});

// ---------------------------------------------------------------- tolerance

test('tolerance: corrupt configs, unreadable engines, broken DSH providers and corrupt policy never break the catalog', async (t) => {
  const env = await setup(t, {
    getDshState: async () => {
      throw new Error('skills service not ready');
    },
  });
  const { roots, storageDir } = env;
  await writeBundle(path.join(roots.pi, 'skills'), 'survivor', { description: 'Survivor skill' });

  await fsp.mkdir(path.join(storageDir, 'policy.json'), { recursive: true }); // storage path collision: policy.json is a directory
  await writeFileDeep(path.join(storageDir, 'catalog.json'), 'not json at all');

  // Unrelated corruption across engines.
  await writeFileDeep(path.join(roots['claude-code'], 'skills', 'not-a-skill', 'SKILL.md'), 'no frontmatter here');
  await fsp.mkdir(path.join(roots['claude-code'], 'skills', 'directory-skill', 'SKILL.md'), { recursive: true });
  await fsp.writeFile(path.join(roots['kimi-code'], 'skills'), 'not a directory', 'utf8').catch(async () => {
    await fsp.mkdir(path.dirname(path.join(roots['kimi-code'], 'skills')), { recursive: true });
    await fsp.writeFile(path.join(roots['kimi-code'], 'skills'), 'not a directory', 'utf8');
  });

  // Reading works even with an unusable policy path and broken providers.
  let caps = await env.service.getCapabilities();
  assert.equal(caps.engines.length, 11);
  assert.ok(groupOf(caps, 'skills', 'survivor'));
  assert.equal(variantOf(caps, 'skills', 'survivor').engines.pi.supported, true);
  assert.equal(variantOf(caps, 'skills', 'survivor').engines.pi.baseline, false);
  assert.deepEqual(caps.policy, { schemaVersion: 1, revision: 0, updatedAt: null, engines: {} });
  const catalog = await readJson(path.join(storageDir, 'catalog.json'));
  assert.equal(catalog.revision, 0);
  assert.ok(catalog.skills.some((variant) => variant.name === 'survivor'));

  // A corrupt policy FILE (not a directory) is also treated as empty.
  await fsp.rm(path.join(storageDir, 'policy.json'), { recursive: true, force: true });
  await writeFileDeep(path.join(storageDir, 'policy.json'), '{ definitely not json');
  caps = await env.service.getCapabilities();
  assert.equal(caps.policy.revision, 0);
  assert.deepEqual(caps.policy.engines, {});

  // Toggle succeeds afterwards, replacing the corrupt policy with valid JSON.
  const survivor = variantOf(caps, 'skills', 'survivor');
  const res = await env.service.toggleCapability({ kind: 'skill', variantId: survivor.id, engine: 'codex', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 1);
  assert.deepEqual(await readJson(path.join(storageDir, 'policy.json')), res.policy);
  assert.equal((await readJson(path.join(storageDir, 'catalog.json'))).revision, 1);

  // Unwritable storage surfaces as a contained SkillConsoleError rather than crashing the handler.
  const blockedDir = path.join(env.dir, 'blocked-storage');
  await writeFileDeep(blockedDir, 'a file where a directory is expected');
  const blocked = new CapabilityService({ storageDir: blockedDir, home: env.home, env: {}, engineRoots: env.roots, dshProfileDir: env.profileDir, getDshState: async () => ({ skills: [] }) });
  await expectError(blocked.getCapabilities(), 500, 'storage_error');
});

// ---------------------------------------------------------------- roots + parsers

test('roots: env vars, DSH pi-agent directory, AGY cc-switch setting and explicit engineRoots overrides', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-cap-roots-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }));
  const home = path.join(dir, 'home');
  const env = {
    CLAUDE_CONFIG_DIR: path.join(dir, 'claude'),
    CODEX_HOME: path.join(dir, 'codex'),
    PI_CODING_AGENT_DIR: path.join(dir, 'pi'),
    KIMI_CODE_HOME: path.join(dir, 'kimi'),
    GROK_HOME: path.join(dir, 'grok'),
    XDG_CONFIG_HOME: path.join(dir, 'xdg'),
    AGY_CONFIG_DIR: path.join(dir, 'agy'),
    ZCODE_HOME: path.join(dir, 'zcode'),
    OMP_HOME: path.join(dir, 'omp'),
    MINIMAX_HOME: path.join(dir, 'minimax'),
    DSH_PROFILE_DIR: path.join(dir, 'profile'),
  };
  await writeFileDeep(path.join(env.CLAUDE_CONFIG_DIR, 'skills', 'env-claude', 'SKILL.md'), skillText({ name: 'env-claude', description: 'From CLAUDE_CONFIG_DIR' }));
  await writeFileDeep(path.join(env.XDG_CONFIG_HOME, 'opencode', 'skills', 'env-opencode', 'SKILL.md'), skillText({ name: 'env-opencode', description: 'From XDG_CONFIG_HOME' }));
  await writeFileDeep(path.join(env.DSH_PROFILE_DIR, 'pi-agent', 'skills', 'env-dsh-pi', 'SKILL.md'), skillText({ name: 'env-dsh-pi', description: 'From DSH profile' }));
  await writeFileDeep(path.join(env.PI_CODING_AGENT_DIR, 'skills', 'env-pi', 'SKILL.md'), skillText({ name: 'env-pi', description: 'From PI_CODING_AGENT_DIR' }));
  await writeFileDeep(path.join(env.MINIMAX_HOME, 'skills', 'env-minimax', 'SKILL.md'), skillText({ name: 'env-minimax', description: 'From MINIMAX_HOME' }));
  await writeFileDeep(path.join(env.AGY_CONFIG_DIR, 'skills', 'env-agy', 'SKILL.md'), skillText({ name: 'env-agy', description: 'From AGY_CONFIG_DIR' }));

  const service = new CapabilityService({ storageDir: path.join(dir, 'storage'), home, env, getDshState: async () => ({ skills: [] }) });
  const caps = await service.getCapabilities();
  assert.ok(groupOf(caps, 'skills', 'env-claude'));
  assert.ok(groupOf(caps, 'skills', 'env-opencode'));
  assert.ok(groupOf(caps, 'skills', 'env-minimax'));
  assert.ok(groupOf(caps, 'skills', 'env-agy'));
  assert.equal(variantOf(caps, 'skills', 'env-opencode').engines.opencode.reason, 'native-discovery');
  assert.equal(variantOf(caps, 'skills', 'env-pi').engines.pi.baseline, false);
  const dshPi = variantOf(caps, 'skills', 'env-dsh-pi');
  assert.equal(dshPi.engines.pi.baseline, true);
  assert.equal(dshPi.bindings[0].source, 'dsh-pi');
  // Only Pi bindings exist on these skills: the other engines stay unsupported/disabled.
  assert.equal(variantOf(caps, 'skills', 'env-pi').engines['claude-code'].supported, true);

  // cc-switch agyConfigDir is used when no AGY env override exists.
  const switchHome = path.join(dir, 'switch-home');
  const agyRoot = path.join(dir, 'agy-profile', '.gemini');
  await writeFileDeep(path.join(switchHome, '.cc-switch', 'settings.json'), JSON.stringify({ agyConfigDir: path.join(agyRoot, 'config') }));
  await writeBundle(path.join(agyRoot, 'antigravity', 'builtin', 'skills'), 'switch-agy-builtin', { description: 'Builtin via cc-switch root' });
  assert.equal(resolveEngineRoot('antigravity', { env: {}, home: switchHome }), path.resolve(agyRoot));
  // Omit antigravity from engineRoots so the cc-switch setting is consulted.
  const rootsNoAgy = Object.fromEntries(EXTERNAL_ENGINES.filter((id) => id !== 'antigravity').map((id) => [id, null]));
  const switchService2 = new CapabilityService({ storageDir: path.join(dir, 'storage2'), home: switchHome, env: {}, engineRoots: rootsNoAgy, dshProfileDir: null, getDshState: async () => ({ skills: [] }) });
  const capsSwitch = await switchService2.getCapabilities();
  assert.equal(variantOf(capsSwitch, 'skills', 'switch-agy-builtin').engines.antigravity.controllable, false);

  // Explicit override wins, null/false disables scanning for that engine.
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: path.join(dir, 'override') }, env, home }), path.resolve(dir, 'override'));
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: null }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: false }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: '' }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: { root: '~/custom' } }, env, home }), path.resolve(home, 'custom'));
});

// ---------------------------------------------------------------- HTTP

test('http: capabilities routes reuse owner, same-origin, content-type and error handling', async (t) => {
  const env = await setup(t);
  const { roots } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-http-skill', { description: 'HTTP skill' });
  await writeBundle(path.join(roots.codex, 'skills', '.system'), 'codex-http-builtin', { description: 'Builtin' });
  await writeBundle(path.join(roots.antigravity, 'skills'), 'agy-http-skill', { description: 'Native ACP skill' });

  const initial = await env.service.getCapabilities();
  const claudeSkillId = variantOf(initial, 'skills', 'claude-http-skill').id;
  const builtinId = variantOf(initial, 'skills', 'codex-http-builtin').id;
  const agyId = variantOf(initial, 'skills', 'agy-http-skill').id;

  const fakeSkillService = { getState: async () => ({ generatedAt: new Date().toISOString(), skills: [] }) };
  let peer = ownerPeer();
  const handler = createApiHandler(fakeSkillService, { logger: { error() {} }, capabilities: env.service });
  const srv = await startHttpServer(handler, () => peer);
  t.after(async () => {
    await srv.close();
  });
  const { base } = srv;
  const capsUrl = `${API_PREFIX}/capabilities`;
  const toggleUrl = `${API_PREFIX}/capabilities/toggle`;

  // GET as owner.
  let r = await httpRequest(base, { path: capsUrl });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.deepEqual(Object.keys(r.json).sort(), ['engines', 'generatedAt', 'ok', 'policy', 'skills', 'storageDir', 'summary']);
  assert.equal(r.json.policy.revision, 0);
  assert.equal(r.json.engines.length, 11);
  for (const group of r.json.skills) {
    assert.equal(typeof group.conflict, 'boolean');
    assert.ok(Array.isArray(group.variants));
  }

  // Existing route still works alongside the capability service.
  r = await httpRequest(base, { path: `${API_PREFIX}/state` });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);

  // Non-owner peers are rejected before anything else.
  for (const candidate of [{ principal: { kind: 'guest' } }, null, {}, { principal: {} }]) {
    peer = candidate;
    assert.equal((await httpRequest(base, { path: capsUrl })).status, 403);
    r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify({ kind: 'skill', variantId: claudeSkillId, engine: 'codex', enabled: true }) });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'forbidden');
  }
  peer = ownerPeer();

  // Methods.
  r = await httpRequest(base, { method: 'POST', path: capsUrl, headers: jsonPost(), body: '{}' });
  assert.equal(r.status, 405);
  assert.equal(r.headers.allow, 'GET');
  assert.equal(r.json.error.code, 'method_not_allowed');
  r = await httpRequest(base, { path: toggleUrl });
  assert.equal(r.status, 405);
  assert.equal(r.headers.allow, 'POST');
  assert.equal(r.json.error.code, 'method_not_allowed');

  // Same-origin and content-type checks for POST.
  const body = JSON.stringify({ kind: 'skill', variantId: claudeSkillId, engine: 'codex', enabled: true });
  for (const origin of ['http://evil.example', 'null', 'file:///C:/x']) {
    r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost({ origin, 'content-length': String(Buffer.byteLength(body)) }), body });
    assert.equal(r.status, 403, `origin ${origin}`);
    assert.equal(r.json.error.code, 'forbidden');
  }
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost({ 'sec-fetch-site': 'cross-site', 'content-length': String(Buffer.byteLength(body)) }), body });
  assert.equal(r.status, 403);
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: { 'content-type': 'text/plain', 'content-length': String(Buffer.byteLength(body)) }, body });
  assert.equal(r.status, 415);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.error.code, 'unsupported_file');
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: { 'content-type': 'application/json', 'content-length': '0' }, body: '' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error.code, 'invalid_request');
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: '{ not json' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error.code, 'invalid_request');
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: '[]' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error.code, 'invalid_request');

  // Body validation: 400 invalid_request.
  for (const payload of [
    {},
    { kind: 'skill', variantId: claudeSkillId, engine: 'codex' },
    { kind: 'skill', variantId: claudeSkillId, engine: 'codex', enabled: 'false' },
    { kind: 'bogus', variantId: claudeSkillId, engine: 'codex', enabled: true },
    { kind: 'skill', variantId: 5, engine: 'codex', enabled: true },
    { kind: 'skill', variantId: claudeSkillId, engine: 5, enabled: true },
  ]) {
    r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify(payload) });
    assert.equal(r.status, 400, JSON.stringify(payload));
    assert.equal(r.json.ok, false);
    assert.equal(r.json.error.code, 'invalid_request');
  }
  // Unknown variant / engine -> 404 not_found.
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify({ kind: 'skill', variantId: 'sk_unknown', engine: 'codex', enabled: true }) });
  assert.equal(r.status, 404);
  assert.equal(r.json.error.code, 'not_found');
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify({ kind: 'skill', variantId: claudeSkillId, engine: 'unknown-engine', enabled: true }) });
  assert.equal(r.status, 404);
  assert.equal(r.json.error.code, 'not_found');
  // Unsupported / uncontrollable -> 400 not_controllable.
  for (const payload of [
    { kind: 'skill', variantId: claudeSkillId, engine: 'dsh', enabled: true },
    { kind: 'skill', variantId: agyId, engine: 'antigravity', enabled: false },
  ]) {
    r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify(payload) });
    assert.equal(r.status, 400, JSON.stringify(payload));
    assert.equal(r.json.error.code, 'not_controllable');
  }
  // None of the failed requests touched policy.
  assert.equal((await env.service.getCapabilities()).policy.revision, 0);

  // Valid same-origin JSON toggle.
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost({ origin: base, 'sec-fetch-site': 'same-origin', 'content-length': String(Buffer.byteLength(body)) }), body });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.changed, true);
  assert.equal(r.json.policy.revision, 1);
  assert.equal(r.json.policy.engines.codex.skills[claudeSkillId], true);
  assert.deepEqual(Object.keys(r.json.capabilities).sort(), ['engines', 'generatedAt', 'policy', 'skills', 'storageDir', 'summary']);
  const updated = r.json.capabilities.skills.find((group) => group.variants.some((variant) => variant.id === claudeSkillId)).variants.find((variant) => variant.id === claudeSkillId);
  assert.equal(updated.engines.codex.enabled, true);
  assert.equal(updated.engines.codex.overridden, true);
  assert.deepEqual(await readJson(path.join(env.storageDir, 'policy.json')), r.json.policy);
  r = await httpRequest(base, { path: capsUrl });
  assert.equal(r.status, 200);
  assert.equal(r.json.policy.revision, 1);
  assert.equal(r.json.policy.engines.codex.skills[claudeSkillId], true);

  // Unexpected service errors become a 500 envelope and the server stays alive.
  const logs = [];
  const brokenHandler = createApiHandler(fakeSkillService, {
    logger: { error: (...args) => logs.push(args) },
    capabilities: {
      getCapabilities: async () => {
        throw new Error('boom');
      },
      toggleCapability: async () => {
        throw new Error('boom');
      },
    },
  });
  const broken = await startHttpServer(brokenHandler);
  t.after(async () => {
    await broken.close();
  });
  r = await httpRequest(broken.base, { path: capsUrl });
  assert.equal(r.status, 500);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.error.code, 'internal_error');
  assert.equal(r.json.error.message, 'Internal server error');
  r = await httpRequest(broken.base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body });
  assert.equal(r.status, 500);
  assert.equal(r.json.error.code, 'internal_error');
  assert.equal(logs.length, 2);
  r = await httpRequest(broken.base, { path: capsUrl });
  assert.equal(r.status, 500, 'server still answers after an unexpected error');

  // Handler without a capability service fails softly with 503 unavailable.
  const bare = createApiHandler(fakeSkillService, { logger: { error() {} } });
  const bareSrv = await startHttpServer(bare);
  t.after(async () => {
    await bareSrv.close();
  });
  r = await httpRequest(bareSrv.base, { path: capsUrl });
  assert.equal(r.status, 503);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.error.code, 'unavailable');
  r = await httpRequest(bareSrv.base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body });
  assert.equal(r.status, 503);
  assert.equal(r.json.error.code, 'unavailable');
  // Existing routes are unaffected by the missing capability service.
  r = await httpRequest(bareSrv.base, { path: `${API_PREFIX}/state` });
  assert.equal(r.status, 200);
});

// ---------------------------------------------------------------- plugin wiring

test('plugin: index.apply wires the real skill service into capabilities without depending on optional host services', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-cap-plugin-'));
  t.after(async () => fsp.rm(dir, { recursive: true, force: true }));
  const libraryDir = path.join(dir, 'library');
  await writeBundle(libraryDir, 'lib-plugin-skill', { description: 'Library skill seen by plugin' });

  let registered = null;
  let getCalls = 0;
  let throwOnGet = false;
  const ctx = {
    get(name) {
      getCalls++;
      if (throwOnGet) throw new Error('host service not ready');
      void name;
      return undefined;
    },
    webServer: {
      register(route) {
        registered = route;
        return () => {
          registered = null;
        };
      },
    },
    effect(fn) {
      return fn();
    },
  };
  const storageDir = path.join(dir, 'storage');
  plugin.apply(ctx, {
    dshHome: path.join(dir, 'dsh-home'),
    libraryDir,
    agentsHome: path.join(dir, 'agents'),
    storageDir,
    dshProfileDir: path.join(dir, 'profile'),
    engineRoots: Object.fromEntries(EXTERNAL_ENGINES.map((id) => [id, null])),
  });
  assert.ok(registered);
  assert.equal(registered.path, '/skills-console/api');
  assert.equal(typeof registered.handler, 'function');

  const srv = await startHttpServer(registered.handler);
  t.after(async () => {
    await srv.close();
  });
  let r = await httpRequest(srv.base, { path: `${API_PREFIX}/capabilities` });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.storageDir, path.resolve(storageDir));
  const group = groupOf(r.json, 'skills', 'lib-plugin-skill');
  assert.ok(group, 'library skill is discovered through SkillConsoleService.getState()');
  const variant = group.variants[0];
  assert.equal(variant.origin, 'dsh');
  assert.ok(variant.id.startsWith('sk_dsh_'));
  assert.equal(variant.valid, true);
  assert.equal(variant.injectable, true);
  assert.deepEqual(variant.bindings.map((binding) => binding.engine), ['dsh']);
  assert.equal(variant.engines.dsh.supported, true);
  assert.equal(variant.engines['claude-code'].supported, true);
  assert.equal(variant.engines['claude-code'].baseline, true);
  const catalog = await readJson(path.join(storageDir, 'catalog.json'));
  assert.equal(catalog.skills.some((entry) => entry.name === 'lib-plugin-skill'), true);

  // Host services that are unavailable (ctx.get throws) degrade to an empty registry instead of failing.
  throwOnGet = true;
  r = await httpRequest(srv.base, { path: `${API_PREFIX}/capabilities` });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.ok(groupOf(r.json, 'skills', 'lib-plugin-skill'));
  r = await httpRequest(srv.base, { path: `${API_PREFIX}/state` });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.ok(r.json.skills.some((skill) => skill.name === 'lib-plugin-skill'));

  // Toggling the layered skill for an external engine persists through the plugin route.
  throwOnGet = false;
  const body = JSON.stringify({ kind: 'skill', variantId: variant.id, engine: 'codex', enabled: false });
  r = await httpRequest(srv.base, { method: 'POST', path: `${API_PREFIX}/capabilities/toggle`, headers: jsonPost({ 'content-length': String(Buffer.byteLength(body)) }), body });
  assert.equal(r.status, 200);
  assert.equal(r.json.changed, true);
  assert.equal(r.json.policy.revision, 1);
  const policy = await readJson(path.join(storageDir, 'policy.json'));
  assert.equal(policy.engines.codex.skills[variant.id], false);
  assert.ok(getCalls > 0);
});
