// Skill and MCP capability control plane.
// Scans local sources, resolves per-engine cells and persists sparse overrides in
// <storageDir>/policy.json plus the secret-free <storageDir>/catalog.json snapshot.
import { promises as fsp } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { SkillConsoleError } from './service.js';
import {
  ENGINES,
  ENGINE_IDS,
  ENGINE_BY_ID,
  collectAllSources,
  sha256Hex,
} from './capability-sources.js';

export { ENGINES, ENGINE_IDS, ENGINE_BY_ID };

/**
 * Central per-engine control policy.
 * - externalSkills: whether external-origin file skills can be exposed to the engine.
 * - nativeSkills: whether the engine's own native skill bindings are visible.
 * - nativeMcp: whether the engine's own native MCP config is visible (owner only).
 * - nativeUncontrollable: native discovery cannot be isolated for these adapters, so the
 *   owning cell stays visible but cannot be toggled (ACP engines).
 */
export const ENGINE_CONTROL = Object.freeze({
  dsh: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: false, externalSkills: false }),
  'claude-code': Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: false, externalSkills: true }),
  codex: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: false, externalSkills: true }),
  pi: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: false, externalSkills: true }),
  antigravity: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  'grok-build': Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  opencode: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  'kimi-code': Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  zcode: Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  'oh-my-pi': Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
  'minimax-code': Object.freeze({ nativeSkills: true, nativeMcp: true, nativeUncontrollable: true, externalSkills: true }),
});

const ENGINE_ORDER = new Map(ENGINE_IDS.map((id, index) => [id, index]));

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cmpStr(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normKey(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function cloneEngines() {
  return ENGINES.map((engine) => ({ id: engine.id, name: engine.name, kind: engine.kind }));
}

function emptyPolicy() {
  return { schemaVersion: 1, revision: 0, updatedAt: null, engines: {} };
}

/** Canonical sparse view: known engines/kinds only, booleans only, sorted keys. */
function clonePolicy(policy) {
  const source = isPlainObject(policy) ? policy : {};
  const out = {
    schemaVersion: 1,
    revision: Number.isInteger(source.revision) && source.revision >= 0 ? source.revision : 0,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
    engines: {},
  };
  const engines = isPlainObject(source.engines) ? source.engines : {};
  for (const engine of ENGINE_IDS) {
    const entry = engines[engine];
    if (!isPlainObject(entry)) continue;
    const target = {};
    for (const storeKey of ['skills', 'mcp']) {
      const map = entry[storeKey];
      if (!isPlainObject(map)) continue;
      const keys = Object.keys(map)
        .filter((key) => typeof map[key] === 'boolean' && !['__proto__', 'constructor', 'prototype'].includes(key))
        .sort(cmpStr);
      if (keys.length === 0) continue;
      target[storeKey] = {};
      for (const key of keys) target[storeKey][key] = map[key];
    }
    if (Object.keys(target).length > 0) out.engines[engine] = target;
  }
  return out;
}

function sortItems(items) {
  return [...items].sort((a, b) => {
    const ao = ENGINE_ORDER.get(a.engine) ?? 99;
    const bo = ENGINE_ORDER.get(b.engine) ?? 99;
    if (ao !== bo) return ao - bo;
    return (
      cmpStr(String(a.path || ''), String(b.path || '')) ||
      cmpStr(String(a.source || ''), String(b.source || '')) ||
      cmpStr(String(a.label || ''), String(b.label || '')) ||
      cmpStr(String(a.name || ''), String(b.name || ''))
    );
  });
}

function publicBinding(item) {
  const binding = {
    engine: item.engine,
    source: item.source,
    label: item.label,
    origin: item.origin,
  };
  if (typeof item.path === 'string' && item.path !== '') binding.path = item.path;
  return binding;
}

function uniqueId(base, used, suffixFactory) {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = suffixFactory(attempt);
    const candidate = `${base}_${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  let n = 2;
  while (used.has(`${base}_${n}`)) n++;
  const candidate = `${base}_${n}`;
  used.add(candidate);
  return candidate;
}

function resolveCells(kind, variantId, maps, policy) {
  const storeKey = kind === 'skill' ? 'skills' : 'mcp';
  const overrideMap = policy && isPlainObject(policy.engines) ? policy.engines : {};
  const cells = {};
  for (const engine of ENGINE_IDS) {
    const supported = maps.supported[engine] === true;
    const controllable = supported && maps.controllable[engine] === true;
    const baseline = supported && maps.baseline[engine] === true;
    const rawOverride =
      controllable && overrideMap[engine] && isPlainObject(overrideMap[engine][storeKey])
        ? overrideMap[engine][storeKey][variantId]
        : undefined;
    const overridden = controllable && typeof rawOverride === 'boolean';
    const enabled = controllable ? (overridden ? rawOverride : baseline) : baseline;
    const cell = { supported, controllable, baseline, enabled, overridden };
    if (!supported) cell.reason = 'unsupported';
    else if (!controllable) cell.reason = maps.uncontrollableReason?.[engine] || 'not_controllable';
    cells[engine] = cell;
  }
  return cells;
}

// ---------------------------------------------------------------- skills model

function buildSkillModel(rawSkills, policy) {
  const items = [];
  const seen = new Set();
  for (const item of Array.isArray(rawSkills) ? rawSkills : []) {
    if (!isPlainObject(item)) continue;
    if (typeof item.name !== 'string' || item.name.trim() === '') continue;
    if (typeof item.hash !== 'string' || item.hash === '') continue;
    if (item.engine === 'dsh') {
      const key = ['dsh', item.engine, item.name.toLowerCase(), item.hash, item.source || '', item.path ? normKey(item.path) : ''].join('\0');
      if (seen.has(key)) continue;
      seen.add(key);
    } else if (item.path) {
      const key = ['ext', item.engine, normKey(item.path)].join('\0');
      if (seen.has(key)) continue;
      seen.add(key);
    }
    items.push(item);
  }

  const groupMap = new Map();
  for (const item of items) {
    const lname = item.name.toLowerCase();
    let group = groupMap.get(lname);
    if (!group) groupMap.set(lname, (group = { lname, items: [] }));
    group.items.push(item);
  }

  const groups = [];
  const flatVariants = [];
  const internal = new Map();
  const usedIds = new Set();

  for (const group of [...groupMap.values()].sort((a, b) => cmpStr(a.lname, b.lname))) {
    const byHash = new Map();
    for (const item of group.items) {
      let entry = byHash.get(item.hash);
      if (!entry) byHash.set(item.hash, (entry = { hash: item.hash, items: [] }));
      entry.items.push(item);
    }
    const entries = [...byHash.values()].sort((a, b) => {
      const ad = a.items.some((item) => item.origin === 'dsh') ? 0 : 1;
      const bd = b.items.some((item) => item.origin === 'dsh') ? 0 : 1;
      return ad - bd || cmpStr(a.hash, b.hash);
    });

    const variants = [];
    for (const entry of entries) {
      const sorted = sortItems(entry.items);
      const dshItems = sorted.filter((item) => item.origin === 'dsh');
      const origin = dshItems.length > 0 ? 'dsh' : 'external';
      const name = (dshItems[0] || sorted[0]).name;
      const description =
        (sorted.find((item) => item.origin === 'dsh' && item.description) || sorted.find((item) => item.description))?.description || '';
      const valid = origin === 'dsh' ? dshItems.every((item) => item.valid !== false) : sorted.every((item) => item.valid === true);
      const pathItem = dshItems.find((item) => typeof item.path === 'string' && item.path !== '' && item.virtual !== true) || sorted.find((item) => typeof item.path === 'string' && item.path !== '');
      const fileBacked = sorted.some((item) => item.virtual !== true && typeof item.path === 'string' && item.path !== '');
      const virtual = !fileBacked;
      const primaryPath = pathItem ? pathItem.path : null;

      const baseline = {};
      const controllable = {};
      const supported = {};
      const uncontrollableReason = {};
      for (const engine of ENGINE_IDS) {
        const control = ENGINE_CONTROL[engine];
        const local = sorted.filter((item) => item.engine === engine);
        if (origin === 'dsh') {
          supported[engine] = true;
          // DSH-owned skills are filtered by the Host guard and the unified instructions, so bundled
          // and virtual entries are real switches too; only invalid definitions stay read-only.
          controllable[engine] = valid;
          baseline[engine] = true;
          if (!controllable[engine]) uncontrollableReason[engine] = 'not_controllable';
          continue;
        }
        supported[engine] = control.externalSkills === true;
        if (!supported[engine]) {
          controllable[engine] = false;
          baseline[engine] = false;
          continue;
        }
        baseline[engine] = local.some((item) => item.defaultEnabled === true);
        if (local.length > 0 && control.nativeUncontrollable) {
          controllable[engine] = false;
          uncontrollableReason[engine] = 'native-discovery';
        } else {
          controllable[engine] = valid;
          if (!controllable[engine]) uncontrollableReason[engine] = 'not_controllable';
        }
      }

      let id;
      if (origin === 'dsh') {
        const nameHash = sha256Hex(group.lname).slice(0, 16);
        id = uniqueId(`sk_dsh_${nameHash}`, usedIds, (attempt) => `${entry.hash.slice(0, 8)}${attempt > 0 ? `_${attempt + 1}` : ''}`);
      } else {
        id = uniqueId(`sk_${entry.hash}`, usedIds, (attempt) => `${sha256Hex(group.lname).slice(0, 8)}${attempt > 0 ? `_${attempt + 1}` : ''}`);
      }

      const maps = { supported, controllable, baseline, uncontrollableReason };
      const cells = resolveCells('skill', id, maps, policy);
      const variant = {
        id,
        name,
        description,
        hash: entry.hash,
        origin,
        valid,
        injectable: fileBacked,
        virtual,
        bindings: sorted.map(publicBinding),
        engines: cells,
      };
      if (primaryPath) variant.path = primaryPath;
      variants.push(variant);
      flatVariants.push(variant);
      internal.set(id, { kind: 'skill', id, name, baseline, cells });
    }

    const description =
      (variants.find((variant) => variant.valid && variant.description) || variants.find((variant) => variant.description))?.description || '';
    groups.push({
      id: `skill:${group.lname}`,
      name: variants[0]?.name || group.lname,
      description,
      conflict: variants.length > 1,
      duplicateCount: variants.reduce((sum, variant) => sum + variant.bindings.length, 0),
      variants,
    });
  }

  return { groups, flatVariants, internal };
}

// ---------------------------------------------------------------- MCP model

function buildMcpModel(rawMcp, policy) {
  const items = [];
  const seen = new Set();
  for (const item of Array.isArray(rawMcp) ? rawMcp : []) {
    if (!isPlainObject(item)) continue;
    if (typeof item.name !== 'string' || item.name.trim() === '') continue;
    if (typeof item.fingerprint !== 'string' || item.fingerprint === '') continue;
    const key = [item.engine, item.source || '', item.label || '', item.path || '', item.name.toLowerCase(), item.fingerprint].join('\0');
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }

  const groupMap = new Map();
  for (const item of items) {
    const lname = item.name.toLowerCase();
    let group = groupMap.get(lname);
    if (!group) groupMap.set(lname, (group = { lname, items: [] }));
    group.items.push(item);
  }

  const groups = [];
  const flatVariants = [];
  const internal = new Map();
  const usedIds = new Set();

  for (const group of [...groupMap.values()].sort((a, b) => cmpStr(a.lname, b.lname))) {
    const byFp = new Map();
    for (const item of group.items) {
      let entry = byFp.get(item.fingerprint);
      if (!entry) byFp.set(item.fingerprint, (entry = { fingerprint: item.fingerprint, items: [] }));
      entry.items.push(item);
    }
    const entries = [...byFp.values()].sort((a, b) => {
      const ad = a.items.some((item) => item.origin === 'dsh') ? 0 : 1;
      const bd = b.items.some((item) => item.origin === 'dsh') ? 0 : 1;
      return ad - bd || cmpStr(a.fingerprint, b.fingerprint);
    });

    const variants = [];
    for (const entry of entries) {
      const sorted = sortItems(entry.items);
      const dshItems = sorted.filter((item) => item.origin === 'dsh');
      const origin = dshItems.length > 0 ? 'dsh' : 'external';
      const name = (dshItems[0] || sorted[0]).name;
      const transport = (dshItems[0] || sorted[0]).transport || 'unknown';
      const baseline = {};
      const controllable = {};
      const supported = {};
      const uncontrollableReason = {};
      for (const engine of ENGINE_IDS) {
        const control = ENGINE_CONTROL[engine];
        if (origin === 'dsh') {
          supported[engine] = true;
          // DSH MCP tools are filtered by the loopback bridge (and by the Host guard for native
          // sessions), independent of whether the config row came from a bundle.
          controllable[engine] = true;
          baseline[engine] = true;
          if (!controllable[engine]) uncontrollableReason[engine] = 'not_controllable';
          continue;
        }
        const local = sorted.filter((item) => item.engine === engine);
        supported[engine] = local.length > 0 && control.nativeMcp === true;
        if (!supported[engine]) {
          controllable[engine] = false;
          baseline[engine] = false;
          continue;
        }
        baseline[engine] = local.some((item) => item.defaultEnabled === true);
        if (control.nativeUncontrollable) {
          controllable[engine] = false;
          uncontrollableReason[engine] = 'native-discovery';
        } else {
          controllable[engine] = true;
        }
      }

      const id = uniqueId(`mc_${entry.fingerprint}`, usedIds, (attempt) => `${sha256Hex(group.lname).slice(0, 8)}${attempt > 0 ? `_${attempt + 1}` : ''}`);
      const maps = { supported, controllable, baseline, uncontrollableReason };
      const cells = resolveCells('mcp', id, maps, policy);
      const variant = {
        id,
        name,
        transport,
        fingerprint: entry.fingerprint,
        origin,
        bindings: sorted.map(publicBinding),
        engines: cells,
      };
      variants.push(variant);
      flatVariants.push(variant);
      internal.set(id, { kind: 'mcp', id, name, baseline, cells });
    }

    groups.push({
      id: `mcp:${group.lname}`,
      name: variants[0]?.name || group.lname,
      conflict: variants.length > 1,
      duplicateCount: variants.reduce((sum, variant) => sum + variant.bindings.length, 0),
      variants,
    });
  }

  return { groups, flatVariants, internal };
}

// ---------------------------------------------------------------- summary / model

function buildSummary(skillGroups, mcpGroups) {
  const summarize = (groups) => {
    let variants = 0;
    let conflicts = 0;
    let enabled = 0;
    let controllable = 0;
    for (const group of groups) {
      if (group.conflict) conflicts++;
      for (const variant of group.variants) {
        variants++;
        for (const engine of ENGINE_IDS) {
          const cell = variant.engines[engine];
          if (cell.enabled) enabled++;
          if (cell.controllable) controllable++;
        }
      }
    }
    return { total: groups.length, variants, conflicts, enabled, controllable };
  };
  const engines = {};
  for (const engine of ENGINE_IDS) {
    const counts = (groups) => {
      let supported = 0;
      let controllable = 0;
      let enabled = 0;
      for (const group of groups) {
        for (const variant of group.variants) {
          const cell = variant.engines[engine];
          if (cell.supported) supported++;
          if (cell.controllable) controllable++;
          if (cell.enabled) enabled++;
        }
      }
      return { supported, controllable, enabled };
    };
    engines[engine] = { skills: counts(skillGroups), mcp: counts(mcpGroups) };
  }
  return { skills: summarize(skillGroups), mcp: summarize(mcpGroups), engines };
}

function buildModel(collected, policy) {
  const skills = buildSkillModel(collected?.skills, policy);
  const mcp = buildMcpModel(collected?.mcp, policy);
  const summary = buildSummary(skills.groups, mcp.groups);
  const internal = new Map();
  for (const [id, entry] of skills.internal) internal.set(`skill:${id}`, entry);
  for (const [id, entry] of mcp.internal) internal.set(`mcp:${id}`, entry);
  return {
    skillGroups: skills.groups,
    mcpGroups: mcp.groups,
    skillVariants: skills.flatVariants,
    mcpVariants: mcp.flatVariants,
    internal,
    summary,
  };
}

function buildCatalog(model, policy, generatedAt) {
  return {
    schemaVersion: 1,
    revision: policy.revision,
    generatedAt,
    updatedAt: generatedAt,
    engines: cloneEngines(),
    skills: model.skillVariants,
    mcp: model.mcpVariants,
    summary: model.summary,
  };
}

function catalogResponse(model, policy, generatedAt, storageDir) {
  return {
    generatedAt,
    storageDir,
    engines: cloneEngines(),
    skills: model.skillGroups,
    mcp: model.mcpGroups,
    policy: clonePolicy(policy),
    summary: model.summary,
  };
}

// ---------------------------------------------------------------- service

async function renameWithRetry(from, to, attempts = 8) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await fsp.rename(from, to);
      return;
    } catch (err) {
      last = err;
      if (!err || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code) || attempt === attempts - 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
    }
  }
  throw last;
}

function validateToggleInput(input) {
  if (!isPlainObject(input)) throw new SkillConsoleError(400, 'invalid_request', 'Request body must be a JSON object');
  if (input.kind !== 'skill' && input.kind !== 'mcp') {
    throw new SkillConsoleError(400, 'invalid_request', '"kind" must be "skill" or "mcp"');
  }
  if (typeof input.variantId !== 'string' || input.variantId.trim() === '') {
    throw new SkillConsoleError(400, 'invalid_request', '"variantId" is required');
  }
  if (typeof input.engine !== 'string' || input.engine.trim() === '') {
    throw new SkillConsoleError(400, 'invalid_request', '"engine" is required');
  }
  if (typeof input.enabled !== 'boolean') {
    throw new SkillConsoleError(400, 'invalid_request', '"enabled" must be a boolean');
  }
  return { kind: input.kind, variantId: input.variantId, engine: input.engine, enabled: input.enabled };
}

export class CapabilityService {
  constructor(options = {}) {
    const opts = isPlainObject(options) ? options : {};
    this.env = isPlainObject(opts.env) ? opts.env : process.env;
    this.home = typeof opts.home === 'string' && opts.home.trim() !== '' ? path.resolve(opts.home) : homedir();
    this.dshHome =
      typeof opts.dshHome === 'string' && opts.dshHome.trim() !== ''
        ? path.resolve(opts.dshHome)
        : typeof this.env.DSH_HOME === 'string' && this.env.DSH_HOME.trim() !== ''
          ? path.resolve(this.env.DSH_HOME)
          : path.join(this.home, '.dsh');
    this.storageDir =
      typeof opts.storageDir === 'string' && opts.storageDir.trim() !== ''
        ? path.resolve(opts.storageDir)
        : path.join(this.dshHome, 'storages', 'dsh-skills-console');
    this.engineRoots = isPlainObject(opts.engineRoots) ? opts.engineRoots : null;
    if (Object.prototype.hasOwnProperty.call(opts, 'dshProfileDir')) {
      this.dshProfileDir = typeof opts.dshProfileDir === 'string' && opts.dshProfileDir.trim() !== '' ? path.resolve(opts.dshProfileDir) : null;
    } else if (this.engineRoots && Object.prototype.hasOwnProperty.call(this.engineRoots, 'pi')) {
      // An explicit engineRoots.pi override isolates tests from the machine's DSH profile.
      this.dshProfileDir = null;
    } else if (typeof this.env.DSH_PROFILE_DIR === 'string' && this.env.DSH_PROFILE_DIR.trim() !== '') {
      this.dshProfileDir = path.resolve(this.env.DSH_PROFILE_DIR);
    } else {
      this.dshProfileDir = null;
    }
    this.getDshState = typeof opts.getDshState === 'function' ? opts.getDshState : null;
    this.getDshMcp = typeof opts.getDshMcp === 'function' ? opts.getDshMcp : null;
    this.logger = opts.logger || null;
    this._now = typeof opts.now === 'function' ? opts.now : () => new Date();
    this._queue = Promise.resolve();
  }

  // ---------------------------------------------------------------- plumbing

  _enqueue(fn) {
    const run = this._queue.then(fn);
    this._queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  _nowIso() {
    try {
      const value = this._now();
      const date = value instanceof Date ? value : new Date(value);
      if (!Number.isNaN(date.getTime())) return date.toISOString();
    } catch {
      /* fall through */
    }
    return new Date().toISOString();
  }

  _policyPath() {
    return path.join(this.storageDir, 'policy.json');
  }

  _catalogPath() {
    return path.join(this.storageDir, 'catalog.json');
  }

  async _readPolicy() {
    let text;
    try {
      text = await fsp.readFile(this._policyPath(), 'utf8');
    } catch {
      return emptyPolicy();
    }
    try {
      return clonePolicy(JSON.parse(text));
    } catch {
      return emptyPolicy();
    }
  }

  async _writeJsonAtomic(fileName, value) {
    const target = path.join(this.storageDir, fileName);
    const temp = path.join(this.storageDir, `.${fileName}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
    try {
      await fsp.mkdir(this.storageDir, { recursive: true });
      await fsp.writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8');
      await renameWithRetry(temp, target);
    } catch (err) {
      try {
        await fsp.unlink(temp);
      } catch {
        /* temp may not exist */
      }
      throw new SkillConsoleError(500, 'storage_error', `Cannot write ${fileName} to ${this.storageDir}`, { cause: err });
    }
  }

  async _collect() {
    return collectAllSources({
      getDshState: this.getDshState,
      getDshMcp: this.getDshMcp,
      engineRoots: this.engineRoots,
      env: this.env,
      home: this.home,
      dshProfileDir: this.dshProfileDir,
    });
  }

  // ---------------------------------------------------------------- public API

  /** GET /capabilities: scan, resolve, persist catalog.json and return the grouped view. */
  async getCapabilities() {
    return this._enqueue(async () => {
      const generatedAt = this._nowIso();
      const policy = await this._readPolicy();
      const collected = await this._collect();
      const model = buildModel(collected, policy);
      await this._writeJsonAtomic('catalog.json', buildCatalog(model, policy, generatedAt));
      return catalogResponse(model, policy, generatedAt, this.storageDir);
    });
  }

  /** POST /capabilities/toggle: validate, update sparse overrides, persist policy + catalog. */
  async toggleCapability(input) {
    return this._enqueue(() => this._toggleLocked(input));
  }

  async toggle(input) {
    return this.toggleCapability(input);
  }

  async _toggleLocked(input) {
    const params = validateToggleInput(input);
    if (!ENGINE_IDS.includes(params.engine)) {
      throw new SkillConsoleError(404, 'not_found', `Unknown engine: ${params.engine}`);
    }
    const generatedAt = this._nowIso();
    const policy = await this._readPolicy();
    const collected = await this._collect();
    const model = buildModel(collected, policy);
    const entry = model.internal.get(`${params.kind}:${params.variantId}`);
    if (!entry) {
      throw new SkillConsoleError(404, 'not_found', `Unknown ${params.kind} variant: ${params.variantId}`);
    }
    const cell = entry.cells[params.engine];
    if (!cell || !cell.supported) {
      throw new SkillConsoleError(400, 'not_controllable', `Engine "${params.engine}" does not support this ${params.kind}`);
    }
    if (!cell.controllable) {
      throw new SkillConsoleError(400, 'not_controllable', `This ${params.kind} cannot be toggled for engine "${params.engine}"`);
    }

    const storeKey = params.kind === 'skill' ? 'skills' : 'mcp';
    const before = clonePolicy(policy);
    const next = clonePolicy(policy);
    const baseline = entry.baseline[params.engine] === true;
    if (params.enabled === baseline) {
      const bucket = next.engines[params.engine]?.[storeKey];
      if (bucket) {
        delete bucket[params.variantId];
        if (Object.keys(bucket).length === 0) delete next.engines[params.engine][storeKey];
        if (Object.keys(next.engines[params.engine]).length === 0) delete next.engines[params.engine];
      }
    } else {
      if (!next.engines[params.engine]) next.engines[params.engine] = {};
      if (!next.engines[params.engine][storeKey]) next.engines[params.engine][storeKey] = {};
      next.engines[params.engine][storeKey][params.variantId] = params.enabled;
    }
    const changed = JSON.stringify(before) !== JSON.stringify(next);
    let activePolicy = before;
    if (changed) {
      next.revision = before.revision + 1;
      next.updatedAt = generatedAt;
      activePolicy = clonePolicy(next);
    }

    const nextModel = buildModel(collected, activePolicy);
    if (changed) await this._writeJsonAtomic('policy.json', activePolicy);
    await this._writeJsonAtomic('catalog.json', buildCatalog(nextModel, activePolicy, generatedAt));
    const capabilities = catalogResponse(nextModel, activePolicy, generatedAt, this.storageDir);
    return { changed, policy: clonePolicy(activePolicy), capabilities };
  }
}

export default CapabilityService;
