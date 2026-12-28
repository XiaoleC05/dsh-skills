// Capability discovery: engine roots and skill files.
// Only non-sensitive metadata leaves this module.
import { promises as fsp, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeNewlines, parseSkillDocument } from './frontmatter.js';

export const ENGINES = Object.freeze([
  { id: 'dsh', name: 'DeepSeek Harness', kind: 'native' },
  { id: 'claude-code', name: 'Claude Code', kind: 'external' },
  { id: 'codex', name: 'Codex', kind: 'external' },
  { id: 'pi', name: 'Pi', kind: 'external' },
  { id: 'antigravity', name: 'Antigravity', kind: 'external' },
  { id: 'grok-build', name: 'Grok Build', kind: 'external' },
  { id: 'opencode', name: 'OpenCode', kind: 'external' },
  { id: 'kimi-code', name: 'Kimi Code', kind: 'external' },
  { id: 'zcode', name: 'ZCode', kind: 'external' },
  { id: 'oh-my-pi', name: 'Oh My Pi', kind: 'external' },
  { id: 'minimax-code', name: 'MiniMax Code', kind: 'external' },
]);

export const ENGINE_IDS = ENGINES.map((engine) => engine.id);
export const ENGINE_BY_ID = new Map(ENGINES.map((engine) => [engine.id, engine]));

const MAX_SKILL_BYTES = 2 * 1024 * 1024;

// ---------------------------------------------------------------- hashing

export function sha256Hex(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** LF-normalized content hash, first 16 hex characters. */
export function skillContentHash(raw) {
  return sha256Hex(normalizeNewlines(raw)).slice(0, 16);
}

// ---------------------------------------------------------------- small utils

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return '';
}

function expandHome(value, home) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '~') return home;
  if (text.startsWith('~/') || text.startsWith('~\\')) return path.join(home, text.slice(2));
  return text;
}

function normKey(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function cmpStr(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function readTextFile(file, maxBytes) {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    return await fsp.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- roots

function readAgyConfigDir(home) {
  try {
    const raw = readFileSync(path.join(home, '.cc-switch', 'settings.json'), 'utf8');
    const json = JSON.parse(raw);
    return typeof json.agyConfigDir === 'string' ? json.agyConfigDir : '';
  } catch {
    return '';
  }
}

function normalizeAgyRoot(value, home) {
  let current = path.resolve(expandHome(value, home));
  for (let i = 0; i < 3; i++) {
    const base = path.basename(current).toLowerCase();
    if (base === 'antigravity-cli' || base === 'antigravity' || base === 'config') current = path.dirname(current);
    else break;
  }
  return current;
}

/** Resolve one engine's root directory (or null when disabled/missing). */
export function resolveEngineRoot(engineId, { engineRoots = null, env = process.env, home = homedir() } = {}) {
  if (engineRoots && typeof engineRoots === 'object' && Object.prototype.hasOwnProperty.call(engineRoots, engineId)) {
    const override = engineRoots[engineId];
    let raw = null;
    if (typeof override === 'string') raw = override;
    else if (override && typeof override === 'object' && typeof override.root === 'string') raw = override.root;
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    return path.resolve(expandHome(raw, home));
  }
  const e = env || {};
  switch (engineId) {
    case 'claude-code':
      return path.resolve(expandHome(firstString(e.CLAUDE_CONFIG_DIR) || path.join(home, '.claude'), home));
    case 'codex':
      return path.resolve(expandHome(firstString(e.CODEX_HOME) || path.join(home, '.codex'), home));
    case 'pi':
      return path.resolve(expandHome(firstString(e.PI_CODING_AGENT_DIR) || path.join(home, '.pi', 'agent'), home));
    case 'antigravity': {
      const explicit = firstString(e.AGY_CONFIG_DIR, e.ANTIGRAVITY_CONFIG_DIR, e.ANTIGRAVITY_HOME);
      if (explicit) return path.resolve(expandHome(explicit, home));
      const fromSwitch = readAgyConfigDir(home);
      if (fromSwitch) return normalizeAgyRoot(fromSwitch, home);
      return path.resolve(home, '.gemini', 'antigravity-cli');
    }
    case 'grok-build':
      return path.resolve(expandHome(firstString(e.GROK_HOME) || path.join(home, '.grok'), home));
    case 'opencode': {
      const xdg = firstString(e.XDG_CONFIG_HOME) || path.join(home, '.config');
      return path.resolve(expandHome(firstString(e.OPENCODE_CONFIG_DIR) || path.join(xdg, 'opencode'), home));
    }
    case 'kimi-code':
      return path.resolve(expandHome(firstString(e.KIMI_CODE_HOME) || path.join(home, '.kimi'), home));
    case 'zcode':
      return path.resolve(expandHome(firstString(e.ZCODE_HOME, e.ZCODE_CONFIG_DIR) || path.join(home, '.zcode'), home));
    case 'oh-my-pi':
      return path.resolve(expandHome(firstString(e.OMP_HOME, e.OMP_AGENT_DIR) || path.join(home, '.omp', 'agent'), home));
    case 'minimax-code':
      return path.resolve(expandHome(firstString(e.MINIMAX_HOME, e.MINIMAX_CODE_HOME) || path.join(home, '.minimax'), home));
    default:
      return null;
  }
}

// ---------------------------------------------------------------- engine specs

function engineSpecs(engineId, root, { dshProfileDir = null } = {}) {
  const engineName = ENGINE_BY_ID.get(engineId)?.name || engineId;
  const skillDirs = [];
  const seenSkills = new Set();
  const skill = (dir, opts = {}) => {
    const key = normKey(dir);
    if (seenSkills.has(key)) return;
    seenSkills.add(key);
    skillDirs.push({
      dir,
      source: opts.source || 'user',
      label: opts.label || `${engineName} · 用户技能`,
      defaultEnabled: opts.defaultEnabled !== false,
      builtin: opts.builtin === true,
    });
  };
  const builtinSkill = (dir, label) => skill(dir, { source: 'builtin', label: label || `${engineName} · 内置技能`, defaultEnabled: true, builtin: true });
  const rootBasename = path.basename(root).toLowerCase();
  const parent = path.dirname(root);

  switch (engineId) {
    case 'claude-code': {
      skill(path.join(root, 'skills'));
      break;
    }
    case 'codex': {
      skill(path.join(root, 'skills'));
      break;
    }
    case 'pi': {
      skill(path.join(root, 'skills'), { defaultEnabled: false });
      if (dshProfileDir) {
        skill(path.join(dshProfileDir, 'pi-agent', 'skills'), {
          source: 'dsh-pi',
          label: 'Pi · DSH 运行时技能',
          defaultEnabled: true,
        });
      }
      break;
    }
    case 'antigravity': {
      // The root may be a shared .gemini directory or one of its antigravity / antigravity-cli children.
      const isChild = rootBasename === 'antigravity-cli' || rootBasename === 'antigravity';
      const shared = isChild ? parent : root;
      for (const dir of [
        path.join(root, 'skills'),
        path.join(shared, 'skills'),
        path.join(shared, 'antigravity', 'skills'),
        path.join(shared, 'antigravity-cli', 'skills'),
        path.join(root, 'antigravity', 'skills'),
        path.join(root, 'antigravity-cli', 'skills'),
      ]) {
        skill(dir);
      }
      for (const dir of [
        path.join(root, 'builtin', 'skills'),
        path.join(root, 'builtin', 'contrib', 'skills'),
        path.join(shared, 'antigravity', 'builtin', 'skills'),
        path.join(shared, 'antigravity', 'builtin', 'contrib', 'skills'),
        path.join(shared, 'antigravity-cli', 'builtin', 'skills'),
        path.join(shared, 'antigravity-cli', 'builtin', 'contrib', 'skills'),
        path.join(root, 'antigravity', 'builtin', 'skills'),
        path.join(root, 'antigravity', 'builtin', 'contrib', 'skills'),
        path.join(root, 'antigravity-cli', 'builtin', 'skills'),
        path.join(root, 'antigravity-cli', 'builtin', 'contrib', 'skills'),
      ]) {
        builtinSkill(dir);
      }
      break;
    }
    case 'grok-build': {
      skill(path.join(root, 'managed-skills'), { label: 'Grok Build · 托管技能' });
      skill(path.join(root, 'skills'));
      builtinSkill(path.join(root, 'bundled', 'skills'));
      break;
    }
    case 'opencode': {
      skill(path.join(root, 'skills'));
      skill(path.join(root, 'skill'));
      break;
    }
    case 'kimi-code': {
      skill(path.join(root, 'skills'));
      break;
    }
    case 'zcode': {
      skill(path.join(root, 'skills'));
      skill(path.join(root, 'v2', 'skills'));
      break;
    }
    case 'oh-my-pi': {
      skill(path.join(root, 'skills'));
      break;
    }
    case 'minimax-code': {
      skill(path.join(root, 'skills'));
      builtinSkill(path.join(root, '.builtin-skills'));
      break;
    }
    default:
      break;
  }
  return { skillDirs };
}

// ---------------------------------------------------------------- skills

function pickSkillName(doc, fallback) {
  for (const candidate of [doc?.name, fallback]) {
    if (typeof candidate !== 'string') continue;
    const value = candidate.trim();
    if (value === '' || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) continue;
    return value;
  }
  return null;
}

function fallbackNameFor(file) {
  const base = path.basename(file);
  return /\.md$/i.test(base) ? base.replace(/\.md$/i, '') : base;
}

async function scanSkillFile(file, spec, engineId) {
  const raw = await readTextFile(file, MAX_SKILL_BYTES);
  if (raw == null) return null;
  const fallback = fallbackNameFor(file);
  const doc = parseSkillDocument(raw, { fallbackName: fallback });
  const name = pickSkillName(doc, fallback);
  if (!name) return null;
  return {
    engine: engineId,
    origin: 'external',
    name,
    description: doc.description || '',
    hash: skillContentHash(raw),
    valid: doc.valid === true,
    virtual: false,
    builtin: spec.builtin === true,
    defaultEnabled: spec.defaultEnabled !== false,
    source: spec.source || 'user',
    label: spec.label,
    path: file,
  };
}

async function scanSkillDir(spec, engineId) {
  let entries;
  try {
    entries = await fsp.readdir(spec.dir, { withFileTypes: true });
  } catch {
    return [];
  }
  entries.sort((a, b) => cmpStr(a.name, b.name));
  const out = [];
  const builtinSpec = (name) => ({
    ...spec,
    builtin: true,
    source: 'builtin',
    label: `${ENGINE_BY_ID.get(engineId)?.name || engineId} · 内置技能`,
    defaultEnabled: true,
    dir: name,
  });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const full = path.join(spec.dir, entry.name);
      if (entry.name === '.system') {
        let nested;
        try {
          nested = await fsp.readdir(full, { withFileTypes: true });
        } catch {
          continue;
        }
        nested.sort((a, b) => cmpStr(a.name, b.name));
        for (const sub of nested) {
          if (!sub.isDirectory()) continue;
          const item = await scanSkillFile(path.join(full, sub.name, 'SKILL.md'), builtinSpec(full), engineId);
          if (item) out.push(item);
        }
      } else if (!entry.name.startsWith('.')) {
        const item = await scanSkillFile(path.join(full, 'SKILL.md'), spec, engineId);
        if (item) out.push(item);
      }
    } else if (entry.isFile() && !entry.name.startsWith('.') && /\.md$/i.test(entry.name)) {
      const item = await scanSkillFile(path.join(spec.dir, entry.name), spec, engineId);
      if (item) out.push(item);
    }
  }
  return out;
}

function builtinDshSkill(skill) {
  if (!skill || typeof skill !== 'object') return false;
  if (skill.controllable === false || skill.builtin === true) return true;
  const source = typeof skill.source === 'string' ? skill.source.toLowerCase() : '';
  const origin = typeof skill.origin === 'string' ? skill.origin.toLowerCase() : '';
  if (['bundled', 'builtin', 'system', 'dsh-builtin', 'dsh-bundled'].includes(source)) return true;
  if (['bundled', 'builtin', 'system'].includes(origin)) return true;
  return false;
}

function dshBindingInfo(skill, builtin, virtual) {
  const source = typeof skill.source === 'string' ? skill.source.toLowerCase() : '';
  const origin = typeof skill.origin === 'string' ? skill.origin.toLowerCase() : '';
  if (source === 'library' || origin === 'library') return { source: 'dsh-library', label: 'DeepSeek Harness · 技能库' };
  if (origin === 'workspace' || source === 'project-dsh' || source === 'project-agents') return { source: 'dsh-workspace', label: 'DeepSeek Harness · 工作区技能' };
  if (origin === 'user' || source === 'user-dsh' || source === 'user-agents') return { source: 'dsh-user', label: 'DeepSeek Harness · 用户技能' };
  if (builtin || origin === 'bundled') return { source: 'dsh-builtin', label: 'DeepSeek Harness · 内置技能' };
  if (virtual || source === 'runtime' || skill.kind === 'virtual') return { source: 'dsh-registry', label: 'DeepSeek Harness · 注册表技能' };
  return { source: 'dsh', label: 'DeepSeek Harness · 技能' };
}

/** Turn SkillConsoleService.getState() output into raw skill items. Never throws. */
export async function collectDshSkillSources(getDshState) {
  let state;
  try {
    state = typeof getDshState === 'function' ? await getDshState() : null;
  } catch {
    return [];
  }
  const list = Array.isArray(state) ? state : state && Array.isArray(state.skills) ? state.skills : [];
  const out = [];
  for (const skill of list) {
    if (!isPlainObject(skill)) continue;
    const name = typeof skill.name === 'string' ? skill.name.trim() : '';
    if (name === '' || name.length > 128 || /[\u0000-\u001f\u007f]/.test(name)) continue;
    let filePath = typeof skill.path === 'string' && skill.path.trim() !== '' ? skill.path : null;
    let raw = null;
    if (filePath) {
      try {
        let st = await fsp.stat(filePath);
        if (st.isDirectory()) {
          filePath = path.join(filePath, 'SKILL.md');
          st = await fsp.stat(filePath);
        }
        if (st.isFile() && st.size <= MAX_SKILL_BYTES) raw = await fsp.readFile(filePath, 'utf8');
      } catch {
        raw = null;
      }
    }
    const doc = raw != null ? parseSkillDocument(raw, { fallbackName: name }) : null;
    const description =
      typeof skill.description === 'string' && skill.description.trim() !== '' ? skill.description.trim() : doc?.description || '';
    const source = typeof skill.source === 'string' ? skill.source : '';
    const kind = typeof skill.kind === 'string' ? skill.kind : '';
    const builtin = builtinDshSkill(skill);
    const virtual = raw == null;
    const hash = raw != null
      ? skillContentHash(raw)
      : sha256Hex(['virtual', name, description, source, kind].join('\0')).slice(0, 16);
    const info = dshBindingInfo(skill, builtin, virtual);
    out.push({
      engine: 'dsh',
      origin: 'dsh',
      name,
      description,
      hash,
      valid: skill.valid !== false,
      virtual,
      builtin,
      defaultEnabled: true,
      source: info.source,
      label: info.label,
      path: filePath,
    });
  }
  return out;
}

/** Scan every external engine root. Missing/corrupt paths are skipped individually. */
export async function collectExternalSources({ engineRoots = null, env = process.env, home = homedir(), dshProfileDir = null } = {}) {
  const perEngine = await Promise.all(
    ENGINES.filter((engine) => engine.id !== 'dsh').map(async (engine) => {
      const skills = [];
      let root;
      try {
        root = resolveEngineRoot(engine.id, { engineRoots, env, home });
      } catch {
        root = null;
      }
      if (!root) return { skills };
      let specs;
      try {
        specs = engineSpecs(engine.id, root, { dshProfileDir });
      } catch {
        return { skills };
      }
      for (const spec of specs.skillDirs) {
        try {
          skills.push(...(await scanSkillDir(spec, engine.id)));
        } catch {
          /* one broken root must not hide the others */
        }
      }
      return { skills };
    }),
  );
  const skills = [];
  for (const part of perEngine) {
    skills.push(...part.skills);
  }
  return { skills };
}

/** Scan the DSH state and every external engine root. Never throws. */
export async function collectAllSources({ getDshState = null, engineRoots = null, env = process.env, home = homedir(), dshProfileDir = null } = {}) {
  const [external, dshSkills] = await Promise.all([
    collectExternalSources({ engineRoots, env, home, dshProfileDir }).catch(() => ({ skills: [] })),
    collectDshSkillSources(getDshState).catch(() => []),
  ]);
  return {
    skills: [...external.skills, ...dshSkills],
  };
}
