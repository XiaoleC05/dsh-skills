// Capability policy enforcement for DSH native sessions and Host tools.
// Reads the flat <storageDir>/catalog.json snapshot. A missing or invalid
// snapshot always falls back to legacy behavior and never throws.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const DSH_ENGINE = 'dsh';
const NATIVE_BINDING_ENGINE = 'deepseek-harness';
const INCOMPLETE_NOTICE =
  'Some skills could not be checked. Only confirmed skills are listed; a lower-priority definition of the same name may be selected when a preferred source is unavailable. Discovery will be retried on the next request.';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Absolute catalog path under a capability storage directory. */
export function defaultCatalogFile(storageDir) {
  return join(storageDir, 'catalog.json');
}

/**
 * Read and validate catalog.json synchronously.
 * @param {string} file - catalog path.
 * @returns {object|undefined} the parsed catalog, or undefined on any failure.
 */
export function readCapabilityCatalogSync(file) {
  try {
    const text = readFileSync(file, 'utf8');
    const parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    if (!isPlainObject(parsed) || parsed.schemaVersion !== 1) return undefined;
    if (parsed.skills !== undefined && !Array.isArray(parsed.skills)) return undefined;
    if (parsed.mcp !== undefined && !Array.isArray(parsed.mcp)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * Normalize a session binding engine id to its catalog id.
 * @param {unknown} bindingEngine - binding engine, `deepseek-harness` for the native loop.
 * @returns {string} catalog engine id; empty or missing falls back to `dsh`.
 */
export function normalizeEngine(bindingEngine) {
  if (typeof bindingEngine !== 'string') return DSH_ENGINE;
  const id = bindingEngine.trim();
  return id === '' || id === NATIVE_BINDING_ENGINE ? DSH_ENGINE : id;
}

function cellEnabled(variant, engine) {
  if (!isPlainObject(variant) || !isPlainObject(variant.engines)) return false;
  const cell = variant.engines[engine];
  return isPlainObject(cell) && cell.enabled === true;
}

// Direct callers may pass a raw parsed catalog; an explicit foreign schema
// version is treated like a missing snapshot. Fixtures without the field work.
function isUsableCatalog(catalog) {
  return isPlainObject(catalog) && (catalog.schemaVersion === undefined || catalog.schemaVersion === 1);
}

/**
 * Lowercased names of every skill variant enabled for one engine.
 * @param {object|undefined} catalog - parsed catalog.json.
 * @param {string} engine - binding or catalog engine id.
 * @returns {Set<string>}
 */
export function enabledSkillNames(catalog, engine) {
  const names = new Set();
  if (!isUsableCatalog(catalog)) return names;
  const id = normalizeEngine(engine);
  const skills = Array.isArray(catalog.skills) ? catalog.skills : [];
  for (const variant of skills) {
    if (!isPlainObject(variant) || typeof variant.name !== 'string') continue;
    if (!cellEnabled(variant, id)) continue;
    names.add(variant.name.toLowerCase());
  }
  return names;
}

function escapeXmlText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function renderCatalogEntries(entries) {
  return entries.map((entry) => {
    const description = typeof entry.description === 'string' ? entry.description : '';
    return `- \`${entry.name}\`: ${escapeXmlText(description)}`;
  });
}

// Mirrors the Host skill-plugin catalog wording, limited to the non-empty
// replacements that survive filtering.
function renderCatalogText(entries, update, incomplete) {
  const entryLines = renderCatalogEntries(entries);
  if (update) {
    return [
      '<system-reminder>',
      incomplete
        ? 'Skill discovery is incomplete. This catalog of currently available skills replaces every earlier available-skills list in this session:'
        : 'The available skill catalog changed. This complete catalog replaces every earlier available-skills list in this session:',
      '',
      '<available_skills>',
      ...entryLines,
      '</available_skills>',
      '',
      ...(incomplete ? [INCOMPLETE_NOTICE, ''] : []),
      'Use only names in this replacement catalog. If the user names a listed skill, or the task clearly matches its description, call the `skill` tool with the exact name before acting.',
      'A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the `skill` tool again for that skill.',
      '</system-reminder>',
    ].join('\n');
  }
  return [
    '<system-reminder>',
    'A skill is a reusable set of task-specific instructions. The following skills are available in this session:',
    '',
    '<available_skills>',
    ...entryLines,
    '</available_skills>',
    '',
    ...(incomplete ? [INCOMPLETE_NOTICE, ''] : []),
    "If the user names a skill, or the task clearly matches a skill's description, call the `skill` tool with the exact skill name before taking task actions. Load all applicable skills, then follow their full instructions. This catalog contains summaries only; do not infer or follow a skill's instructions until it has been loaded.",
    'A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the `skill` tool again for that skill.',
    '</system-reminder>',
  ].join('\n');
}

function rebuildCatalogMessage(message, source, entries) {
  const text = renderCatalogText(entries, source.update === true, source.incomplete === true);
  return {
    ...message,
    source: { ...source, entries },
    content: [{ type: 'text', text }],
  };
}

function normalizeEnabledOptions(options) {
  const raw = isPlainObject(options) ? options.enabledNames : undefined;
  if (raw === undefined || raw === null) return undefined;
  if (raw instanceof Set) return new Set([...raw].map((name) => String(name).toLowerCase()));
  if (typeof raw[Symbol.iterator] === 'function') return new Set([...raw].map((name) => String(name).toLowerCase()));
  return undefined;
}

/**
 * Filter pre-step messages for the bound engine.
 * - external engines: drop DSH skill catalogs (the harness injects its unified section),
 *   keep invocations only for skills enabled on that engine;
 * - `dsh`: keep only enabled entries in skill catalogs, rebuild changed text, and drop
 *   invocations of disabled skills.
 * When nothing changes the original messages array is returned.
 * @param {readonly object[]} messages - decision.messages from `agent/pre-step`.
 * @param {string} engine - binding or catalog engine id.
 * @param {object|undefined} catalog - parsed catalog.json.
 * @param {{enabledNames?: Iterable<string>}} [options]
 * @returns {readonly object[]}
 */
export function filterPreStepMessages(messages, engine, catalog, options) {
  if (!isUsableCatalog(catalog) || !Array.isArray(messages)) return messages;
  const id = normalizeEngine(engine);
  let cachedNames = normalizeEnabledOptions(options);
  const allowedNames = () => {
    if (cachedNames === undefined) cachedNames = enabledSkillNames(catalog, id);
    return cachedNames;
  };

  let changed = false;
  const out = [];
  for (const message of messages) {
    if (!isPlainObject(message) || !isPlainObject(message.source) || typeof message.source.kind !== 'string') {
      out.push(message);
      continue;
    }
    const source = message.source;
    if (source.kind === 'skill-catalog') {
      if (id !== DSH_ENGINE) {
        changed = true;
        continue;
      }
      if (!Array.isArray(source.entries)) {
        out.push(message);
        continue;
      }
      const names = allowedNames();
      const entries = source.entries.filter(
        (entry) => isPlainObject(entry) && typeof entry.name === 'string' && names.has(entry.name.toLowerCase()),
      );
      if (entries.length === source.entries.length) {
        out.push(message);
        continue;
      }
      changed = true;
      if (entries.length === 0) continue;
      out.push(rebuildCatalogMessage(message, source, entries));
      continue;
    }
    if (source.kind === 'skill-invocation') {
      const names = allowedNames();
      if (typeof source.name !== 'string' || !names.has(source.name.toLowerCase())) {
        changed = true;
        continue;
      }
      out.push(message);
      continue;
    }
    out.push(message);
  }
  return changed ? out : messages;
}

/**
 * Decide whether a Host tool call must be denied under the capability catalog.
 * Unknown skills, unknown MCP servers and execs without an agent stay allowed.
 * @param {object|undefined} execution - ToolExecution (`name`, `arguments`, `agent`).
 * @param {string} engine - binding or catalog engine id.
 * @param {object|undefined} catalog - parsed catalog.json.
 * @returns {string|undefined} denial reason, or undefined to allow.
 */
export function guardReason(execution, engine, catalog) {
  if (!isUsableCatalog(catalog) || !isPlainObject(execution) || !execution.agent) return undefined;
  const name = typeof execution.name === 'string' ? execution.name : '';
  if (name === '') return undefined;
  const id = normalizeEngine(engine);

  if (name === 'skill') {
    const args = execution.arguments;
    const requested = isPlainObject(args) && typeof args.name === 'string' ? args.name : undefined;
    if (requested === undefined) return undefined;
    const wanted = requested.toLowerCase();
    const skills = Array.isArray(catalog.skills) ? catalog.skills : [];
    let matched = false;
    for (const variant of skills) {
      if (!isPlainObject(variant) || typeof variant.name !== 'string' || variant.name.toLowerCase() !== wanted) continue;
      matched = true;
      if (cellEnabled(variant, id)) return undefined;
    }
    if (!matched) return undefined;
    return `Skill "${requested}" is disabled for engine "${id}" in the Skills Console capability policy.`;
  }

  if (name.startsWith('mcp__')) {
    const mcps = Array.isArray(catalog.mcp) ? catalog.mcp : [];
    const matched = [];
    for (const variant of mcps) {
      if (!isPlainObject(variant) || variant.origin !== 'dsh') continue;
      if (typeof variant.name !== 'string' || variant.name === '') continue;
      if (!name.startsWith(`mcp__${variant.name}__`)) continue;
      matched.push(variant);
    }
    if (matched.length === 0) return undefined;
    for (const variant of matched) {
      if (cellEnabled(variant, id)) return undefined;
    }
    return `MCP server "${matched[0].name}" is disabled for engine "${id}" in the Skills Console capability policy.`;
  }

  return undefined;
}

/** Alias: guard one ToolExecution. */
export const guardToolExecution = guardReason;
