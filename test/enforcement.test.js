// Policy enforcement helpers and plugin wiring: catalog fallback, pre-step filtering, tool guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fsp } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  defaultCatalogFile,
  enabledSkillNames,
  filterPreStepMessages,
  guardReason,
  guardToolExecution,
  normalizeEngine,
  readCapabilityCatalogSync,
} from '../src/enforcement.js';
import { CapabilityService } from '../src/capabilities.js';
import * as plugin from '../index.js';

const EXTERNAL_ENGINES = [
  'claude-code',
  'codex',
  'pi',
  'antigravity',
  'grok-build',
  'opencode',
  'kimi-code',
  'zcode',
  'oh-my-pi',
  'minimax-code',
];
const CATALOG_ENGINES = ['dsh', ...EXTERNAL_ENGINES];

function cells(enabledFor = {}) {
  const result = {};
  for (const [engine, enabled] of Object.entries(enabledFor)) {
    result[engine] = { supported: true, controllable: true, baseline: enabled, enabled, overridden: false };
  }
  return result;
}

function skill(name, options = {}) {
  const { description = `Use ${name}.`, origin = 'dsh', engines = { dsh: true }, valid = true } = options;
  return {
    id: `sk_${name}`,
    name,
    description,
    hash: `hash-${name}`,
    origin,
    valid,
    injectable: true,
    virtual: false,
    bindings: [],
    engines: cells(engines),
  };
}

function mcp(name, options = {}) {
  const { origin = 'dsh', engines = { dsh: true } } = options;
  return {
    id: `mc_${name}`,
    name,
    transport: 'stdio',
    fingerprint: `fp-${name}`,
    origin,
    bindings: [{ engine: origin === 'dsh' ? 'dsh' : 'claude-code', source: 'user', label: name, origin }],
    engines: cells(engines),
  };
}

function catalogOf({ skills = [], mcp: mcps = [] } = {}) {
  return {
    schemaVersion: 1,
    revision: 1,
    generatedAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    engines: CATALOG_ENGINES.map((id) => ({ id, name: id, kind: id === 'dsh' ? 'native' : 'external' })),
    skills,
    mcp: mcps,
    summary: {},
  };
}

async function tempDir(t) {
  const dir = await fsp.mkdtemp(path.join(tmpdir(), 'dsh-enforcement-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeCatalog(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2), 'utf8');
}

function catalogMessage({
  entries,
  update = false,
  incomplete = false,
  id = 'm-catalog',
  text = 'OLD CATALOG TEXT',
  extraSource = {},
} = {}) {
  return {
    id,
    role: 'user',
    content: [{ type: 'text', text }],
    source: {
      kind: 'skill-catalog',
      form: 'catalog',
      entries,
      ...(update ? { update: true } : {}),
      ...(incomplete ? { incomplete: true } : {}),
      ...extraSource,
    },
  };
}

function invocationMessage(name, id = `m-invoke-${name}`) {
  return {
    id,
    role: 'user',
    content: [{ type: 'text', text: `INVOKE ${name}` }],
    source: { kind: 'skill-invocation', name, form: 'instructions' },
  };
}

// ---------------------------------------------------------------- catalog reader / normalizer

test('catalog reader: missing, corrupt, and non-v1 files fall back to undefined', async (t) => {
  const dir = await tempDir(t);
  const file = defaultCatalogFile(dir);
  assert.equal(file, path.join(dir, 'catalog.json'));
  assert.equal(readCapabilityCatalogSync(file), undefined);
  assert.equal(readCapabilityCatalogSync(path.join(dir, 'no-such-dir', 'catalog.json')), undefined);

  await writeCatalog(file, '{ broken json');
  assert.equal(readCapabilityCatalogSync(file), undefined);

  await writeCatalog(file, JSON.stringify([1, 2, 3]));
  assert.equal(readCapabilityCatalogSync(file), undefined);

  await writeCatalog(file, JSON.stringify({ schemaVersion: 2, skills: [], mcp: [] }));
  assert.equal(readCapabilityCatalogSync(file), undefined);

  await writeCatalog(file, JSON.stringify({ schemaVersion: '1', skills: [], mcp: [] }));
  assert.equal(readCapabilityCatalogSync(file), undefined);

  await writeCatalog(file, JSON.stringify({ schemaVersion: 1, skills: { review: true }, mcp: [] }));
  assert.equal(readCapabilityCatalogSync(file), undefined);

  await writeCatalog(file, JSON.stringify({ schemaVersion: 1, skills: [], mcp: 'nope' }));
  assert.equal(readCapabilityCatalogSync(file), undefined);

  const first = catalogOf({ skills: [skill('review', { description: 'First' })] });
  await writeCatalog(file, first);
  assert.deepEqual(readCapabilityCatalogSync(file), first);

  // Immediate rewrites must not serve a stale snapshot.
  const second = catalogOf({ skills: [skill('deploy', { description: 'Second' })] });
  await writeCatalog(file, second);
  assert.deepEqual(readCapabilityCatalogSync(file), second);

  await writeCatalog(file, '\ufeff' + JSON.stringify(second));
  assert.deepEqual(readCapabilityCatalogSync(file), second);
});

test('normalizeEngine maps the native binding and empty values to dsh', () => {
  assert.equal(normalizeEngine('deepseek-harness'), 'dsh');
  assert.equal(normalizeEngine(''), 'dsh');
  assert.equal(normalizeEngine('   '), 'dsh');
  assert.equal(normalizeEngine(undefined), 'dsh');
  assert.equal(normalizeEngine(null), 'dsh');
  assert.equal(normalizeEngine('dsh'), 'dsh');
  for (const engine of EXTERNAL_ENGINES) assert.equal(normalizeEngine(engine), engine);
});

test('enabledSkillNames collects lowercased enabled names only', () => {
  const catalog = catalogOf({
    skills: [
      skill('Review', { engines: { dsh: true, codex: true } }),
      skill('Hidden', { engines: { dsh: false, codex: true } }),
      skill('CodexOnly', { engines: { codex: true, 'claude-code': true } }),
      { name: 'Broken' },
      42,
      null,
    ],
  });
  assert.deepEqual([...enabledSkillNames(catalog, 'dsh')], ['review']);
  assert.deepEqual([...enabledSkillNames(catalog, 'deepseek-harness')], ['review']);
  assert.deepEqual([...enabledSkillNames(catalog, 'codex')].sort(), ['codexonly', 'hidden', 'review']);
  assert.deepEqual([...enabledSkillNames(catalog, 'claude-code')], ['codexonly']);
  assert.equal(enabledSkillNames(catalog, 'unknown-engine').size, 0);
  assert.equal(enabledSkillNames(undefined, 'dsh').size, 0);
  assert.equal(enabledSkillNames(null, 'dsh').size, 0);
});

// ---------------------------------------------------------------- pre-step filtering

test('filterPreStepMessages: missing catalog or non-array messages fall back unchanged', () => {
  const entries = [{ name: 'hidden', description: 'Hidden' }];
  const messages = [
    catalogMessage({ entries }),
    invocationMessage('hidden'),
    { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] },
  ];
  for (const missing of [undefined, null, { schemaVersion: 2 }]) {
    assert.equal(filterPreStepMessages(messages, 'dsh', missing), messages);
    assert.equal(filterPreStepMessages(messages, 'codex', missing), messages);
  }
  const catalog = catalogOf({ skills: [skill('review')] });
  assert.equal(filterPreStepMessages(undefined, 'dsh', catalog), undefined);
  assert.equal(filterPreStepMessages(null, 'dsh', catalog), null);
  assert.deepEqual(filterPreStepMessages(messages, 'dsh', catalog, { enabledNames: ['review'] }), [messages[2]]);
});

test('filterPreStepMessages: an all-enabled dsh catalog stays untouched', () => {
  const entries = [
    { name: 'review', description: 'Review changes' },
    { name: 'deploy', description: 'Deploy safely' },
  ];
  const catalog = catalogOf({ skills: [skill('review'), skill('deploy')] });
  const message = catalogMessage({ entries });
  const messages = [message, invocationMessage('review')];
  const before = JSON.stringify(messages);
  const result = filterPreStepMessages(messages, 'dsh', catalog);
  assert.equal(result, messages);
  assert.equal(result[0], message);
  assert.equal(JSON.stringify(messages), before);
});

test('filterPreStepMessages: disabled dsh entries are removed and a changed catalog is rebuilt', () => {
  const keepEntry = { name: 'review', description: 'Review <changes> & more' };
  const dropEntry = { name: 'hidden', description: 'Hidden & dangerous' };
  const catalog = catalogOf({
    skills: [skill('review'), skill('hidden', { engines: { dsh: false } })],
  });
  const original = catalogMessage({
    id: 'm-cat',
    entries: [keepEntry, dropEntry],
    text: 'ORIGINAL TEXT',
    extraSource: { persisted: 'yes' },
  });
  original.extra = 'keep-me';
  const enabled = invocationMessage('Review', 'm-enabled');
  const disabled = invocationMessage('HIDDEN', 'm-disabled');
  const user = { id: 'm-user', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } };
  const messages = [original, enabled, disabled, user];
  const snapshot = JSON.stringify(messages);

  const result = filterPreStepMessages(messages, 'dsh', catalog);
  assert.notEqual(result, messages);
  assert.equal(JSON.stringify(messages), snapshot, 'input messages are never mutated');
  assert.equal(result.length, 3);
  const rebuilt = result[0];
  assert.notEqual(rebuilt, original);
  assert.equal(rebuilt.id, 'm-cat');
  assert.equal(rebuilt.role, 'user');
  assert.equal(rebuilt.extra, 'keep-me');
  assert.equal(rebuilt.source.kind, 'skill-catalog');
  assert.equal(rebuilt.source.form, 'catalog');
  assert.equal(rebuilt.source.persisted, 'yes');
  assert.notEqual(rebuilt.source, original.source);
  assert.deepEqual(rebuilt.source.entries, [keepEntry]);
  assert.equal(rebuilt.source.entries[0], keepEntry);
  assert.equal(original.source.entries.length, 2);
  assert.equal(original.source.entries[1], dropEntry);
  assert.ok(Array.isArray(rebuilt.content));
  assert.equal(rebuilt.content.length, 1);
  assert.equal(rebuilt.content[0].type, 'text');
  const text = rebuilt.content[0].text;
  assert.ok(text.startsWith('<system-reminder>\n'));
  assert.ok(text.endsWith('\n</system-reminder>'));
  assert.match(text, /A skill is a reusable set of task-specific instructions\. The following skills are available in this session:/);
  assert.match(text, /<available_skills>\n- `review`: Review &lt;changes&gt; &amp; more\n<\/available_skills>/);
  assert.match(text, /call the `skill` tool with the exact skill name before taking task actions/);
  assert.match(text, /do not call the `skill` tool again for that skill/);
  assert.equal(text.includes('Hidden'), false);
  assert.equal(text.includes('ORIGINAL TEXT'), false);
  assert.equal(result[1], enabled, 'enabled invocation is kept case-insensitively');
  assert.equal(result[2], user);
});

test('filterPreStepMessages: changed replacement catalogs keep the update wording', () => {
  const keep = { name: 'review', description: 'Review changes' };
  const drop = { name: 'hidden', description: 'Hidden' };
  const catalog = catalogOf({
    skills: [skill('review'), skill('hidden', { engines: { dsh: false } })],
  });
  const message = catalogMessage({ entries: [keep, drop], update: true, text: 'OLD UPDATE' });
  const result = filterPreStepMessages([message], 'dsh', catalog);
  assert.equal(result.length, 1);
  const rebuilt = result[0];
  assert.equal(rebuilt.source.update, true);
  assert.deepEqual(rebuilt.source.entries, [keep]);
  const text = rebuilt.content[0].text;
  assert.match(
    text,
    /The available skill catalog changed\. This complete catalog replaces every earlier available-skills list in this session:/,
  );
  assert.match(text, /Use only names in this replacement catalog\./);
  assert.equal(text.includes('A skill is a reusable set of task-specific instructions.'), false);
  assert.equal(text.includes('Hidden'), false);

  const incomplete = catalogMessage({ entries: [keep, drop], incomplete: true, id: 'm-incomplete' });
  const incompleteResult = filterPreStepMessages([incomplete], 'dsh', catalog);
  assert.match(incompleteResult[0].content[0].text, /Some skills could not be checked\./);
});

test('filterPreStepMessages: fully disabled catalogs are dropped and malformed sources pass through', () => {
  const entries = [
    { name: 'review', description: 'Review' },
    { name: 'hidden', description: 'Hidden' },
  ];
  const catalog = catalogOf({
    skills: [skill('review', { engines: { dsh: false } }), skill('hidden', { engines: { dsh: false } })],
  });
  const initial = catalogMessage({ entries });
  const update = catalogMessage({ entries, update: true, id: 'm-update' });
  const invocation = invocationMessage('review');
  const user = { id: 'm-user', role: 'user', content: [], source: { kind: 'user' } };
  const oddKind = { id: 'm-odd', role: 'user', content: [], source: { kind: 42 } };
  const noSource = { id: 'm-nosource', role: 'user', content: [] };
  const nullSource = { id: 'm-null', role: 'user', content: [], source: null };
  const result = filterPreStepMessages(
    [initial, update, invocation, user, oddKind, noSource, nullSource, 'plain'],
    'dsh',
    catalog,
  );
  assert.deepEqual(result, [user, oddKind, noSource, nullSource, 'plain']);
  assert.equal(result[0], user);
  assert.equal(result[1], oddKind);
  assert.equal(result[4], 'plain');
  assert.equal(filterPreStepMessages([initial], 'dsh', catalog).length, 0);

  const malformed = { id: 'm-malformed', role: 'user', content: [], source: { kind: 'skill-catalog', form: 'catalog' } };
  const kept = filterPreStepMessages([malformed], 'dsh', catalog);
  assert.equal(kept[0], malformed);
});

test('filterPreStepMessages: external engines drop the catalog and filter invocations per engine', () => {
  const entries = [
    { name: 'review', description: 'Review' },
    { name: 'hidden', description: 'Hidden' },
    { name: 'claude-only', description: 'Claude only' },
  ];
  const catalog = catalogOf({
    skills: [
      skill('review', { engines: { dsh: true, codex: true, 'claude-code': true } }),
      skill('hidden', { engines: { dsh: true, codex: false } }),
      skill('claude-only', { engines: { dsh: false, 'claude-code': true } }),
    ],
  });
  const cat = catalogMessage({ entries });
  const cat2 = catalogMessage({ entries, update: true, id: 'm-cat2' });
  const review = invocationMessage('review');
  const hidden = invocationMessage('hidden');
  const claudeOnly = invocationMessage('claude-only');
  const user = { id: 'm-user', role: 'user', content: [{ type: 'text', text: 'hi' }], source: { kind: 'user' } };
  const messages = [cat, cat2, review, hidden, claudeOnly, user];

  const codex = filterPreStepMessages(messages, 'codex', catalog);
  assert.deepEqual(codex, [review, user]);
  assert.equal(codex[0], review);
  assert.equal(codex[1], user);

  const claude = filterPreStepMessages(messages, 'claude-code', catalog);
  assert.deepEqual(claude, [review, claudeOnly, user]);

  const future = filterPreStepMessages(messages, 'future-engine', catalog);
  assert.deepEqual(future, [user]);

  // deepseek-harness is the native engine: its catalog is filtered, not dropped.
  const nativeCat = catalogMessage({ entries, id: 'm-cat-native' });
  const native = filterPreStepMessages([nativeCat, review, hidden, claudeOnly], 'deepseek-harness', catalog);
  assert.equal(native.length, 3);
  assert.notEqual(native[0], nativeCat);
  assert.deepEqual(native[0].source.entries, [entries[0], entries[1]]);
  assert.equal(native[1], review);
  assert.equal(native[2], hidden);
});

// ---------------------------------------------------------------- tool guard

test('guardReason: skill and MCP guards follow enabled cells and ignore unknown tools', () => {
  const catalog = catalogOf({
    skills: [
      skill('review', { engines: { dsh: true, codex: true } }),
      skill('hidden', { engines: { dsh: false, codex: true } }),
      skill('claude-only', { engines: { dsh: false, 'claude-code': true } }),
      skill('dual', { engines: { dsh: false, codex: false }, origin: 'external' }),
      skill('dual', { engines: { dsh: true, codex: false }, origin: 'external' }),
      skill('blocked', { engines: { dsh: false }, origin: 'external' }),
      skill('blocked', { engines: { dsh: false }, origin: 'external' }),
    ],
    mcp: [
      mcp('github', { engines: { dsh: true, codex: false } }),
      mcp('git', { engines: { dsh: false } }),
      mcp('linear', { engines: { dsh: false, codex: true, 'claude-code': true } }),
      mcp('native-only', { origin: 'claude-code', engines: { dsh: false, 'claude-code': false } }),
      mcp('dupe', { engines: { dsh: false, codex: false } }),
      mcp('dupe', { engines: { dsh: true, codex: false } }),
    ],
  });
  const agent = { session: {} };
  const exec = (name, args, who = agent) => ({ callId: 'call-1', name, arguments: args, agent: who });

  assert.equal(guardReason(exec('skill', { name: 'review' }), 'dsh', catalog), undefined);
  const deniedSkill = guardReason(exec('skill', { name: 'hidden' }), 'dsh', catalog);
  assert.equal(typeof deniedSkill, 'string');
  assert.match(deniedSkill, /hidden/);
  assert.match(deniedSkill, /disabled/i);
  assert.match(deniedSkill, /dsh/);
  assert.match(guardReason(exec('skill', { name: 'HIDDEN' }), 'dsh', catalog), /disabled/i);
  assert.match(guardReason(exec('skill', { name: 'hidden' }), 'deepseek-harness', catalog), /disabled/i);
  assert.equal(guardReason(exec('skill', { name: 'hidden' }), 'codex', catalog), undefined);
  assert.equal(guardReason(exec('skill', { name: 'claude-only' }), 'claude-code', catalog), undefined);
  assert.match(guardReason(exec('skill', { name: 'claude-only' }), 'dsh', catalog), /disabled/i);
  assert.equal(guardReason(exec('skill', { name: 'dual' }), 'dsh', catalog), undefined, 'any enabled variant allows the name');
  assert.match(guardReason(exec('skill', { name: 'dual' }), 'codex', catalog), /disabled/i);
  assert.match(guardReason(exec('skill', { name: 'blocked' }), 'dsh', catalog), /disabled/i);

  // Unknown skills and invalid arguments are never blocked.
  assert.equal(guardReason(exec('skill', { name: 'brand-new' }), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('skill', {}), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('skill', { name: 42 }), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('skill', null), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('skill', undefined), 'dsh', catalog), undefined);

  assert.equal(guardReason(exec('mcp__github__create_issue'), 'dsh', catalog), undefined);
  const deniedMcp = guardReason(exec('mcp__github__create_issue'), 'codex', catalog);
  assert.equal(typeof deniedMcp, 'string');
  assert.match(deniedMcp, /github/);
  assert.match(deniedMcp, /disabled/i);
  assert.match(deniedMcp, /codex/);
  assert.match(guardReason(exec('mcp__linear__list_issues'), 'dsh', catalog), /linear/);
  assert.equal(guardReason(exec('mcp__linear__list_issues'), 'codex', catalog), undefined);
  assert.equal(guardReason(exec('mcp__dupe__ping'), 'dsh', catalog), undefined, 'any enabled DSH MCP variant allows the server');
  assert.match(guardReason(exec('mcp__dupe__ping'), 'codex', catalog), /dupe/);
  // `git` is disabled but must not match the longer `github` server name.
  assert.equal(guardReason(exec('mcp__github__create_issue'), 'dsh', catalog), undefined);
  // Unknown servers, non-DSH-origin servers, other tools and malformed names are never blocked.
  assert.equal(guardReason(exec('mcp__unknown__ping'), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('mcp__native-only__ping'), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('bash', { command: 'ls' }), 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('mcp__github'), 'dsh', catalog), undefined);
  assert.equal(guardReason({ name: 42, arguments: {}, agent }, 'dsh', catalog), undefined);

  // Missing catalog or no agent: legacy pass-through.
  for (const name of ['skill', 'mcp__github__create_issue']) {
    const args = name === 'skill' ? { name: 'hidden' } : {};
    assert.equal(guardReason(exec(name, args), 'dsh', undefined), undefined);
    assert.equal(guardReason({ name, arguments: args, agent: undefined }, 'dsh', catalog), undefined);
    assert.equal(guardReason(exec(name, args, null), 'dsh', catalog), undefined);
    assert.equal(guardReason({ name, arguments: args }, 'dsh', catalog), undefined);
    assert.equal(guardToolExecution({ name, arguments: args, agent: undefined }, 'dsh', catalog), undefined);
  }
  assert.equal(guardReason(null, 'dsh', catalog), undefined);
  assert.equal(guardReason(undefined, 'dsh', catalog), undefined);
  assert.equal(guardReason(exec('skill', { name: 'hidden' }), 'dsh', { schemaVersion: 1 }), undefined);
  assert.equal(
    guardReason(exec('skill', { name: 'hidden' }), 'dsh', {
      schemaVersion: 2,
      skills: [skill('hidden', { engines: { dsh: false } })],
    }),
    undefined,
  );
  assert.equal(guardToolExecution, guardReason);
});

// ---------------------------------------------------------------- index.apply wiring

function makeTools() {
  const guards = [];
  return {
    guards,
    guard(guard) {
      guards.push(guard);
      return () => {};
    },
  };
}

function pluginContext({ bindings = new Map(), tools, toolsViaGet = false, withOn = true, withGet = true } = {}) {
  const state = { routes: [], listeners: [], effects: [], tools };
  const services = { harness: { bindingOf: (session) => bindings.get(session) ?? null } };
  if (tools && toolsViaGet) services.tools = tools;
  const ctx = {
    webServer: {
      register(route) {
        state.routes.push(route);
        return () => {};
      },
    },
    effect(fn, label) {
      state.effects.push(label);
      return fn();
    },
  };
  if (withGet) ctx.get = (name) => services[name];
  if (withOn) {
    ctx.on = (event, listener, options) => {
      state.listeners.push({ event, listener, options });
    };
  }
  if (tools && !toolsViaGet) ctx.tools = tools;
  return { ctx, state, services };
}

function pluginConfig(dir) {
  return {
    dshHome: path.join(dir, 'dsh-home'),
    libraryDir: path.join(dir, 'library'),
    agentsHome: path.join(dir, 'agents'),
    storageDir: path.join(dir, 'storage'),
    dshProfileDir: path.join(dir, 'profile'),
    engineRoots: Object.fromEntries(EXTERNAL_ENGINES.map((id) => [id, null])),
  };
}

function stubGetCapabilities(t, impl) {
  const original = CapabilityService.prototype.getCapabilities;
  CapabilityService.prototype.getCapabilities = impl;
  t.after(() => {
    CapabilityService.prototype.getCapabilities = original;
  });
}

function captureWarnings(t) {
  const original = console.warn;
  const warnings = [];
  console.warn = (...args) => {
    warnings.push(args);
  };
  t.after(() => {
    console.warn = original;
  });
  return warnings;
}

test('plugin.apply: pre-step filtering and tool guard follow bindings and live catalog changes', async (t) => {
  const dir = await tempDir(t);
  const warnings = captureWarnings(t);
  let getCapabilitiesCalls = 0;
  stubGetCapabilities(t, async function () {
    getCapabilitiesCalls += 1;
    return { ok: true };
  });

  const bindings = new Map();
  const nativeSession = { id: 'session-native' };
  const codexSession = { id: 'session-codex' };
  bindings.set(nativeSession, { engine: 'deepseek-harness' });
  bindings.set(codexSession, { engine: 'codex' });
  const nativeAgent = { session: nativeSession };
  const codexAgent = { session: codexSession };
  const unboundAgent = { session: { id: 'session-unbound' } };

  const tools = makeTools();
  const { ctx, state } = pluginContext({ bindings, tools, toolsViaGet: true });
  const config = pluginConfig(dir);
  plugin.apply(ctx, config);

  assert.equal(getCapabilitiesCalls, 1, 'apply kicks off a catalog build');
  assert.ok(state.routes.some((route) => route.path === '/skills-console/api' && route.auth === 'required'));
  assert.ok(state.effects.includes('skills-console: API'));
  assert.ok(state.effects.includes('skills-console: capability guard'));
  assert.equal(tools.guards.length, 1);
  const preStep = state.listeners.find((entry) => entry.event === 'agent/pre-step');
  assert.ok(preStep, 'registers the pre-step listener');
  assert.equal(typeof preStep.listener, 'function');
  assert.deepEqual(preStep.options, { prepend: true });
  const guard = tools.guards[0];

  const catalogFile = path.join(config.storageDir, 'catalog.json');
  const reviewEntry = { name: 'review', description: 'Review changes' };
  const hiddenEntry = { name: 'hidden', description: 'Hidden skill' };
  const github = mcp('github', { engines: { dsh: true, codex: false } });
  const linear = mcp('linear', { engines: { dsh: false, codex: true } });
  const writeFixture = (reviewOn, hiddenOn) =>
    writeCatalog(
      catalogFile,
      catalogOf({
        skills: [
          skill('review', { description: 'Review changes', engines: { dsh: reviewOn, codex: true } }),
          skill('hidden', { description: 'Hidden skill', engines: { dsh: hiddenOn, codex: false } }),
        ],
        mcp: [github, linear],
      }),
    );
  await writeFixture(true, false);

  const runPreStep = async (agent, decision) => {
    let nextCalls = 0;
    const result = await preStep.listener(
      { agent, signal: new AbortController().signal },
      async () => {
        nextCalls += 1;
        return decision;
      },
    );
    assert.equal(nextCalls, 1, 'the wrapper calls next exactly once');
    return result;
  };

  const userMsg = { id: 'm-user', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } };
  const keepInvocation = invocationMessage('review');
  const dropInvocation = invocationMessage('hidden');

  const catalogMsg = catalogMessage({ entries: [reviewEntry, hiddenEntry] });
  const nativeDecision = {
    kind: 'enter',
    messages: [catalogMsg, keepInvocation, dropInvocation, userMsg],
    startsRequestSeries: true,
    step: 3,
  };
  const nativeResult = await runPreStep(nativeAgent, nativeDecision);
  assert.notEqual(nativeResult, nativeDecision);
  assert.equal(nativeResult.kind, 'enter');
  assert.equal(nativeResult.startsRequestSeries, true);
  assert.equal(nativeResult.step, 3);
  assert.equal(nativeDecision.messages.length, 4, 'the original decision is not mutated');
  assert.equal(nativeDecision.messages[0], catalogMsg);
  assert.equal(nativeResult.messages.length, 3);
  assert.notEqual(nativeResult.messages[0], catalogMsg);
  assert.deepEqual(nativeResult.messages[0].source.entries, [reviewEntry]);
  assert.equal(nativeResult.messages[1], keepInvocation);
  assert.equal(nativeResult.messages[2], userMsg);
  assert.match(nativeResult.messages[0].content[0].text, /Review changes/);
  assert.equal(nativeResult.messages[0].content[0].text.includes('Hidden skill'), false);

  const codexDecision = {
    kind: 'enter',
    messages: [catalogMessage({ id: 'm-cat-codex', entries: [reviewEntry, hiddenEntry] }), keepInvocation, dropInvocation, userMsg],
  };
  const codexResult = await runPreStep(codexAgent, codexDecision);
  assert.deepEqual(codexResult.messages, [keepInvocation, userMsg]);

  const unboundDecision = {
    kind: 'enter',
    messages: [catalogMessage({ id: 'm-cat-unbound', entries: [reviewEntry, hiddenEntry] }), keepInvocation, dropInvocation],
  };
  const unboundResult = await runPreStep(unboundAgent, unboundDecision);
  assert.equal(unboundResult.messages.length, 2);
  assert.deepEqual(unboundResult.messages[0].source.entries, [reviewEntry]);

  const stableDecision = {
    kind: 'enter',
    messages: [catalogMessage({ id: 'm-cat-stable', entries: [reviewEntry] }), keepInvocation, userMsg],
  };
  assert.equal(await runPreStep(nativeAgent, stableDecision), stableDecision, 'unchanged decisions keep identity');

  const rejected = { kind: 'reject', reason: 'no input' };
  assert.equal(await runPreStep(nativeAgent, rejected), rejected, 'non-enter decisions pass through');

  const exec = (agent, name, args = {}) => ({
    callId: 'call-1',
    rootCallId: 'root-1',
    name,
    arguments: args,
    agent,
    signal: new AbortController().signal,
  });
  const deniedSkill = guard(exec(nativeAgent, 'skill', { name: 'hidden' }));
  assert.equal(typeof deniedSkill, 'string');
  assert.match(deniedSkill, /hidden/);
  assert.match(deniedSkill, /disabled/i);
  assert.equal(guard(exec(nativeAgent, 'skill', { name: 'review' })), undefined);
  assert.match(guard(exec(codexAgent, 'mcp__github__create_issue')), /github/);
  assert.equal(guard(exec(codexAgent, 'mcp__linear__list_issues')), undefined);
  assert.match(guard(exec(nativeAgent, 'mcp__linear__list_issues')), /linear/);
  assert.equal(guard(exec(nativeAgent, 'mcp__github__create_issue')), undefined);
  assert.equal(guard(exec(nativeAgent, 'mcp__never_scanned__tool')), undefined);
  assert.equal(guard(exec(nativeAgent, 'bash', { command: 'echo ok' })), undefined);
  assert.equal(guard(exec(unboundAgent, 'skill', { name: 'hidden' })), deniedSkill, 'unbound sessions read the dsh policy');
  assert.equal(guard(exec(undefined, 'skill', { name: 'hidden' })), undefined, 'execs without an agent are never denied');
  assert.equal(guard(null), undefined);
  const brokenAgent = {
    get session() {
      throw new Error('session unavailable');
    },
  };
  assert.match(guard(exec(brokenAgent, 'skill', { name: 'hidden' })), /hidden/, 'binding lookup failures fall back to dsh');

  // The guard rereads catalog.json on every call.
  await writeFixture(true, true);
  assert.equal(guard(exec(nativeAgent, 'skill', { name: 'hidden' })), undefined);
  assert.match(guard(exec(codexAgent, 'skill', { name: 'hidden' })), /hidden/);
  await writeFixture(false, true);
  assert.match(guard(exec(nativeAgent, 'skill', { name: 'review' })), /review/);

  // A broken or missing catalog falls back to legacy behavior.
  await writeCatalog(catalogFile, '{ not json');
  assert.equal(guard(exec(nativeAgent, 'skill', { name: 'review' })), undefined);
  const staleDecision = { kind: 'enter', messages: [catalogMsg, keepInvocation, dropInvocation] };
  assert.equal(await runPreStep(nativeAgent, staleDecision), staleDecision);
  await fsp.rm(catalogFile);
  assert.equal(guard(exec(nativeAgent, 'skill', { name: 'review' })), undefined);

  // Internal failures never escape into the tool call or the step.
  await writeFixture(true, false);
  const hostileExec = {
    get agent() {
      return nativeAgent;
    },
    get name() {
      throw new Error('tool name unavailable');
    },
  };
  assert.equal(guard(hostileExec), undefined);
  const hostileDecision = { kind: 'enter' };
  Object.defineProperty(hostileDecision, 'messages', {
    get() {
      throw new Error('messages unavailable');
    },
  });
  assert.equal(await runPreStep(nativeAgent, hostileDecision), hostileDecision);
  assert.ok(warnings.some((args) => String(args[0]).includes('capability guard failed')));
  assert.ok(warnings.some((args) => String(args[0]).includes('capability pre-step filter failed')));
});

test('plugin.apply: the catalog build runs in the background and failures never escape', async (t) => {
  const dir = await tempDir(t);
  const warnings = captureWarnings(t);
  let calls = 0;
  let mode = 'reject';
  stubGetCapabilities(t, () => {
    calls += 1;
    if (mode === 'reject') return Promise.reject(new Error('catalog scan failed'));
    if (mode === 'sync-throw') throw new Error('catalog scan threw');
    if (mode === 'pending') return new Promise(() => {});
    return undefined;
  });
  const config = pluginConfig(dir);

  // Rejected promise: apply still returns and registers its hooks.
  mode = 'reject';
  const first = pluginContext({ tools: makeTools(), toolsViaGet: true });
  assert.doesNotThrow(() => plugin.apply(first.ctx, config));
  assert.deepEqual(first.state.effects, ['skills-console: API', 'skills-console: capability guard']);
  assert.ok(first.state.listeners.some((entry) => entry.event === 'agent/pre-step'));
  assert.equal(first.state.tools.guards.length, 1);
  assert.equal(warnings.length, 0, 'the rejection is handled after apply returns');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(warnings.length, 1);
  assert.match(String(warnings[0][0]), /capability catalog build failed/);
  assert.match(String(warnings[0][1]?.message), /catalog scan failed/);

  // Synchronous throw: caught inside apply and reported the same way.
  mode = 'sync-throw';
  const second = pluginContext({});
  assert.doesNotThrow(() => plugin.apply(second.ctx, config));
  assert.equal(warnings.length, 2);
  assert.match(String(warnings[1][1]?.message), /catalog scan threw/);

  // A never-settling or non-promise return must not block or break apply.
  mode = 'pending';
  const third = pluginContext({});
  plugin.apply(third.ctx, config);
  assert.ok(third.state.routes.some((route) => route.path === '/skills-console/api'));
  mode = 'plain';
  const fourth = pluginContext({});
  assert.doesNotThrow(() => plugin.apply(fourth.ctx, config));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(warnings.length, 2, 'pending and non-promise results add no warnings');
  assert.equal(calls, 4);
});

test('plugin.apply: tolerates stubs without ctx.get/on/tools and falls back to ctx.tools', async (t) => {
  const dir = await tempDir(t);
  const warnings = captureWarnings(t);
  stubGetCapabilities(t, async function () {
    return {};
  });
  const config = pluginConfig(dir);

  // Only the services the original plugin required.
  let routes = 0;
  const minimal = {
    webServer: {
      register() {
        routes += 1;
        return () => {};
      },
    },
    effect(fn) {
      return fn();
    },
  };
  assert.doesNotThrow(() => plugin.apply(minimal, config));
  assert.equal(routes, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(warnings.length, 0);

  // Without ctx.get, tools come from ctx.tools and the engine falls back to dsh.
  const tools = makeTools();
  const listeners = [];
  const effects = [];
  const ctx = {
    webServer: { register: () => () => {} },
    effect(fn, label) {
      effects.push(label);
      return fn();
    },
    on(event, listener, options) {
      listeners.push({ event, listener, options });
    },
    tools,
  };
  plugin.apply(ctx, config);
  assert.ok(effects.includes('skills-console: capability guard'));
  assert.equal(tools.guards.length, 1);
  assert.ok(listeners.some((entry) => entry.event === 'agent/pre-step'));

  const catalogFile = path.join(config.storageDir, 'catalog.json');
  await writeCatalog(
    catalogFile,
    catalogOf({
      skills: [skill('hidden', { engines: { dsh: false } })],
      mcp: [mcp('github', { engines: { dsh: false } })],
    }),
  );
  assert.match(tools.guards[0]({ name: 'skill', arguments: { name: 'hidden' }, agent: {} }), /hidden/);
  assert.match(tools.guards[0]({ name: 'mcp__github__create_issue', arguments: {}, agent: {} }), /github/);
});
