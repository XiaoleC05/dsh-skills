// Capability discovery: engine roots, skill files and MCP configs.
// Only non-sensitive metadata leaves this module. Env maps, headers, raw args and
// remote URLs never reach the catalog or the HTTP API.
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
const MAX_MCP_CONFIG_BYTES = 8 * 1024 * 1024;

// ---------------------------------------------------------------- hashing

export function sha256Hex(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** LF-normalized content hash, first 16 hex characters. */
export function skillContentHash(raw) {
  return sha256Hex(normalizeNewlines(raw)).slice(0, 16);
}

function canonicalUrl(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return '';
  try {
    const url = new URL(text);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return `${url.origin}${url.pathname}`;
  } catch {
    return text.replace(/\/\/[^/]*@/, '//').replace(/[?#].*$/, '');
  }
}

const SECRET_FLAG_RE = /^--?[A-Za-z0-9_-]*(?:token|api[-_]?key|secret|password|passwd|credential|cookie|auth)[A-Za-z0-9_-]*$/i;
const SECRET_ASSIGN_RE = /^(--?[A-Za-z0-9_-]*(?:token|api[-_]?key|secret|password|passwd|credential|cookie|auth)[A-Za-z0-9_-]*=)(.*)$/i;

/** Argument shape: URLs lose userinfo/query/fragment, obvious secret flags lose their value. */
function sanitizeArg(arg) {
  const text = String(arg ?? '');
  const assign = SECRET_ASSIGN_RE.exec(text);
  if (assign) return `${assign[1]}<redacted>`;
  if (/^https?:\/\//i.test(text)) return canonicalUrl(text);
  return text;
}

function sanitizedArgs(args) {
  const list = Array.isArray(args) ? args.map((arg) => String(arg ?? '')) : [];
  const out = [];
  let maskNext = false;
  for (const arg of list) {
    if (maskNext) {
      out.push('<redacted>');
      maskNext = false;
      continue;
    }
    const clean = sanitizeArg(arg);
    out.push(clean);
    if (SECRET_FLAG_RE.test(arg.trim())) maskNext = true;
  }
  return out;
}

function normalizeTransport(raw, command, url) {
  const type = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (type) {
    if (['stdio', 'local', 'command', 'process'].includes(type)) return 'stdio';
    if (type === 'sse' || type === 'http-sse' || type === 'https-sse') return 'sse';
    if (['http', 'https', 'streamable-http', 'streamablehttp', 'streamable_http', 'remote', 'url'].includes(type)) return 'http';
  }
  if (typeof command === 'string' && command.trim() !== '') return 'stdio';
  if (typeof url === 'string' && url.trim() !== '') return 'http';
  return 'unknown';
}

/** Transport-only fingerprint. Never includes env, headers, URL queries or credentials. */
export function mcpFingerprint({ transport, command, args, url }) {
  const kind = transport === 'sse' ? 'sse' : transport === 'stdio' ? 'stdio' : transport === 'http' ? 'http' : 'unknown';
  let shape;
  if (kind === 'stdio' && typeof command === 'string' && command.trim() !== '') {
    shape = { t: 'stdio', command: command.trim(), args: sanitizedArgs(args) };
  } else if ((kind === 'http' || kind === 'sse') && typeof url === 'string' && url.trim() !== '') {
    shape = { t: kind, url: canonicalUrl(url) };
  } else {
    shape = { t: 'unknown' };
  }
  return sha256Hex(JSON.stringify(shape)).slice(0, 16);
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

function indentOf(line) {
  return /^\s*/.exec(line)[0].length;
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
  const mcpFiles = [];
  const seenSkills = new Set();
  const seenMcp = new Set();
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
  const mcp = (file, opts = {}) => {
    const key = normKey(file);
    if (seenMcp.has(key)) return;
    seenMcp.add(key);
    mcpFiles.push({
      file,
      format: opts.format || 'json',
      source: opts.source || 'user',
      label: opts.label || `${engineName} · 用户 MCP`,
      defaultEnabled: opts.defaultEnabled !== false,
      builtin: opts.builtin === true,
    });
  };
  const rootBasename = path.basename(root).toLowerCase();
  const parent = path.dirname(root);

  switch (engineId) {
    case 'claude-code': {
      skill(path.join(root, 'skills'));
      mcp(path.join(root, '.claude.json'));
      if (rootBasename === '.claude') mcp(path.join(parent, '.claude.json'));
      break;
    }
    case 'codex': {
      skill(path.join(root, 'skills'));
      mcp(path.join(root, 'config.toml'), { format: 'toml' });
      break;
    }
    case 'pi': {
      skill(path.join(root, 'skills'), { defaultEnabled: false });
      mcp(path.join(root, 'mcp.json'), { defaultEnabled: false });
      if (dshProfileDir) {
        skill(path.join(dshProfileDir, 'pi-agent', 'skills'), {
          source: 'dsh-pi',
          label: 'Pi · DSH 运行时技能',
          defaultEnabled: true,
        });
        mcp(path.join(dshProfileDir, 'pi-agent', 'mcp.json'), {
          source: 'dsh-pi',
          label: 'Pi · DSH 运行时 MCP',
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
      for (const file of [
        path.join(root, 'mcp_config.json'),
        path.join(root, 'config', 'mcp_config.json'),
        path.join(shared, 'config', 'mcp_config.json'),
        path.join(shared, 'antigravity', 'mcp_config.json'),
        path.join(shared, 'antigravity-cli', 'mcp_config.json'),
        path.join(root, 'antigravity', 'mcp_config.json'),
        path.join(root, 'antigravity-cli', 'mcp_config.json'),
      ]) {
        mcp(file);
      }
      break;
    }
    case 'grok-build': {
      skill(path.join(root, 'managed-skills'), { label: 'Grok Build · 托管技能' });
      skill(path.join(root, 'skills'));
      builtinSkill(path.join(root, 'bundled', 'skills'));
      mcp(path.join(root, 'config.toml'), { format: 'toml' });
      break;
    }
    case 'opencode': {
      skill(path.join(root, 'skills'));
      skill(path.join(root, 'skill'));
      mcp(path.join(root, 'opencode.jsonc'));
      mcp(path.join(root, 'opencode.json'));
      break;
    }
    case 'kimi-code': {
      skill(path.join(root, 'skills'));
      mcp(path.join(root, 'mcp.json'));
      mcp(path.join(root, 'config.toml'), { format: 'toml' });
      break;
    }
    case 'zcode': {
      skill(path.join(root, 'skills'));
      skill(path.join(root, 'v2', 'skills'));
      mcp(path.join(root, 'mcp.json'));
      mcp(path.join(root, 'mcp_config.json'));
      mcp(path.join(root, 'v2', 'mcp.json'));
      break;
    }
    case 'oh-my-pi': {
      skill(path.join(root, 'skills'));
      mcp(path.join(root, 'mcp.json'));
      mcp(path.join(root, 'mcp.yaml'), { format: 'yaml' });
      mcp(path.join(root, 'mcp.yml'), { format: 'yaml' });
      mcp(path.join(root, 'config.yml'), { format: 'yaml' });
      mcp(path.join(root, 'config.yaml'), { format: 'yaml' });
      break;
    }
    case 'minimax-code': {
      skill(path.join(root, 'skills'));
      builtinSkill(path.join(root, '.builtin-skills'));
      mcp(path.join(root, 'mcp.json'));
      mcp(path.join(root, 'mcp_config.json'));
      mcp(path.join(root, 'config.yaml'), { format: 'yaml' });
      mcp(path.join(root, 'config.yml'), { format: 'yaml' });
      break;
    }
    default:
      break;
  }
  return { skillDirs, mcpFiles };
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

// ---------------------------------------------------------------- MCP: JSON / JSONC

function stripJsonComments(src) {
  let out = '';
  let inString = false;
  let quote = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        if (next !== undefined) {
          out += next;
          i += 2;
          continue;
        }
      } else if (ch === quote) {
        inString = false;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function stripTrailingCommas(src) {
  let out = '';
  let inString = false;
  let quote = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        if (src[i + 1] !== undefined) {
          out += src[i + 1];
          i += 2;
          continue;
        }
      } else if (ch === quote) {
        inString = false;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] === '}' || src[j] === ']') {
        i++;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

export function parseJsonLoose(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(source);
  } catch {
    /* fall through to the JSONC cleanup */
  }
  return JSON.parse(stripTrailingCommas(stripJsonComments(source)));
}

function collectJsonMcp(text) {
  let json;
  try {
    json = parseJsonLoose(text);
  } catch {
    return [];
  }
  if (!isPlainObject(json)) return [];
  const out = [];
  const addMap = (map, style) => {
    if (!isPlainObject(map)) return;
    for (const [name, def] of Object.entries(map)) {
      if (isPlainObject(def)) out.push({ name, def, style });
    }
  };
  addMap(json.mcpServers, 'servers');
  addMap(json.mcp, 'opencode');
  if (out.length === 0) addMap(json.servers, 'servers');
  return out;
}

function normalizeMcpDefinition(name, def, style = 'generic') {
  const rawName = typeof name === 'string' ? name.trim() : '';
  if (rawName === '' || !isPlainObject(def)) return null;
  let command = def.command;
  let args = [];
  if (Array.isArray(command)) {
    const list = command.map((value) => String(value ?? ''));
    command = list[0];
    args = list.slice(1);
    if (Array.isArray(def.args)) args = args.concat(def.args.map((value) => String(value ?? '')));
  } else {
    if (typeof command !== 'string') command = typeof def.cmd === 'string' ? def.cmd : undefined;
    if (Array.isArray(def.args)) args = def.args.map((value) => String(value ?? ''));
    else if (typeof def.args === 'string' && def.args.trim() !== '') args = [def.args];
  }
  const url = firstString(def.url, def.serverUrl, def.endpoint, style === 'opencode' && typeof def.uri === 'string' ? def.uri : '');
  const rawTransport = firstString(def.transport, def.type, def.serverType, def.connectionType);
  const transport = normalizeTransport(rawTransport, command, url);
  let enabled = true;
  if (def.disabled === true) enabled = false;
  if (def.enabled === false) enabled = false;
  if (typeof def.exposure === 'string' && def.exposure.toLowerCase() === 'disabled') enabled = false;
  if (transport === 'stdio' && !(typeof command === 'string' && command.trim() !== '')) return null;
  if ((transport === 'http' || transport === 'sse') && url === '') return null;
  if (transport === 'unknown') return null;
  return {
    name: rawName,
    transport,
    command: typeof command === 'string' ? command : '',
    args,
    url,
    enabled,
  };
}

// ---------------------------------------------------------------- MCP: TOML

function stripTomlComment(line) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === '#') return line.slice(0, i);
  }
  return line;
}

function unquoteTomlKey(key) {
  const text = key.trim();
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  return text;
}

function splitTomlDotted(text) {
  const parts = [];
  let buf = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      buf += ch;
      if (ch === '\\' && quote === '"' && i + 1 < text.length) {
        buf += text[i + 1];
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '.') {
      parts.push(unquoteTomlKey(buf));
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim() !== '' || parts.length === 0) parts.push(unquoteTomlKey(buf));
  return parts;
}

function parseTomlScalar(text) {
  const value = String(text ?? '').trim();
  if (value === '') return '';
  if (value.startsWith('"')) {
    let end = -1;
    let escaped = false;
    for (let i = 1; i < value.length; i++) {
      const ch = value[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        end = i;
        break;
      }
    }
    const slice = end > 0 ? value.slice(0, end + 1) : value;
    try {
      return JSON.parse(slice);
    } catch {
      return slice.slice(1, -1);
    }
  }
  if (value.startsWith("'")) {
    const end = value.indexOf("'", 1);
    return end > 0 ? value.slice(1, end) : value.slice(1);
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function bracketsBalanced(text) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\' && quote === '"') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth--;
  }
  return depth <= 0;
}

function parseFlowList(text) {
  const source = String(text ?? '');
  const open = source.indexOf('[');
  const close = source.lastIndexOf(']');
  if (open < 0 || close <= open) return [];
  const inner = source.slice(open + 1, close);
  const out = [];
  let i = 0;
  while (i < inner.length) {
    const ch = inner[i];
    if (/\s/.test(ch) || ch === ',') {
      i++;
      continue;
    }
    if (ch === '#') {
      while (i < inner.length && inner[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let escaped = false;
      for (; j < inner.length; j++) {
        if (escaped) escaped = false;
        else if (inner[j] === '\\') escaped = true;
        else if (inner[j] === '"') break;
      }
      const slice = inner.slice(i, Math.min(j + 1, inner.length));
      try {
        out.push(JSON.parse(slice));
      } catch {
        out.push(slice.slice(1, -1));
      }
      i = j + 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let buf = '';
      for (; j < inner.length; j++) {
        if (inner[j] === "'" && inner[j + 1] === "'") {
          buf += "'";
          j++;
          continue;
        }
        if (inner[j] === "'") break;
        buf += inner[j];
      }
      out.push(buf);
      i = j + 1;
      continue;
    }
    if (ch === '[') {
      let depth = 0;
      let j = i;
      let quote = '';
      let escaped = false;
      for (; j < inner.length; j++) {
        const c = inner[j];
        if (quote) {
          if (escaped) escaped = false;
          else if (c === '\\' && quote === '"') escaped = true;
          else if (c === quote) quote = '';
          continue;
        }
        if (c === '"' || c === "'") quote = c;
        else if (c === '[') depth++;
        else if (c === ']') {
          depth--;
          if (depth === 0) break;
        }
      }
      out.push(parseFlowList(inner.slice(i, j + 1)));
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < inner.length && inner[j] !== ',' && inner[j] !== ']' && inner[j] !== '\n' && inner[j] !== '#') j++;
    const token = inner.slice(i, j).trim();
    if (token !== '') {
      if (token === 'true') out.push(true);
      else if (token === 'false') out.push(false);
      else if (/^[+-]?\d+(?:\.\d+)?$/.test(token)) out.push(Number(token));
      else out.push(token);
    }
    i = j;
  }
  return out;
}

export function parseTomlMcp(text) {
  const lines = normalizeNewlines(text).split('\n');
  const servers = new Map();
  let current = null;
  let active = false;
  for (let i = 0; i < lines.length; i++) {
    const line = stripTomlComment(lines[i] ?? '');
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('[')) {
      let inner = null;
      if (trimmed.startsWith('[[')) {
        const end = trimmed.lastIndexOf(']]');
        if (end > 2) inner = trimmed.slice(2, end).trim();
      } else {
        const end = trimmed.indexOf(']');
        if (end > 0) inner = trimmed.slice(1, end).trim();
      }
      if (inner == null) {
        active = false;
        current = null;
        continue;
      }
      const parts = splitTomlDotted(inner);
      if (parts.length === 2 && parts[0] === 'mcp_servers' && parts[1] !== '') {
        current = servers.get(parts[1]);
        if (!current) {
          current = { name: parts[1] };
          servers.set(parts[1], current);
        }
        active = true;
      } else {
        active = false;
        current = null;
      }
      continue;
    }
    if (!active || !current) continue;
    const match = /^([A-Za-z0-9_-]+|"[^"]*"|'[^']*')\s*=\s*([\s\S]*)$/.exec(trimmed);
    if (!match) continue;
    const key = unquoteTomlKey(match[1]);
    let rest = match[2];
    if (rest.trimStart().startsWith('[')) {
      let buffer = rest;
      let j = i;
      while (!bracketsBalanced(buffer) && j + 1 < lines.length) {
        j++;
        buffer += '\n' + stripTomlComment(lines[j]);
      }
      i = j;
      if (key === 'args') current.args = parseFlowList(buffer).map((value) => (typeof value === 'string' ? value : String(value)));
      continue;
    }
    if (!['command', 'url', 'enabled', 'disabled', 'type', 'transport', 'serverName'].includes(key)) continue;
    const value = parseTomlScalar(rest);
    if (key === 'serverName') current.serverName = value;
    else current[key] = value;
  }
  return [...servers.values()];
}

// ---------------------------------------------------------------- MCP: YAML block subset

function stripYamlInlineComment(text) {
  let quote = '';
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\' && quote === '"') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i);
  }
  return text;
}

function unquoteYaml(text) {
  const value = String(text ?? '').trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

function parseYamlScalar(text) {
  const value = stripYamlInlineComment(String(text ?? '')).trim();
  if (value === '') return '';
  if (value.startsWith('"') || value.startsWith("'")) return unquoteYaml(value);
  if (value === 'true' || value === 'True' || value === 'TRUE') return true;
  if (value === 'false' || value === 'False' || value === 'FALSE') return false;
  if (value === 'null' || value === '~') return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return value;
}

function takeIndented(lines, start, parentIndent) {
  const block = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) {
      block.push(line);
      continue;
    }
    if (indentOf(line) <= parentIndent) break;
    block.push(line);
  }
  return block;
}

const YAML_KEY_RE = /^(\s*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:#][^:]*?)\s*:\s*(.*)$/;

function parseYamlServerBody(body) {
  const meaningful = body.filter((line) => line.trim() !== '' && !/^\s*#/.test(line));
  if (meaningful.length === 0) return null;
  const keyIndent = Math.min(...meaningful.map((line) => indentOf(line)));
  const def = { name: '', command: undefined, args: [], url: undefined, type: undefined, transport: undefined, enabled: undefined, disabled: undefined };
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (indentOf(line) !== keyIndent) continue;
    const match = YAML_KEY_RE.exec(line);
    if (!match) continue;
    const key = unquoteYaml(match[2]);
    const rest = stripYamlInlineComment(match[3]).trim();
    if (key === 'args') {
      if (rest.startsWith('[')) {
        def.args = parseFlowList(rest).map((value) => (typeof value === 'string' ? value : String(value)));
      } else {
        const items = [];
        let j = i + 1;
        while (j < body.length) {
          const next = body[j];
          if (!next.trim() || /^\s*#/.test(next)) {
            j++;
            continue;
          }
          if (indentOf(next) <= keyIndent) break;
          const item = /^\s*-\s+(.*)$/.exec(next);
          if (item) {
            const value = parseYamlScalar(item[1]);
            items.push(value == null ? '' : String(value));
          }
          j++;
        }
        def.args = items;
        i = j - 1;
      }
      continue;
    }
    if (['command', 'url', 'type', 'transport', 'enabled', 'disabled', 'serverName'].includes(key)) {
      const value = parseYamlScalar(rest);
      if (key === 'serverName') {
        if (typeof value === 'string' && value !== '') def.name = value;
      } else {
        def[key] = value;
      }
    }
  }
  return def.name || typeof def.command === 'string' || typeof def.url === 'string' ? def : null;
}

function parseYamlServerMap(block) {
  const meaningful = block.filter((line) => line.trim() !== '' && !/^\s*#/.test(line));
  if (meaningful.length === 0) return [];
  const serverIndent = Math.min(...meaningful.map((line) => indentOf(line)));
  const out = [];
  let i = 0;
  while (i < block.length) {
    const line = block[i];
    if (!line.trim() || /^\s*#/.test(line) || indentOf(line) !== serverIndent) {
      i++;
      continue;
    }
    const match = YAML_KEY_RE.exec(line);
    if (!match) {
      i++;
      continue;
    }
    const key = unquoteYaml(match[2]);
    const rest = stripYamlInlineComment(match[3]).trim();
    let j = i + 1;
    const body = [];
    while (j < block.length) {
      const next = block[j];
      if (next.trim() !== '' && !/^\s*#/.test(next) && indentOf(next) <= serverIndent) break;
      body.push(next);
      j++;
    }
    i = j;
    if (!key) continue;
    if (rest === '') {
      const def = parseYamlServerBody(body);
      if (def) {
        if (!def.name) def.name = key;
        out.push(def);
      }
    } else if (rest.startsWith('{')) {
      try {
        const parsed = JSON.parse(rest);
        if (isPlainObject(parsed)) out.push({ ...parsed, name: key });
      } catch {
        /* unsupported YAML flow map; ignore this server */
      }
    }
  }
  return out;
}

export function parseYamlMcp(text) {
  const lines = normalizeNewlines(text).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s*)(mcpServers|mcp_servers)\s*:\s*(?:#.*)?$/.exec(lines[i]);
    if (!match) continue;
    const block = takeIndented(lines, i + 1, match[1].length);
    out.push(...parseYamlServerMap(block));
    i += block.length;
  }
  if (out.length === 0) {
    for (let i = 0; i < lines.length; i++) {
      const match = /^(\s*)mcp\s*:\s*(?:#.*)?$/.exec(lines[i]);
      if (!match) continue;
      const block = takeIndented(lines, i + 1, match[1].length);
      let j = 0;
      while (j < block.length) {
        const nested = /^(\s*)(servers|mcpServers)\s*:\s*(?:#.*)?$/.exec(block[j]);
        if (nested) {
          const inner = takeIndented(block, j + 1, nested[1].length);
          out.push(...parseYamlServerMap(inner));
          j += inner.length + 1;
          continue;
        }
        j++;
      }
      i += block.length;
    }
  }
  return out;
}

// ---------------------------------------------------------------- MCP: scan

async function scanMcpFile(spec, engineId) {
  const text = await readTextFile(spec.file, MAX_MCP_CONFIG_BYTES);
  if (text == null) return [];
  let pairs = [];
  try {
    if (spec.format === 'toml') {
      pairs = parseTomlMcp(text).map((def) => ({ name: def.serverName || def.name, def }));
    } else if (spec.format === 'yaml') {
      pairs = parseYamlMcp(text).map((def) => ({ name: def.serverName || def.name, def }));
    } else {
      pairs = collectJsonMcp(text);
    }
  } catch {
    pairs = [];
  }
  const out = [];
  for (const pair of pairs) {
    let def;
    try {
      def = normalizeMcpDefinition(pair.name, pair.def, pair.style);
    } catch {
      def = null;
    }
    if (!def) continue;
    const fingerprint = mcpFingerprint(def);
    out.push({
      engine: engineId,
      origin: 'external',
      name: def.name,
      transport: def.transport,
      fingerprint,
      defaultEnabled: spec.defaultEnabled !== false && def.enabled !== false,
      builtin: spec.builtin === true,
      source: spec.source || 'user',
      label: spec.label,
      path: spec.file,
    });
  }
  return out;
}

/** Scan every external engine root. Missing/corrupt paths are skipped individually. */
export async function collectExternalSources({ engineRoots = null, env = process.env, home = homedir(), dshProfileDir = null } = {}) {
  const perEngine = await Promise.all(
    ENGINES.filter((engine) => engine.id !== 'dsh').map(async (engine) => {
      const skills = [];
      const mcp = [];
      let root;
      try {
        root = resolveEngineRoot(engine.id, { engineRoots, env, home });
      } catch {
        root = null;
      }
      if (!root) return { skills, mcp };
      let specs;
      try {
        specs = engineSpecs(engine.id, root, { dshProfileDir });
      } catch {
        return { skills, mcp };
      }
      for (const spec of specs.skillDirs) {
        try {
          skills.push(...(await scanSkillDir(spec, engine.id)));
        } catch {
          /* one broken root must not hide the others */
        }
      }
      for (const spec of specs.mcpFiles) {
        try {
          mcp.push(...(await scanMcpFile(spec, engine.id)));
        } catch {
          /* one broken config must not hide the others */
        }
      }
      return { skills, mcp };
    }),
  );
  const skills = [];
  const mcp = [];
  for (const part of perEngine) {
    skills.push(...part.skills);
    mcp.push(...part.mcp);
  }
  return { skills, mcp };
}

// ---------------------------------------------------------------- DSH MCP rows

function parsePatchItem(block, itemIndent) {
  const first = block[0].replace(/^(\s*)-\s+/, '$1  ');
  const lines = [first, ...block.slice(1)];
  const fieldIndent = itemIndent + 2;
  let id = '';
  let name = '';
  let disabled = false;
  const config = {};
  let hasConfig = false;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) {
      i++;
      continue;
    }
    if (indentOf(line) !== fieldIndent) {
      i++;
      continue;
    }
    const match = YAML_KEY_RE.exec(line);
    if (!match) {
      i++;
      continue;
    }
    const key = unquoteYaml(match[2]);
    const rest = stripYamlInlineComment(match[3]).trim();
    if (key === 'id') id = String(parseYamlScalar(rest) ?? '');
    else if (key === 'name') name = String(parseYamlScalar(rest) ?? '');
    else if (key === 'disabled') disabled = parseYamlScalar(rest) === true;
    else if (key === 'config') {
      const blockLines = takeIndented(lines, i + 1, fieldIndent);
      const meaningful = blockLines.filter((entry) => entry.trim() !== '' && !/^\s*#/.test(entry));
      if (meaningful.length > 0) {
        hasConfig = true;
        const keyIndent = Math.min(...meaningful.map((entry) => indentOf(entry)));
        let j = 0;
        while (j < blockLines.length) {
          const entry = blockLines[j];
          if (!entry.trim() || /^\s*#/.test(entry) || indentOf(entry) !== keyIndent) {
            j++;
            continue;
          }
          const kv = YAML_KEY_RE.exec(entry);
          if (!kv) {
            j++;
            continue;
          }
          const ck = unquoteYaml(kv[2]);
          const cr = stripYamlInlineComment(kv[3]).trim();
          if (ck === 'args') {
            if (cr.startsWith('[')) {
              config.args = parseFlowList(cr).map((value) => (typeof value === 'string' ? value : String(value)));
            } else {
              const items = [];
              let k = j + 1;
              while (k < blockLines.length) {
                const next = blockLines[k];
                if (!next.trim() || /^\s*#/.test(next)) {
                  k++;
                  continue;
                }
                if (indentOf(next) <= keyIndent) break;
                const item = /^\s*-\s+(.*)$/.exec(next);
                if (item) {
                  const value = parseYamlScalar(item[1]);
                  items.push(value == null ? '' : String(value));
                }
                k++;
              }
              config.args = items;
              j = k;
              continue;
            }
          } else if (['serverName', 'transport', 'command', 'url', 'enabled', 'disabled', 'type'].includes(ck)) {
            config[ck] = parseYamlScalar(cr);
          }
          j++;
        }
      }
      i += blockLines.length + 1;
      continue;
    }
    i++;
  }
  if (!hasConfig || (id === '' && name === '')) return null;
  return { id, name, config, disabled };
}

/** Parse MCP client rows out of a profile cordis.patch.yml without a YAML dependency. */
export function parseDshProfilePatchMcp(text) {
  const lines = normalizeNewlines(text).split('\n');
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\s*)-\s+(id|name)\s*:/.exec(lines[i]);
    if (match) starts.push({ index: i, indent: match[1].length });
  }
  const rows = [];
  for (let k = 0; k < starts.length; k++) {
    const { index, indent } = starts[k];
    let end = lines.length;
    for (let j = index + 1; j < lines.length; j++) {
      const line = lines[j];
      if (!line.trim() || /^\s*#/.test(line)) continue;
      const lead = indentOf(line);
      if (lead < indent) {
        end = j;
        break;
      }
      if (lead === indent && /^\s*-\s/.test(line)) {
        end = j;
        break;
      }
    }
    try {
      const row = parsePatchItem(lines.slice(index, end), indent);
      if (row) rows.push(row);
    } catch {
      /* ignore a malformed item */
    }
  }
  return rows;
}

function normalizeDshMcpRow(row, fallbackPath) {
  if (!isPlainObject(row)) return null;
  const options = isPlainObject(row.options) ? row.options : {};
  const cfg = isPlainObject(row.config) ? row.config : isPlainObject(options.config) ? options.config : null;
  const pluginName = firstString(options.name, row.pluginName, row.packageName, row.name);
  const id = firstString(row.id, options.id);
  const disabled = row.disabled === true || options.disabled === true;
  let rawName = '';
  let rawTransport;
  let rawCommand;
  let rawArgs;
  let rawUrl;
  let rawEnabled;
  if (cfg) {
    const looksMcp =
      /mcp/i.test(pluginName) ||
      /mcp/i.test(id) ||
      cfg.serverName !== undefined ||
      cfg.server_name !== undefined ||
      (cfg.transport !== undefined && (cfg.command !== undefined || cfg.url !== undefined));
    if (!looksMcp) return null;
    rawName = firstString(cfg.serverName, cfg.server_name, cfg.name, row.serverName, id);
    rawTransport = cfg.transport ?? cfg.type;
    rawCommand = cfg.command;
    rawArgs = cfg.args;
    rawUrl = cfg.url;
    rawEnabled = cfg.enabled;
  } else {
    rawName = firstString(row.serverName, row.server_name, row.name, row.id);
    rawTransport = row.transport ?? row.type;
    rawCommand = row.command;
    rawArgs = row.args;
    rawUrl = row.url;
    rawEnabled = row.enabled;
  }
  if (!rawName) return null;
  const def = normalizeMcpDefinition(rawName, {
    transport: rawTransport,
    type: rawTransport,
    command: rawCommand,
    args: rawArgs,
    url: rawUrl,
    enabled: rawEnabled,
    disabled: disabled || row.disabled === true,
  });
  if (!def) return null;
  const fingerprint = mcpFingerprint(def);
  const bindingPath = firstString(row.path, row.sourcePath, fallbackPath);
  return {
    engine: 'dsh',
    origin: 'dsh',
    name: def.name,
    transport: def.transport,
    fingerprint,
    defaultEnabled: true,
    builtin: false,
    source: 'dsh-config',
    label: 'DeepSeek Harness · MCP 配置',
    path: bindingPath || null,
  };
}

/** Collect DSH MCP rows from the optional callback, falling back to the profile patch file. */
export async function collectDshMcpSources({ getDshMcp = null, dshProfileDir = null } = {}) {
  let rows = [];
  if (typeof getDshMcp === 'function') {
    try {
      const result = await getDshMcp();
      rows = Array.isArray(result) ? result : result && Array.isArray(result.entries) ? result.entries : [];
    } catch {
      rows = [];
    }
  }
  const out = [];
  for (const row of rows) {
    try {
      const item = normalizeDshMcpRow(row, null);
      if (item) out.push(item);
    } catch {
      /* ignore malformed row */
    }
  }
  if (out.length === 0 && typeof dshProfileDir === 'string' && dshProfileDir !== '') {
    for (const fileName of ['cordis.patch.yml', 'cordis.patch.yaml']) {
      const file = path.join(dshProfileDir, fileName);
      const text = await readTextFile(file, MAX_MCP_CONFIG_BYTES);
      if (text == null) continue;
      let patchRows = [];
      try {
        patchRows = parseDshProfilePatchMcp(text);
      } catch {
        patchRows = [];
      }
      for (const row of patchRows) {
        try {
          const item = normalizeDshMcpRow(row, file);
          if (item) out.push(item);
        } catch {
          /* ignore malformed row */
        }
      }
      if (out.length > 0) break;
    }
  }
  return out;
}

/** Scan the DSH state and optional MCP provider together. Never throws. */
export async function collectAllSources({ getDshState = null, getDshMcp = null, engineRoots = null, env = process.env, home = homedir(), dshProfileDir = null } = {}) {
  const [external, dshSkills, dshMcp] = await Promise.all([
    collectExternalSources({ engineRoots, env, home, dshProfileDir }).catch(() => ({ skills: [], mcp: [] })),
    collectDshSkillSources(getDshState).catch(() => []),
    collectDshMcpSources({ getDshMcp, dshProfileDir }).catch(() => []),
  ]);
  return {
    skills: [...external.skills, ...dshSkills],
    mcp: [...external.mcp, ...dshMcp],
  };
}
