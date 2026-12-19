import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { promises as fsp } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { CapabilityService, ENGINES, ENGINE_IDS, ENGINE_CONTROL } from '../src/capabilities.js';
import {
  parseTomlMcp,
  parseYamlMcp,
  parseDshProfilePatchMcp,
  parseJsonLoose,
  mcpFingerprint,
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

async function setup(t, { dshSkills = [], dshMcp = [], getDshState, getDshMcp, engineRoots, env = {}, dshProfileDir, now } = {}) {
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
  const mcpRows = [...dshMcp];
  const baseOptions = {
    storageDir: paths.storageDir,
    home: paths.home,
    env,
    engineRoots: engineRoots === undefined ? paths.roots : engineRoots,
    dshProfileDir: dshProfileDir === undefined ? paths.profileDir : dshProfileDir,
    getDshState: typeof getDshState === 'function' ? getDshState : async () => state,
    getDshMcp: typeof getDshMcp === 'function' ? getDshMcp : async () => mcpRows,
  };
  if (now) baseOptions.now = now;
  const service = new CapabilityService(baseOptions);
  const newService = (extra = {}) => new CapabilityService({ ...baseOptions, ...extra });
  return { ...paths, state, mcpRows, baseOptions, service, newService };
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
  assert.ok(Array.isArray(caps.mcp));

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
  assert.deepEqual(Object.keys(catalog).sort(), ['engines', 'generatedAt', 'mcp', 'revision', 'schemaVersion', 'skills', 'summary', 'updatedAt']);
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.revision, 0);
  assert.equal(catalog.generatedAt, caps.generatedAt);
  assert.equal(catalog.updatedAt, caps.generatedAt);
  assert.deepEqual(catalog.engines, caps.engines);
  assert.ok(Array.isArray(catalog.skills));
  assert.ok(Array.isArray(catalog.mcp));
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
  assert.equal(catalog.summary.engines.dsh.skills.supported, dshSupported);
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

// ---------------------------------------------------------------- MCP discovery

const SECRETS = [
  'SECRET_ALPHA_ENV',
  'SECRET_ALPHA_ENV_2',
  'SECRET_CLASH_ENV',
  'SECRET_REMOTE_PASS',
  'SECRET_REMOTE_QUERY',
  'SECRET_REMOTE_FRAGMENT',
  'SECRET_REMOTE_HEADER',
  'SECRET_BETA_ARG',
  'SECRET_PI_ENV',
  'SECRET_KIMI_USERINFO',
  'SECRET_KIMI_QUERY',
  'SECRET_KIMI_HEADER',
  'SECRET_SSE_QUERY',
  'SECRET_AGY_ENV',
  'SECRET_OC_ENV',
  'SECRET_OC_QUERY',
  'SECRET_OC_HEADER',
  'SECRET_MINI_YAML',
  'SECRET_MINI_URL',
  'SECRET_DSH_ARG',
  'SECRET_DSH_ENV',
  'SECRET_DSH_USERINFO',
  'SECRET_DSH_QUERY',
];

test('mcp: scans JSON, JSONC, TOML and YAML configs across engines, merges fingerprints and never leaks secrets', async (t) => {
  const env = await setup(t);
  const { roots, profileDir, dir } = env;

  await writeFileDeep(
    path.join(roots['claude-code'], '.claude.json'),
    JSON.stringify({
      mcpServers: {
        alpha: { command: 'npx', args: ['-y', 'alpha-server'], env: { ALPHA_TOKEN: 'SECRET_ALPHA_ENV' } },
        clash: { command: 'node', args: ['clash-a.js'], env: { CLASH_KEY: 'SECRET_CLASH_ENV' } },
        remote: {
          type: 'http',
          url: 'https://alice:SECRET_REMOTE_PASS@mcp.example.test:8443/v1/remote?api_key=SECRET_REMOTE_QUERY#SECRET_REMOTE_FRAGMENT',
          headers: { Authorization: 'Bearer SECRET_REMOTE_HEADER' },
        },
      },
    }),
  );

  await writeFileDeep(
    path.join(roots.codex, 'config.toml'),
    [
      'model = "gpt-test"',
      '',
      '[mcp_servers.alpha]',
      'command = "npx"',
      'args = ["-y", "alpha-server"]',
      'env = { ALPHA_TOKEN = "SECRET_ALPHA_ENV_2" }',
      '',
      '[mcp_servers.clash]',
      'command = "node"',
      'args = ["clash-b.js"]',
      '',
      '[mcp_servers.beta-off]',
      'command = "uvx"',
      'args = ["beta-server", "--token", "SECRET_BETA_ARG"]',
      'enabled = false',
      '',
      '[mcp_servers.gamma]',
      'command = "gamma"',
      'args = []',
      '',
    ].join('\n'),
  );

  await writeFileDeep(
    path.join(roots['grok-build'], 'config.toml'),
    ['[mcp_servers.grok-only]', 'command = "grok-mcp"', 'args = ["--verbose"]', ''].join('\n'),
  );

  const piUser = JSON.stringify({
    mcpServers: {
      'pi-user': { command: 'npx', args: ['pi-user-server'], env: { PI_TOKEN: 'SECRET_PI_ENV' } },
      alpha: { command: 'npx', args: ['-y', 'alpha-server'] },
    },
  });
  await writeFileDeep(path.join(roots.pi, 'mcp.json'), piUser);
  await writeFileDeep(
    path.join(profileDir, 'pi-agent', 'mcp.json'),
    JSON.stringify({ mcpServers: { 'pi-dsh': { command: 'node', args: ['pi-dsh.js'] }, alpha: { command: 'npx', args: ['-y', 'alpha-server'] } } }),
  );

  await writeFileDeep(
    path.join(roots['kimi-code'], 'mcp.json'),
    JSON.stringify({
      mcpServers: {
        'kimi-only': { command: 'kimi-mcp', args: [] },
        clash: { command: 'node', args: ['clash-a.js'] },
        remote: {
          type: 'http',
          url: 'https://bob:SECRET_KIMI_USERINFO@mcp.example.test:8443/v1/remote?x=SECRET_KIMI_QUERY',
          headers: { 'X-Key': 'SECRET_KIMI_HEADER' },
        },
        'sse-one': { type: 'sse', url: 'https://events.example.test/sse?token=SECRET_SSE_QUERY' },
      },
    }),
  );

  await writeFileDeep(
    path.join(roots.antigravity, 'config', 'mcp_config.json'),
    JSON.stringify({ mcpServers: { 'agy-only': { command: 'agy-mcp', args: ['serve'], env: { AGY_KEY: 'SECRET_AGY_ENV' } } } }),
  );

  await writeFileDeep(
    path.join(roots.opencode, 'opencode.jsonc'),
    [
      '{',
      '  // OpenCode config with comments and trailing commas',
      '  "$schema": "https://example.test/schema.json",',
      '  "mcp": {',
      '    "oc-local": { "type": "local", "command": ["bun", "x", "oc-local-server"], "environment": { "OC_TOKEN": "SECRET_OC_ENV" }, "enabled": true },',
      '    /* remote server with a secret query */',
      '    "oc-remote": { "type": "remote", "url": "https://oc.example.test/mcp?token=SECRET_OC_QUERY", "headers": { "Authorization": "Bearer SECRET_OC_HEADER" }, "enabled": false },',
      '  },',
      '}',
      '',
    ].join('\n'),
  );

  await writeFileDeep(
    path.join(roots['minimax-code'], 'config.yaml'),
    [
      'logLevel: info',
      'mcpServers:',
      '  mini-yaml:',
      '    command: node',
      '    args:',
      '      - mini-yaml-server.js',
      '      - --flag',
      '    env:',
      '      MINI_TOKEN: SECRET_MINI_YAML',
      '  mini-http:',
      '    type: sse',
      '    url: https://mini.example.test/sse?token=SECRET_MINI_URL',
      '',
    ].join('\n'),
  );
  await writeFileDeep(path.join(roots['minimax-code'], 'mcp.json'), JSON.stringify({ mcpServers: { 'mini-json': { command: 'mini-json-server', args: [] } } }));
  await writeFileDeep(path.join(roots['oh-my-pi'], 'mcp.json'), JSON.stringify({ mcpServers: { 'omp-only': { command: 'omp-mcp', args: [] } } }));
  await writeFileDeep(path.join(roots.zcode, 'mcp_config.json'), JSON.stringify({ mcpServers: { 'zcode-only': { command: 'zcode-mcp', args: [] } } }));

  env.mcpRows.push(
    {
      id: 'dsh-mcp-row',
      config: {
        serverName: 'dsh-mcp',
        transport: 'stdio',
        command: 'node',
        args: ['dsh-mcp.js', '--api-key', 'SECRET_DSH_ARG'],
        env: { DSH_TOKEN: 'SECRET_DSH_ENV' },
      },
    },
    {
      serverName: 'dsh-remote',
      transport: 'http',
      url: 'https://dsh-user:SECRET_DSH_USERINFO@dsh.example.test/bridge?token=SECRET_DSH_QUERY',
      headers: { Authorization: 'Bearer SECRET_DSH_HEADER' },
    },
  );

  const caps = await env.service.getCapabilities();
  assert.deepEqual(caps.skills, []);
  const names = caps.mcp.map((group) => group.name).sort();
  for (const expected of [
    'agy-only',
    'alpha',
    'beta-off',
    'clash',
    'dsh-mcp',
    'dsh-remote',
    'gamma',
    'grok-only',
    'kimi-only',
    'mini-http',
    'mini-json',
    'mini-yaml',
    'oc-local',
    'oc-remote',
    'omp-only',
    'pi-dsh',
    'pi-user',
    'remote',
    'sse-one',
    'zcode-only',
  ]) {
    assert.ok(names.includes(expected), `expected MCP group ${expected}; got ${names.join(', ')}`);
  }
  assert.equal(names.includes('SECRET_ALPHA_ENV'), false);

  for (const group of caps.mcp) {
    assert.equal(group.id, `mcp:${group.name.toLowerCase()}`);
    assert.equal(typeof group.conflict, 'boolean');
    assert.equal(group.duplicateCount, group.variants.reduce((sum, variant) => sum + variant.bindings.length, 0));
    for (const variant of group.variants) {
      assertCellShape(variant);
      assert.ok(['dsh', 'external'].includes(variant.origin));
      assert.ok(['stdio', 'http', 'sse'].includes(variant.transport), `${group.name} transport ${variant.transport}`);
      assert.equal(typeof variant.fingerprint, 'string');
      assert.equal(variant.fingerprint.length, 16);
      assert.deepEqual(Object.keys(variant).sort(), ['bindings', 'engines', 'fingerprint', 'id', 'name', 'origin', 'transport']);
      for (const binding of variant.bindings) {
        for (const key of Object.keys(binding)) assert.ok(['engine', 'source', 'label', 'origin', 'path'].includes(key), `unexpected binding key ${key}`);
      }
      for (const cell of Object.values(variant.engines)) {
        for (const key of Object.keys(cell)) assert.ok(['supported', 'controllable', 'baseline', 'enabled', 'overridden', 'reason'].includes(key));
      }
    }
  }

  // alpha: one variant, merged from Claude, Codex, Pi user and Pi DSH runtime bindings.
  const alphaGroup = groupOf(caps, 'mcp', 'alpha');
  assert.equal(alphaGroup.conflict, false);
  assert.equal(alphaGroup.variants.length, 1);
  const alpha = alphaGroup.variants[0];
  assert.equal(alpha.origin, 'external');
  assert.equal(alpha.transport, 'stdio');
  assert.equal(alphaGroup.duplicateCount, 4);
  assert.deepEqual(alpha.bindings.map((binding) => binding.engine), ['claude-code', 'codex', 'pi', 'pi']);
  assert.deepEqual(alpha.bindings.map((binding) => binding.source), ['user', 'user', 'user', 'dsh-pi']);
  assert.deepEqual(five(alpha.engines['claude-code']), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  assert.deepEqual(five(alpha.engines.codex), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  // Pi user-level is off, but the DSH pi-agent copy exists and is on: baseline is clamped to the discovered state.
  assert.deepEqual(five(alpha.engines.pi), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  for (const engine of ['antigravity', 'grok-build', 'opencode', 'kimi-code', 'zcode', 'oh-my-pi', 'minimax-code']) {
    assert.deepEqual(five(alpha.engines[engine]), { supported: false, controllable: false, baseline: false, enabled: false, overridden: false });
    assert.equal(alpha.engines[engine].reason, 'unsupported');
  }
  assert.equal(alpha.engines.dsh.supported, false);

  // beta-off: explicit enabled=false in Codex config clamps the baseline to false but stays controllable.
  const beta = variantOf(caps, 'mcp', 'beta-off');
  assert.deepEqual(five(beta.engines.codex), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  assert.deepEqual(beta.bindings.map((binding) => binding.engine), ['codex']);

  // clash: claude + kimi share one fingerprint; codex has another -> two variants with conflict.
  const clashGroup = groupOf(caps, 'mcp', 'clash');
  assert.equal(clashGroup.conflict, true);
  assert.equal(clashGroup.variants.length, 2);
  assert.equal(clashGroup.duplicateCount, 3);
  const clashA = clashGroup.variants.find((variant) => variant.bindings.some((binding) => binding.engine === 'claude-code'));
  const clashB = clashGroup.variants.find((variant) => variant.bindings.some((binding) => binding.engine === 'codex'));
  assert.ok(clashA && clashB);
  assert.notEqual(clashA.fingerprint, clashB.fingerprint);
  assert.deepEqual(clashA.bindings.map((binding) => binding.engine), ['claude-code', 'kimi-code']);
  assert.deepEqual(clashB.bindings.map((binding) => binding.engine), ['codex']);

  // remote: userinfo, query and headers differ, but origin+path are identical -> same fingerprint, one variant.
  const remoteGroup = groupOf(caps, 'mcp', 'remote');
  assert.equal(remoteGroup.conflict, false);
  assert.equal(remoteGroup.variants.length, 1);
  const remote = remoteGroup.variants[0];
  assert.equal(remote.transport, 'http');
  assert.deepEqual(remote.bindings.map((binding) => binding.engine), ['claude-code', 'kimi-code']);
  assert.equal(remote.engines['claude-code'].baseline, true);
  assert.equal(remote.engines['kimi-code'].controllable, false);
  assert.equal(remote.engines['kimi-code'].reason, 'native-discovery');
  assert.equal(remote.engines.dsh.supported, false);

  // sse transport and disabled OpenCode remote.
  assert.equal(variantOf(caps, 'mcp', 'sse-one').transport, 'sse');
  const ocRemote = variantOf(caps, 'mcp', 'oc-remote');
  assert.equal(ocRemote.transport, 'http');
  assert.deepEqual(five(ocRemote.engines.opencode), { supported: true, controllable: false, baseline: false, enabled: false, overridden: false });
  assert.equal(ocRemote.engines.opencode.reason, 'native-discovery');
  const ocLocal = variantOf(caps, 'mcp', 'oc-local');
  assert.equal(ocLocal.transport, 'stdio');
  assert.deepEqual(five(ocLocal.engines.opencode), { supported: true, controllable: false, baseline: true, enabled: true, overridden: false });

  // ACP native MCP: only owner supported, baseline from config, controllable false.
  const grokOnly = variantOf(caps, 'mcp', 'grok-only');
  assert.deepEqual(five(grokOnly.engines['grok-build']), { supported: true, controllable: false, baseline: true, enabled: true, overridden: false });
  assert.equal(grokOnly.engines['grok-build'].reason, 'native-discovery');
  assert.equal(grokOnly.engines['claude-code'].supported, false);
  assert.equal(grokOnly.engines.dsh.supported, false);

  // Claude native MCP: owner-only, controllable for Claude-style adapters.
  const claudeOnly = variantOf(caps, 'mcp', 'gamma');
  assert.deepEqual(five(claudeOnly.engines.codex), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  assert.equal(claudeOnly.engines['claude-code'].supported, false);
  assert.equal(claudeOnly.engines.pi.supported, false);

  // Pi user-level MCP: off by default, controllable.
  const piUserVariant = variantOf(caps, 'mcp', 'pi-user');
  assert.deepEqual(five(piUserVariant.engines.pi), { supported: true, controllable: true, baseline: false, enabled: false, overridden: false });
  assert.equal(piUserVariant.engines['claude-code'].supported, false);
  const piDsh = variantOf(caps, 'mcp', 'pi-dsh');
  assert.deepEqual(five(piDsh.engines.pi), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  assert.equal(piDsh.bindings[0].source, 'dsh-pi');
  assert.equal(piDsh.bindings[0].origin, 'external');

  // YAML and TOML parsers produced usable definitions.
  assert.equal(variantOf(caps, 'mcp', 'mini-yaml').transport, 'stdio');
  assert.equal(variantOf(caps, 'mcp', 'mini-http').transport, 'sse');
  assert.equal(variantOf(caps, 'mcp', 'mini-json').engines['minimax-code'].baseline, true);
  assert.equal(variantOf(caps, 'mcp', 'zcode-only').engines.zcode.reason, 'native-discovery');
  assert.equal(variantOf(caps, 'mcp', 'omp-only').engines['oh-my-pi'].baseline, true);
  assert.equal(variantOf(caps, 'mcp', 'agy-only').engines.antigravity.baseline, true);

  // DSH MCP: origin dsh, every engine supported, baseline true, controllable.
  for (const [name, transport] of [['dsh-mcp', 'stdio'], ['dsh-remote', 'http']]) {
    const variant = variantOf(caps, 'mcp', name);
    assert.equal(variant.origin, 'dsh');
    assert.equal(variant.transport, transport);
    assert.ok(variant.id.startsWith('mc_'));
    assert.deepEqual(variant.bindings.map((binding) => [binding.engine, binding.source, binding.origin]), [['dsh', 'dsh-config', 'dsh']]);
    for (const engine of ENGINE_IDS) {
      assert.deepEqual(five(variant.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
    }
  }

  // Secret-free outputs: API response and catalog.json contain no env/header/query/userinfo values.
  const catalogText = await fsp.readFile(path.join(env.storageDir, 'catalog.json'), 'utf8');
  const apiText = JSON.stringify(caps);
  for (const secret of SECRETS) {
    assert.equal(apiText.includes(secret), false, `API leaked ${secret}`);
    assert.equal(catalogText.includes(secret), false, `catalog leaked ${secret}`);
  }
  for (const forbidden of ['"env"', '"headers"', '"command"', '"args"', '"url"', '"environment"', '"http_headers"']) {
    assert.equal(catalogText.includes(forbidden), false, `catalog contains ${forbidden}`);
    assert.equal(apiText.includes(forbidden), false, `API contains ${forbidden}`);
  }
  // The DSH profile patch file fallback was not used because the host rows were provided.
  assert.equal((await fsp.readdir(path.join(profileDir, 'pi-agent'))).includes('mcp.json'), true);
});

// ---------------------------------------------------------------- policy + persistence

test('policy: toggles persist sparse overrides, bump revision, update policy.json + catalog.json and clear at baseline', async (t) => {
  const env = await setup(t);
  const { roots, dir, state } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-skill', { description: 'Claude skill' });
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'second-skill', { description: 'Second Claude skill' });
  await writeBundle(path.join(roots.pi, 'skills'), 'pi-skill', { description: 'Pi user skill' });
  const libFile = path.join(dir, 'dsh', 'dsh-skill', 'SKILL.md');
  await writeFileDeep(libFile, skillText({ name: 'dsh-skill', description: 'DSH skill' }));
  state.skills.push({ name: 'dsh-skill', description: 'DSH skill', kind: 'bundle', source: 'library', origin: 'library', valid: true, path: libFile });
  await writeFileDeep(path.join(roots['claude-code'], '.claude.json'), JSON.stringify({ mcpServers: { 'claude-mcp': { command: 'node', args: ['claude-mcp.js'] } } }));
  await writeFileDeep(path.join(roots.pi, 'mcp.json'), JSON.stringify({ mcpServers: { 'pi-mcp': { command: 'node', args: ['pi-mcp.js'] } } }));
  env.mcpRows.push({ serverName: 'dsh-mcp', transport: 'stdio', command: 'node', args: ['dsh-mcp.js'] });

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
  const claudeMcpId = variantOf(caps, 'mcp', 'claude-mcp').id;
  const piMcpId = variantOf(caps, 'mcp', 'pi-mcp').id;
  const dshMcpId = variantOf(caps, 'mcp', 'dsh-mcp').id;

  // Toggle claude-skill on for codex (baseline false -> override true), revision 1.
  let res = await env.service.toggleCapability({ kind: 'skill', variantId: claudeId, engine: 'codex', enabled: true });
  assert.equal(res.changed, true);
  assert.deepEqual(res.policy, { schemaVersion: 1, revision: 1, updatedAt: res.policy.updatedAt, engines: { codex: { skills: { [claudeId]: true } } } });
  assert.match(res.policy.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(res.capabilities).sort(), ['engines', 'generatedAt', 'mcp', 'policy', 'skills', 'storageDir', 'summary']);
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

  // Claude native MCP is controllable on Claude; Pi user-level MCP can be turned on; DSH MCP can be turned off for an ACP engine.
  res = await env.service.toggleCapability({ kind: 'mcp', variantId: claudeMcpId, engine: 'claude-code', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 7);
  assert.equal(res.policy.engines['claude-code'].mcp[claudeMcpId], false);
  assert.equal(cellOf(res.capabilities, 'mcp', 'claude-mcp', 'claude-code').enabled, false);
  res = await env.service.toggleCapability({ kind: 'mcp', variantId: piMcpId, engine: 'pi', enabled: true });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 8);
  assert.equal(res.policy.engines.pi.mcp[piMcpId], true);
  assert.equal(cellOf(res.capabilities, 'mcp', 'pi-mcp', 'pi').enabled, true);
  res = await env.service.toggleCapability({ kind: 'mcp', variantId: dshMcpId, engine: 'opencode', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(res.policy.revision, 9);
  assert.equal(res.policy.engines.opencode.mcp[dshMcpId], false);
  assert.equal(cellOf(res.capabilities, 'mcp', 'dsh-mcp', 'opencode').supported, true);
  assert.equal(cellOf(res.capabilities, 'mcp', 'dsh-mcp', 'opencode').controllable, true);
  assert.equal(cellOf(res.capabilities, 'mcp', 'dsh-mcp', 'claude-code').enabled, true);

  // Persistence through a fresh service instance and through GET.
  const fresh = env.newService();
  caps = await fresh.getCapabilities();
  assert.equal(caps.policy.revision, 9);
  assert.equal(caps.policy.engines.codex.skills[dshId], false);
  assert.equal(caps.policy.engines.antigravity.skills[claudeId], true);
  assert.equal(caps.policy.engines['claude-code'].mcp[claudeMcpId], false);
  assert.equal(caps.policy.engines.pi.mcp[piMcpId], true);
  assert.equal(caps.policy.engines.opencode.mcp[dshMcpId], false);
  assert.deepEqual(await readJson(policyFile), caps.policy);
  catalog = await readJson(catalogFile);
  assert.equal(catalog.revision, 9);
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
  for (const variant of catalog.mcp) {
    if (variant.id === claudeMcpId) assert.equal(variant.engines['claude-code'].enabled, false);
    if (variant.id === piMcpId) assert.equal(variant.engines.pi.enabled, true);
    if (variant.id === dshMcpId) {
      assert.equal(variant.engines.opencode.enabled, false);
      assert.equal(variant.engines['claude-code'].enabled, true);
    }
  }
  // Only differing cells are stored.
  assert.deepEqual(Object.keys(caps.policy.engines).sort(), ['antigravity', 'claude-code', 'codex', 'opencode', 'pi']);
  assert.deepEqual(caps.policy.engines['claude-code'], { mcp: { [claudeMcpId]: false } });
  assert.deepEqual(caps.policy.engines.opencode, { mcp: { [dshMcpId]: false } });
  assert.deepEqual(caps.policy.engines.antigravity, { skills: { [claudeId]: true } });
  assert.deepEqual(caps.policy.engines.codex, { skills: { [dshId]: false } });
  assert.deepEqual(caps.policy.engines.pi, { mcp: { [piMcpId]: true } });
});

test('policy: invalid or uncontrollable toggles fail without changing policy or revision', async (t) => {
  const env = await setup(t);
  const { roots, state } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-skill', { description: 'Claude skill' });
  await writeBundle(path.join(roots.antigravity, 'skills'), 'agy-skill', { description: 'Antigravity native skill' });
  await writeBundle(path.join(roots.codex, 'skills', '.system'), 'codex-builtin', { description: 'Codex builtin skill' });
  await writeBundle(path.join(roots['grok-build'], 'bundled', 'skills'), 'grok-builtin', { description: 'Grok builtin skill' });
  await writeFileDeep(path.join(roots['claude-code'], '.claude.json'), JSON.stringify({ mcpServers: { 'claude-mcp': { command: 'node', args: ['c.js'] } } }));
  await writeFileDeep(path.join(roots['grok-build'], 'config.toml'), ['[mcp_servers.grok-mcp]', 'command = "grok"', 'args = []', ''].join('\n'));
  state.skills.push({ name: 'dsh-builtin', description: 'DSH builtin', kind: 'virtual', source: 'bundled', origin: 'bundled', valid: true, path: null });
  env.mcpRows.push({ serverName: 'dsh-mcp', transport: 'stdio', command: 'node', args: ['dsh.js'] });

  const caps = await env.service.getCapabilities();
  const claudeSkill = variantOf(caps, 'skills', 'claude-skill');
  const agySkill = variantOf(caps, 'skills', 'agy-skill');
  const codexBuiltin = variantOf(caps, 'skills', 'codex-builtin');
  const grokBuiltin = variantOf(caps, 'skills', 'grok-builtin');
  const dshBuiltin = variantOf(caps, 'skills', 'dsh-builtin');
  const claudeMcp = variantOf(caps, 'mcp', 'claude-mcp');
  const grokMcp = variantOf(caps, 'mcp', 'grok-mcp');
  const dshMcp = variantOf(caps, 'mcp', 'dsh-mcp');
  const svc = env.service;

  // Structural validation -> 400 invalid_request.
  for (const bad of [null, [], 'x', {}, { kind: 'skill' }, { kind: 'nope', variantId: claudeSkill.id, engine: 'codex', enabled: true }, { kind: 'skill', variantId: '', engine: 'codex', enabled: true }, { kind: 'skill', variantId: claudeSkill.id, engine: '', enabled: true }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex', enabled: 'true' }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex', enabled: 1 }, { kind: 'skill', variantId: claudeSkill.id, engine: 'codex' }, { kind: 'mcp', variantId: claudeMcp.id, engine: 'claude-code', enabled: null }]) {
    await expectError(svc.toggleCapability(bad), 400, 'invalid_request');
  }
  // Unknown variant / unknown engine -> 404 not_found.
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: 'sk_missing', engine: 'codex', enabled: true }), 404, 'not_found');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: claudeSkill.id, engine: 'not-an-engine', enabled: true }), 404, 'not_found');
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: claudeSkill.id, engine: 'codex', enabled: true }), 404, 'not_found');

  // Unsupported / non-controllable cells -> 400 not_controllable.
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: claudeSkill.id, engine: 'dsh', enabled: true }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: claudeMcp.id, engine: 'codex', enabled: true }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: claudeMcp.id, engine: 'dsh', enabled: true }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: agySkill.id, engine: 'antigravity', enabled: false }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: grokMcp.id, engine: 'grok-build', enabled: false }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'skill', variantId: grokBuiltin.id, engine: 'grok-build', enabled: false }), 400, 'not_controllable');
  await expectError(svc.toggleCapability({ kind: 'mcp', variantId: grokMcp.id, engine: 'claude-code', enabled: true }), 400, 'not_controllable');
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
  res = await svc.toggleCapability({ kind: 'mcp', variantId: dshMcp.id, engine: 'antigravity', enabled: false });
  assert.equal(res.changed, true);
  assert.equal(cellOf(res.capabilities, 'mcp', 'dsh-mcp', 'antigravity').enabled, false);
  assert.equal(cellOf(res.capabilities, 'mcp', 'dsh-mcp', 'grok-build').enabled, true);
  assert.equal(res.policy.revision, 3);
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
    getDshMcp: async () => {
      throw new Error('mcp provider not ready');
    },
  });
  const { roots, storageDir } = env;
  await writeBundle(path.join(roots.pi, 'skills'), 'survivor', { description: 'Survivor skill' });
  await writeFileDeep(path.join(roots.pi, 'mcp.json'), JSON.stringify({ mcpServers: { 'survivor-mcp': { command: 'node', args: ['survivor.js'] } } }));

  await fsp.mkdir(path.join(storageDir, 'policy.json'), { recursive: true }); // storage path collision: policy.json is a directory
  await writeFileDeep(path.join(storageDir, 'catalog.json'), 'not json at all');

  // Unrelated corruption across engines.
  await writeFileDeep(path.join(roots['claude-code'], '.claude.json'), '{ this is not json');
  await writeFileDeep(path.join(roots.codex, 'config.toml'), '[mcp_servers.broken\ncommand = "x"\n');
  await writeFileDeep(path.join(roots['grok-build'], 'config.toml'), 'not = [valid toml\n[mcp_servers.bad]\ncommand = "x"\n');
  await writeFileDeep(path.join(roots['kimi-code'], 'mcp.json'), '[]');
  await writeFileDeep(path.join(roots.opencode, 'opencode.jsonc'), '// only a comment\n{');
  await writeFileDeep(path.join(roots['oh-my-pi'], 'mcp.json'), '{"mcpServers": {"wrong": 7}}');
  await writeFileDeep(path.join(roots['minimax-code'], 'config.yaml'), 'mcpServers:\n  broken:\n    command: [unclosed\n');
  await writeFileDeep(path.join(roots.antigravity, 'config', 'mcp_config.json'), '');
  await writeFileDeep(path.join(roots.zcode, 'mcp.json'), '{"mcpServers": {"nope": null}}');
  await writeFileDeep(path.join(roots['claude-code'], 'skills', 'not-a-skill', 'SKILL.md'), 'no frontmatter here');
  await fsp.mkdir(path.join(roots['claude-code'], 'skills', 'directory-skill', 'SKILL.md'), { recursive: true });
  await writeFileDeep(path.join(env.profileDir, 'cordis.patch.yml'), '- id: broken\n  config:\n    serverName: "unterminated\n');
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
  assert.equal(groupOf(caps, 'mcp', 'survivor-mcp').variants[0].engines.pi.supported, true);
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

test('mcp: falls back to the DSH profile cordis.patch.yml when the host provides no rows, and prefers host rows when present', async (t) => {
  const patch = [
    '- id: unrelated-plugin',
    '  name: dsh-other',
    '  config:',
    "    command: 'node'",
    "    args: [server.js]",
    '- id: context-mcp',
    '  config:',
    '    serverName: context-mcp',
    '    transport: stdio',
    "    command: 'node'",
    '    args:',
    "      - 'D:\\\\tools\\\\mcp.js'",
    "      - '--api-key'",
    "      - 'SECRET_PATCH_ARG'",
    '    env:',
    '      API_TOKEN: SECRET_PATCH_ENV',
    '  disabled: false',
    '- insert:',
    '    - id: inserted-mcp',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: inserted-http',
    '        transport: http',
    "        url: 'https://u:SECRET_PATCH_URL@example.test/mcp?x=SECRET_PATCH_QUERY'",
    '        headers:',
    "          Authorization: 'Bearer SECRET_PATCH_HEADER'",
    '',
  ].join('\n');
  const env = await setup(t);
  const patchFile = path.join(env.profileDir, 'cordis.patch.yml');
  await fsp.mkdir(env.profileDir, { recursive: true });
  await fsp.writeFile(patchFile, patch, 'utf8');

  const rows = parseDshProfilePatchMcp(patch);
  assert.equal(rows.some((row) => row.id === 'context-mcp' && row.config.serverName === 'context-mcp'), true);
  assert.equal(rows.some((row) => row.id === 'inserted-mcp' && row.config.serverName === 'inserted-http'), true);

  // Host returns no rows -> profile fallback.
  const caps = await env.service.getCapabilities();
  const contextMcp = variantOf(caps, 'mcp', 'context-mcp');
  assert.equal(contextMcp.origin, 'dsh');
  assert.equal(contextMcp.transport, 'stdio');
  assert.equal(contextMcp.bindings[0].path, patchFile);
  assert.equal(contextMcp.bindings[0].source, 'dsh-config');
  for (const engine of ENGINE_IDS) {
    assert.deepEqual(five(contextMcp.engines[engine]), { supported: true, controllable: true, baseline: true, enabled: true, overridden: false });
  }
  const inserted = variantOf(caps, 'mcp', 'inserted-http');
  assert.equal(inserted.origin, 'dsh');
  assert.equal(inserted.transport, 'http');
  assert.equal(groupOf(caps, 'mcp', 'unrelated-plugin'), undefined, 'non-MCP plugin rows are not treated as MCP servers');
  const text = JSON.stringify(caps);
  for (const secret of ['SECRET_PATCH_ARG', 'SECRET_PATCH_ENV', 'SECRET_PATCH_URL', 'SECRET_PATCH_QUERY', 'SECRET_PATCH_HEADER']) {
    assert.equal(text.includes(secret), false, `API leaked ${secret}`);
  }
  assert.equal((await fsp.readFile(path.join(env.storageDir, 'catalog.json'), 'utf8')).includes('SECRET_PATCH_ARG'), false);

  // Host rows take precedence over the profile fallback.
  const withHost = env.newService({
    getDshMcp: async () => [{ id: 'host-mcp', config: { serverName: 'host-only', transport: 'stdio', command: 'node', args: ['host.js'] } }],
  });
  const capsHost = await withHost.getCapabilities();
  assert.ok(groupOf(capsHost, 'mcp', 'host-only'));
  assert.equal(groupOf(capsHost, 'mcp', 'context-mcp'), undefined);
  assert.equal(groupOf(capsHost, 'mcp', 'inserted-http'), undefined);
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
  await writeFileDeep(path.join(env.AGY_CONFIG_DIR, 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { 'env-agy-mcp': { command: 'agy', args: ['mcp'] } } }));

  const service = new CapabilityService({ storageDir: path.join(dir, 'storage'), home, env, getDshState: async () => ({ skills: [] }) });
  const caps = await service.getCapabilities();
  assert.ok(groupOf(caps, 'skills', 'env-claude'));
  assert.ok(groupOf(caps, 'skills', 'env-opencode'));
  assert.ok(groupOf(caps, 'skills', 'env-minimax'));
  assert.equal(variantOf(caps, 'skills', 'env-opencode').engines.opencode.reason, 'native-discovery');
  assert.equal(variantOf(caps, 'skills', 'env-pi').engines.pi.baseline, false);
  const dshPi = variantOf(caps, 'skills', 'env-dsh-pi');
  assert.equal(dshPi.engines.pi.baseline, true);
  assert.equal(dshPi.bindings[0].source, 'dsh-pi');
  assert.equal(groupOf(caps, 'mcp', 'env-agy-mcp').variants[0].engines.antigravity.baseline, true);
  // Only Pi bindings exist on these skills: the other engines stay unsupported/disabled.
  assert.equal(variantOf(caps, 'skills', 'env-pi').engines['claude-code'].supported, true);

  // cc-switch agyConfigDir is used when no AGY env override exists.
  const switchHome = path.join(dir, 'switch-home');
  const agyRoot = path.join(dir, 'agy-profile', '.gemini');
  await writeFileDeep(path.join(switchHome, '.cc-switch', 'settings.json'), JSON.stringify({ agyConfigDir: path.join(agyRoot, 'config') }));
  await writeFileDeep(path.join(agyRoot, 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { 'switch-agy-mcp': { command: 'agy', args: ['serve'] } } }));
  await writeBundle(path.join(agyRoot, 'antigravity', 'builtin', 'skills'), 'switch-agy-builtin', { description: 'Builtin via cc-switch root' });
  assert.equal(resolveEngineRoot('antigravity', { env: {}, home: switchHome }), path.resolve(agyRoot));
  // Omit antigravity from engineRoots so the cc-switch setting is consulted.
  const rootsNoAgy = Object.fromEntries(EXTERNAL_ENGINES.filter((id) => id !== 'antigravity').map((id) => [id, null]));
  const switchService2 = new CapabilityService({ storageDir: path.join(dir, 'storage2'), home: switchHome, env: {}, engineRoots: rootsNoAgy, dshProfileDir: null, getDshState: async () => ({ skills: [] }) });
  const capsSwitch = await switchService2.getCapabilities();
  assert.equal(variantOf(capsSwitch, 'mcp', 'switch-agy-mcp').engines.antigravity.baseline, true);
  assert.equal(variantOf(capsSwitch, 'skills', 'switch-agy-builtin').engines.antigravity.controllable, false);

  // Explicit override wins, null/false disables scanning for that engine.
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: path.join(dir, 'override') }, env, home }), path.resolve(dir, 'override'));
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: null }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: false }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: '' }, env, home }), null);
  assert.equal(resolveEngineRoot('codex', { engineRoots: { codex: { root: '~/custom' } }, env, home }), path.resolve(home, 'custom'));
});

test('parsers: TOML/YAML/JSONC subsets, DSH patch rows, hashes and fingerprints', () => {
  // Hash: LF normalized, 16 hex characters.
  assert.equal(skillContentHash('a\r\nb\rc\n'), skillContentHash('a\nb\nc\n'));
  assert.equal(skillContentHash('x').length, 16);

  // Fingerprint: remote URLs ignore userinfo/query/fragment; stdio args ignore obvious secret values.
  const fpRemote = (url) => mcpFingerprint({ transport: 'http', command: '', args: [], url });
  assert.equal(fpRemote('https://user:pass@host.example/a/b?token=one#x'), fpRemote('https://other@host.example/a/b?token=two'));
  assert.notEqual(fpRemote('https://host.example/a/b'), fpRemote('https://host.example/a/c'));
  const fpStdio = (args) => mcpFingerprint({ transport: 'stdio', command: 'node', args, url: '' });
  assert.equal(fpStdio(['srv.js', '--token=AAA']), fpStdio(['srv.js', '--token=BBB']));
  assert.equal(fpStdio(['srv.js', '--api-key', 'AAA']), fpStdio(['srv.js', '--api-key', 'BBB']));
  assert.notEqual(fpStdio(['srv.js', '--token=AAA']), fpStdio(['other.js', '--token=AAA']));
  assert.notEqual(fpStdio(['srv.js', '--token=AAA']), fpStdio(['srv.js', '--other=AAA']));
  assert.notEqual(mcpFingerprint({ transport: 'stdio', command: 'node', args: [], url: '' }), mcpFingerprint({ transport: 'sse', command: '', args: [], url: 'https://host.example/a' }));

  // TOML: quoted/dotted table names, multiline arrays, comments, enabled, nested env tables ignored.
  const toml = [
    '[mcp_servers."my.server"]',
    "command = 'node'",
    'args = [',
    '  "a.js", # comment',
    '  "--flag"',
    ']',
    'enabled = false',
    '[mcp_servers."my.server".env]',
    'SECRET = "do-not-use-as-command"',
    '[mcp_servers.beta]',
    'command = "bun"',
    'args = ["x"]',
    '',
  ].join('\n');
  const parsedToml = parseTomlMcp(toml);
  assert.deepEqual(parsedToml.map((entry) => entry.name), ['my.server', 'beta']);
  assert.equal(parsedToml[0].command, 'node');
  assert.deepEqual(parsedToml[0].args, ['a.js', '--flag']);
  assert.equal(parsedToml[0].enabled, false);
  assert.equal(parsedToml[0].SECRET, undefined);
  assert.deepEqual(parsedToml[1].args, ['x']);

  // YAML block subset: list args, nested env ignored, inline args, quoted values.
  const yaml = [
    'logLevel: info',
    'mcpServers:',
    '  mini:',
    '    command: node',
    '    args:',
    '      - one.js',
    '      - "--two"',
    '    env:',
    '      TOKEN: hidden',
    '  inline:',
    '    command: "uvx"',
    '    args: ["run", "pkg"]',
    '    enabled: false',
    '  remote:',
    '    type: sse',
    '    url: https://example.test/sse?token=hidden',
    '',
  ].join('\n');
  const parsedYaml = parseYamlMcp(yaml);
  assert.deepEqual(parsedYaml.map((entry) => entry.name), ['mini', 'inline', 'remote']);
  assert.deepEqual(parsedYaml[0].args, ['one.js', '--two']);
  assert.equal(parsedYaml[0].command, 'node');
  assert.equal(parsedYaml[0].TOKEN, undefined);
  assert.deepEqual(parsedYaml[1].args, ['run', 'pkg']);
  assert.equal(parsedYaml[1].enabled, false);
  assert.equal(parsedYaml[2].type, 'sse');

  // JSONC: comments, trailing commas and strings that contain comment-like text.
  const parsedJson = parseJsonLoose('{\n // c\n "mcp": { "a": { "url": "https://x.test/a//b#c" }, },\n /* d */\n}');
  assert.equal(parsedJson.mcp.a.url, 'https://x.test/a//b#c');
});

// ---------------------------------------------------------------- HTTP

test('http: capabilities routes reuse owner, same-origin, content-type and error handling', async (t) => {
  const env = await setup(t);
  const { roots } = env;
  await writeBundle(path.join(roots['claude-code'], 'skills'), 'claude-http-skill', { description: 'HTTP skill' });
  await writeBundle(path.join(roots.codex, 'skills', '.system'), 'codex-http-builtin', { description: 'Builtin' });
  await writeBundle(path.join(roots.antigravity, 'skills'), 'agy-http-skill', { description: 'Native ACP skill' });
  await writeFileDeep(path.join(roots['claude-code'], '.claude.json'), JSON.stringify({ mcpServers: { 'claude-http-mcp': { command: 'node', args: ['http.js'] } } }));
  env.mcpRows.push({ serverName: 'dsh-http-mcp', transport: 'stdio', command: 'node', args: ['dsh-http.js'] });

  const initial = await env.service.getCapabilities();
  const claudeSkillId = variantOf(initial, 'skills', 'claude-http-skill').id;
  const builtinId = variantOf(initial, 'skills', 'codex-http-builtin').id;
  const agyId = variantOf(initial, 'skills', 'agy-http-skill').id;
  const claudeMcpId = variantOf(initial, 'mcp', 'claude-http-mcp').id;
  const dshMcpId = variantOf(initial, 'mcp', 'dsh-http-mcp').id;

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
  assert.deepEqual(Object.keys(r.json).sort(), ['engines', 'generatedAt', 'mcp', 'ok', 'policy', 'skills', 'storageDir', 'summary']);
  assert.equal(r.json.policy.revision, 0);
  assert.equal(r.json.engines.length, 11);
  for (const group of r.json.skills) {
    assert.equal(typeof group.conflict, 'boolean');
    assert.ok(Array.isArray(group.variants));
  }
  for (const group of r.json.mcp) assert.ok(Array.isArray(group.variants));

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
    { kind: 'mcp', variantId: claudeMcpId, engine: 'codex', enabled: true },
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
  assert.deepEqual(Object.keys(r.json.capabilities).sort(), ['engines', 'generatedAt', 'mcp', 'policy', 'skills', 'storageDir', 'summary']);
  const updated = r.json.capabilities.skills.find((group) => group.variants.some((variant) => variant.id === claudeSkillId)).variants.find((variant) => variant.id === claudeSkillId);
  assert.equal(updated.engines.codex.enabled, true);
  assert.equal(updated.engines.codex.overridden, true);
  assert.deepEqual(await readJson(path.join(env.storageDir, 'policy.json')), r.json.policy);
  r = await httpRequest(base, { path: capsUrl });
  assert.equal(r.status, 200);
  assert.equal(r.json.policy.revision, 1);
  assert.equal(r.json.policy.engines.codex.skills[claudeSkillId], true);

  // DSH-origin MCP for an ACP engine is accepted over HTTP.
  r = await httpRequest(base, { method: 'POST', path: toggleUrl, headers: jsonPost(), body: JSON.stringify({ kind: 'mcp', variantId: dshMcpId, engine: 'grok-build', enabled: false }) });
  assert.equal(r.status, 200);
  assert.equal(r.json.policy.revision, 2);
  assert.equal(r.json.policy.engines['grok-build'].mcp[dshMcpId], false);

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
  assert.equal(groupOf(r.json, 'mcp', 'anything'), undefined);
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
