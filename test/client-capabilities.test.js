import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

const ENGINE_IDS = ['dsh', 'claude-code', 'codex', 'pi', 'antigravity', 'grok-build', 'opencode', 'kimi-code', 'zcode', 'oh-my-pi', 'minimax-code'];
const ENGINE_NAMES = ['DeepSeek Harness', 'Claude Code', 'Codex', 'Pi', 'Antigravity', 'Grok Build', 'OpenCode', 'Kimi Code', 'ZCode', 'Oh My Pi', 'MiniMax Code'];

function clone(value) {
  return structuredClone(value);
}

function makeEngines() {
  return ENGINE_IDS.map((id, index) => ({ id, name: ENGINE_NAMES[index], kind: index === 0 ? 'native' : 'external' }));
}

function baseCell(overrides) {
  return Object.assign({ supported: true, controllable: true, baseline: true, enabled: true, overridden: false }, overrides || {});
}

function makeVariantEngines(overridesByEngine, fallback) {
  const engines = {};
  for (const id of ENGINE_IDS) {
    engines[id] = baseCell(Object.assign({}, fallback || {}, (overridesByEngine || {})[id] || {}));
  }
  return engines;
}

function makeCatalog() {
  return {
    ok: true,
    generatedAt: '2026-12-19T00:00:00.000Z',
    storageDir: 'D:\\storages\\dsh-skills-console',
    engines: makeEngines(),
    skills: [
      {
        id: 'skill:code-review',
        name: 'code-review',
        description: 'Review code changes before merge.',
        conflict: true,
        duplicateCount: 4,
        variants: [
          {
            id: 'sk_ab12cd34ef56',
            name: 'code-review',
            description: 'Review code changes before merge.',
            hash: 'ab12cd34ef56',
            origin: 'external',
            bindings: [
              { engine: 'claude-code', label: 'Claude Code · 用户技能', path: 'C:\\Users\\me\\.claude\\skills\\code-review\\SKILL.md' },
              { engine: 'codex', label: 'Codex · 用户技能', path: '/home/me/.codex/skills/code-review/SKILL.md' },
            ],
            engines: makeVariantEngines({
              dsh: { controllable: false, reason: 'not_controllable' },
              pi: { baseline: true, enabled: false, overridden: true },
              'oh-my-pi': { supported: false, controllable: false, baseline: false, enabled: false, overridden: false, reason: 'unsupported' },
            }),
          },
          {
            id: 'sk_ff00ee11dd22',
            name: 'code-review',
            description: 'Stricter review checklist for release branches.',
            hash: 'ff00ee11dd22',
            origin: 'external',
            bindings: [{ engine: 'pi', label: 'Pi · 用户技能', path: '/home/me/.pi/skills/code-review/SKILL.md' }],
            engines: makeVariantEngines({}, { baseline: false, enabled: false, overridden: false }),
          },
        ],
      },
      {
        id: 'skill:alpha',
        name: 'alpha',
        description: 'Small helper skill.',
        conflict: false,
        duplicateCount: 1,
        variants: [
          {
            id: 'sk_001122334455',
            name: 'alpha',
            description: 'Small helper skill.',
            hash: '001122334455',
            origin: 'native',
            bindings: [{ engine: 'dsh', label: 'DeepSeek Harness · 内置', path: 'D:\\DSH\\skills\\alpha\\SKILL.md' }],
            engines: makeVariantEngines({}),
          },
        ],
      },
    ],
    mcp: [
      {
        id: 'mcp:github',
        name: 'github',
        conflict: false,
        duplicateCount: 2,
        variants: [
          {
            id: 'mc_1234567890ab',
            name: 'github',
            transport: 'stdio',
            fingerprint: 'fp_1234abcd',
            origin: 'native',
            bindings: [{ engine: 'claude-code', label: 'Claude Code · 用户 MCP', path: '~/.claude.json' }],
            engines: makeVariantEngines({
              dsh: { controllable: false, reason: 'not_controllable' },
              'oh-my-pi': { supported: false, controllable: false, baseline: false, enabled: false, overridden: false, reason: 'unsupported' },
            }),
          },
        ],
      },
    ],
    policy: {},
    summary: {},
  };
}

function makeStatelessReact() {
  return {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: Object.assign({}, props || {}, { children: children.length <= 1 ? children[0] : children }) };
    },
    useState(initial) { return [typeof initial === 'function' ? initial() : initial, () => {}]; },
    useEffect() {},
    useRef(value) { return { current: value }; },
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
  };
}

let importNonce = 0;

async function loadBundle() {
  let loaded = null;
  globalThis.window = { __ModuleLoader__: { load(definition) { loaded = definition; } } };
  try {
    importNonce += 1;
    await import(pathToFileURL(resolve(root, 'client.js')).href + '?capabilities-test=' + importNonce + '-' + Date.now());
  } finally {
    delete globalThis.window;
  }
  assert.ok(loaded, 'client.js calls window.__ModuleLoader__.load');
  return loaded;
}

async function createClient(reactStub) {
  const loaded = await loadBundle();
  const plugin = loaded.factory((specifier) => {
    if (specifier === 'react') return reactStub || makeStatelessReact();
    throw new Error('unexpected client require: ' + specifier);
  });
  let dictionaries = null;
  const registrations = [];
  const ctx = {
    effect(fn) { return fn(); },
    locale: {
      register(namespace, dicts) {
        assert.equal(namespace, 'skillsConsole');
        dictionaries = dicts;
        return () => {};
      },
      bind() { return (key) => key; },
    },
    slots: {
      inject(owner, callback) { return callback(); },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  assert.ok(dictionaries && dictionaries.zh && dictionaries.en, 'registers zh and en dictionaries');
  return { plugin, helpers: plugin.__test, dictionaries, registrations };
}

function translator(dict) {
  return function t(key) {
    return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  };
}

function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (Object.prototype.hasOwnProperty.call(node, 'type') && Object.prototype.hasOwnProperty.call(node, 'props')) {
    visit(node);
    walk(node.props.children, visit);
  }
}

function findAll(node, predicate) {
  const found = [];
  walk(node, (element) => { if (predicate(element)) found.push(element); });
  return found;
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).filter(Boolean).join(' ');
  if (!node || typeof node !== 'object' || !node.props) return '';
  return textOf(node.props.children);
}

// Minimal hook store for exercising useCapabilitiesController without React.
function createHooksHarness() {
  const state = { slots: [], index: 0, pendingEffects: [] };
  function memoValue(fn, deps) {
    const index = state.index++;
    const previous = state.slots[index];
    if (!previous || !deps || !previous.deps || deps.some((dep, k) => dep !== previous.deps[k])) {
      state.slots[index] = { deps: deps ? deps.slice() : null, value: fn() };
    }
    return state.slots[index].value;
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: Object.assign({}, props || {}, { children: children.length <= 1 ? children[0] : children }) };
    },
    useState(initial) {
      const index = state.index++;
      if (!(index in state.slots)) state.slots[index] = typeof initial === 'function' ? initial() : initial;
      return [state.slots[index], (value) => { state.slots[index] = typeof value === 'function' ? value(state.slots[index]) : value; }];
    },
    useRef(value) {
      const index = state.index++;
      if (!(index in state.slots)) state.slots[index] = { current: value };
      return state.slots[index];
    },
    useMemo(fn, deps) { return memoValue(fn, deps); },
    useCallback(fn, deps) { return memoValue(() => fn, deps); },
    useEffect(fn, deps) {
      const index = state.index++;
      const previous = state.slots[index];
      const changed = !previous || !deps || !previous.deps || deps.some((dep, k) => dep !== previous.deps[k]);
      if (!changed) return;
      if (previous && typeof previous.cleanup === 'function') previous.cleanup();
      const entry = { deps: deps ? deps.slice() : null, cleanup: null };
      state.slots[index] = entry;
      state.pendingEffects.push(() => {
        const cleanup = fn();
        entry.cleanup = typeof cleanup === 'function' ? cleanup : null;
      });
    },
  };
  return {
    react,
    render(fn) {
      state.index = 0;
      const result = fn();
      const effects = state.pendingEffects.splice(0);
      for (const run of effects) run();
      return result;
    },
    unmount() {
      for (const slot of state.slots) {
        if (slot && typeof slot.cleanup === 'function') slot.cleanup();
      }
    },
  };
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get(name) { return String(name).toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null; } },
    async json() { return payload; },
  };
}

async function flush() {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
}

function controllerStub(overrides) {
  return Object.assign({
    data: null,
    loading: false,
    error: null,
    refreshing: false,
    pending: {},
    actionError: null,
    ensure() {},
    retry() {},
    refresh() {},
    toggle() {},
    clearActionError() {},
  }, overrides || {});
}

function findVariant(catalog, kind, variantId) {
  const groups = kind === 'mcp' ? catalog.mcp : catalog.skills;
  for (const group of groups) {
    for (const variant of group.variants || []) {
      if (variant.id === variantId) return variant;
    }
  }
  return null;
}

test('client module loads and registers matching zh/en capability dictionaries', async () => {
  const { dictionaries, helpers } = await createClient();
  const zh = dictionaries.zh;
  const en = dictionaries.en;
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'zh and en key sets are identical');
  for (const key of Object.keys(zh)) {
    assert.equal(typeof zh[key], 'string', 'zh copy is a string for ' + key);
    assert.equal(typeof en[key], 'string', 'en copy is a string for ' + key);
    assert.ok(zh[key].length > 0, 'zh copy is not empty for ' + key);
    assert.ok(en[key].length > 0, 'en copy is not empty for ' + key);
  }
  assert.equal(helpers.zh, zh);
  assert.equal(helpers.en, en);

  const capabilityKeys = Object.keys(zh).filter((key) => key.startsWith('cap.') || key.startsWith('view.'));
  assert.ok(capabilityKeys.length >= 55, 'new capability copy is registered');
  for (const key of capabilityKeys) assert.ok(Object.prototype.hasOwnProperty.call(en, key), 'en has ' + key);

  assert.equal(zh['view.library'], '技能库');
  assert.equal(zh['view.capabilities'], '统一能力');
  assert.equal(en['view.library'], 'Skills');
  assert.equal(en['view.capabilities'], 'Unified capabilities');
  assert.equal(zh['cap.title'], '统一能力');
  assert.equal(zh['cap.kind.skill'], '技能');
  assert.equal(zh['cap.kind.mcp'], 'MCP');
  assert.equal(en['cap.kind.skill'], 'Skills');
  assert.equal(en['cap.kind.mcp'], 'MCP');
  assert.equal(zh['cap.engine.all'], '全部引擎');
  assert.equal(en['cap.engine.all'], 'All engines');
  assert.equal(zh['cap.badge.conflict'], '冲突');
  assert.match(zh['cap.badge.variants'], /变体/);
  assert.match(zh['cap.badge.duplicates'], /重复/);
  assert.equal(zh['cap.badge.baseline'], '基线');
  assert.equal(zh['cap.badge.overridden'], '已改');
  assert.equal(zh['cap.badge.readonly'], '只读');
  assert.equal(zh['cap.state.unsupported'], '不支持');
  assert.equal(en['cap.badge.conflict'], 'Conflict');
  assert.equal(en['cap.badge.baseline'], 'Baseline');
  assert.equal(en['cap.badge.overridden'], 'Changed');
  assert.equal(en['cap.badge.readonly'], 'Read-only');
  assert.equal(en['cap.state.unsupported'], 'Unsupported');
  assert.match(en['cap.badge.duplicates'], /Duplicates/);
  assert.match(zh['cap.baseline'], /基线/);
  assert.match(en['cap.baseline'], /Baseline/);
  assert.match(zh['cap.reason.label'], /原因/);
  assert.equal(en['cap.reason.label'], 'Reason: {reason}');
  assert.match(zh['cap.error.title'], /加载/);
  assert.match(zh['cap.error.notFound'], /不存在/);
  assert.match(zh['cap.actionError'], /失败/);
  assert.match(zh['cap.search.placeholder'], /搜索/);
  assert.match(zh['cap.toast.refreshed'], /刷新/);
  assert.equal(zh['action.retry'], '重试');
});

test('capability helpers implement cell, engine, filter, and toggle-response rules', async () => {
  const { helpers, dictionaries } = await createClient();
  const zh = dictionaries.zh;
  const t = translator(zh);
  const {
    buildToggleRequest,
    capabilityCellKey,
    capabilityCellTogglable,
    capabilityCellOverridden,
    capabilityCellReason,
    capabilityCellState,
    capabilityOriginLabel,
    capabilityErrorMessage,
    capabilityEngines,
    normalizeCapabilitiesPayload,
    applyCapabilitiesToggle,
    filterCapabilityGroups,
    capabilityVariantStats,
    capabilityGroupStats,
  } = helpers;

  const skillRequest = buildToggleRequest('skill', 'sk_ab12cd34ef56', 'claude-code', false);
  assert.deepEqual(skillRequest, { kind: 'skill', variantId: 'sk_ab12cd34ef56', engine: 'claude-code', enabled: false });
  assert.deepEqual(Object.keys(skillRequest).sort(), ['enabled', 'engine', 'kind', 'variantId'], 'only the four contract fields are sent');
  assert.deepEqual(buildToggleRequest('mcp', 'mc_1234567890ab', 'dsh', true), { kind: 'mcp', variantId: 'mc_1234567890ab', engine: 'dsh', enabled: true });
  assert.equal(buildToggleRequest('skill', 'v', 'e', 1).enabled, true);

  assert.notEqual(capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code'), capabilityCellKey('mcp', 'sk_ab12cd34ef56', 'claude-code'));
  assert.equal(capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code'), capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code'));

  assert.equal(capabilityCellTogglable({ supported: true, controllable: true, baseline: false, enabled: false, overridden: false }), true);
  assert.equal(capabilityCellTogglable({ supported: false, controllable: true }), false);
  assert.equal(capabilityCellTogglable({ supported: true, controllable: false }), false);
  assert.equal(capabilityCellTogglable(null), false);
  assert.equal(capabilityCellTogglable(undefined), false);

  assert.equal(capabilityCellOverridden({ baseline: true, enabled: false, overridden: true }), true);
  assert.equal(capabilityCellOverridden({ baseline: true, enabled: true, overridden: false }), false);
  assert.equal(capabilityCellOverridden({ baseline: false, enabled: true }), true);
  assert.equal(capabilityCellOverridden({ baseline: true, enabled: true }), false);
  assert.equal(capabilityCellOverridden(null), false);

  assert.equal(capabilityCellReason(t, { supported: true, controllable: true, baseline: true, enabled: true, overridden: false }), '');
  assert.equal(capabilityCellReason(t, { supported: false, controllable: false, reason: 'unsupported' }), zh['cap.reason.unsupported']);
  assert.equal(capabilityCellReason(t, { supported: true, controllable: false, reason: 'not_controllable' }), zh['cap.reason.readonly']);
  assert.equal(capabilityCellReason(t, { supported: true, controllable: false, reason: 'native-discovery' }), zh['cap.reason.nativeDiscovery']);
  assert.match(zh['cap.reason.nativeDiscovery'], /原生项/);
  assert.match(dictionaries.en['cap.reason.nativeDiscovery'], /native item/);
  assert.equal(capabilityCellReason(t, { supported: true, controllable: true, reason: 'not_controllable' }), '', 'togglable cells never show a blocking reason');
  assert.equal(capabilityCellReason(t, { supported: false, controllable: false, reason: 'vendor_specific' }), 'vendor_specific', 'unknown reason codes stay visible');
  assert.equal(capabilityCellReason(t, { supported: false, controllable: false }), zh['cap.reason.unsupported']);
  assert.equal(capabilityCellReason(t, { supported: true, controllable: false }), zh['cap.reason.readonly']);
  assert.equal(capabilityCellReason(t, undefined), zh['cap.reason.unknown']);

  assert.equal(capabilityCellState(t, { supported: true, enabled: true }), zh['cap.state.on']);
  assert.equal(capabilityCellState(t, { supported: true, enabled: false }), zh['cap.state.off']);
  assert.equal(capabilityCellState(t, { supported: false, enabled: false }), zh['cap.state.unsupported']);
  assert.equal(capabilityCellState(t, null), zh['cap.state.unknown']);

  assert.equal(capabilityOriginLabel(t, 'external'), '外部');
  assert.equal(capabilityOriginLabel(t, 'dsh'), 'DeepSeek Harness');
  assert.equal(capabilityOriginLabel(t, 'native'), '原生');
  assert.equal(capabilityOriginLabel(t, 'custom-origin'), 'custom-origin');
  assert.equal(capabilityOriginLabel(t, ''), '');

  assert.equal(capabilityErrorMessage(t, { code: 'not_found' }), zh['cap.error.notFound']);
  assert.equal(capabilityErrorMessage(t, { code: 'not_controllable' }), zh['cap.error.notControllable']);
  assert.equal(capabilityErrorMessage(t, { code: 'network' }), zh['error.network']);

  const rawEngines = makeEngines();
  const normalizedEngines = capabilityEngines({ engines: [null, { id: '' }, { id: 'solo' }, ...rawEngines] });
  assert.equal(normalizedEngines.length, 12);
  assert.equal(normalizedEngines[0].name, 'solo', 'missing names fall back to the id');
  assert.deepEqual(normalizedEngines.slice(1).map((engine) => engine.id), ENGINE_IDS);
  assert.deepEqual(normalizedEngines.slice(1).map((engine) => engine.name), ENGINE_NAMES);
  assert.deepEqual(capabilityEngines(null), []);

  const normalized = normalizeCapabilitiesPayload({ skills: makeCatalog().skills });
  assert.deepEqual(normalized.engines, []);
  assert.deepEqual(normalized.mcp, []);
  assert.deepEqual(normalized.summary, {});
  assert.equal(normalized.skills.length, 2);
  assert.deepEqual(normalizeCapabilitiesPayload(null).skills, []);

  const previous = normalizeCapabilitiesPayload(makeCatalog());
  const before = clone(previous);
  assert.equal(applyCapabilitiesToggle(previous, null), previous);
  assert.equal(applyCapabilitiesToggle(previous, { ok: true, capabilities: { engines: [] } }), previous, 'a partial response never wipes the catalog');
  assert.deepEqual(previous, before, 'failed payloads do not mutate the previous state');

  const nextCatalog = clone(makeCatalog());
  nextCatalog.skills[0].variants[0].engines['claude-code'].enabled = false;
  nextCatalog.skills[0].variants[0].engines['claude-code'].overridden = true;
  nextCatalog.generatedAt = '2026-12-19T00:00:05.000Z';
  const applied = applyCapabilitiesToggle(previous, {
    ok: true,
    changed: true,
    capabilities: { engines: nextCatalog.engines, skills: nextCatalog.skills, mcp: nextCatalog.mcp, summary: { changed: 1 }, generatedAt: nextCatalog.generatedAt, policy: { 'claude-code': { skills: { sk_ab12cd34ef56: false } } } },
  });
  assert.notEqual(applied, previous);
  assert.equal(applied.generatedAt, '2026-12-19T00:00:05.000Z');
  assert.equal(applied.storageDir, previous.storageDir, 'fields missing from the response are kept');
  assert.deepEqual(applied.summary, { changed: 1 });
  assert.equal(findVariant(applied, 'skill', 'sk_ab12cd34ef56').engines['claude-code'].enabled, false);
  assert.equal(findVariant(previous, 'skill', 'sk_ab12cd34ef56').engines['claude-code'].enabled, true, 'the previous catalog is not mutated');

  const catalog = makeCatalog();
  const skills = catalog.skills;
  assert.equal(filterCapabilityGroups(skills, ''), skills);
  assert.equal(filterCapabilityGroups(skills, '   '), skills);
  assert.deepEqual(filterCapabilityGroups(skills, 'RELEASE BRANCHES').map((group) => group.id), ['skill:code-review'], 'variant description is searchable');
  assert.deepEqual(filterCapabilityGroups(skills, 'claude code').map((group) => group.id), ['skill:code-review'], 'binding labels are searchable');
  assert.deepEqual(filterCapabilityGroups(skills, 'alpha\\skill.md').map((group) => group.id), ['skill:alpha'], 'binding paths are searchable');
  assert.deepEqual(filterCapabilityGroups(skills, 'no-such-capability'), []);
  assert.deepEqual(filterCapabilityGroups(catalog.mcp, 'FP_1234').map((group) => group.id), ['mcp:github'], 'MCP fingerprints are searchable');
  assert.deepEqual(filterCapabilityGroups(null, 'x'), []);

  assert.deepEqual(capabilityVariantStats(catalog.skills[0].variants[0]), { total: 11, enabled: 9, overridden: 1 });
  assert.deepEqual(capabilityVariantStats(catalog.skills[0].variants[1]), { total: 11, enabled: 0, overridden: 0 });
  assert.deepEqual(capabilityVariantStats(null), { total: 0, enabled: 0, overridden: 0 });
  assert.deepEqual(capabilityGroupStats(catalog.skills[0]), { variants: 2, total: 22, enabled: 9, overridden: 1, controllable: 20 });
  assert.deepEqual(capabilityGroupStats(null), { variants: 0, total: 0, enabled: 0, overridden: 0, controllable: 0 });
});

test('CapabilitiesPanel renders baseline, loading, error retry, empty, and catalog states', async () => {
  const { helpers, dictionaries } = await createClient();
  const { CapabilitiesPanel, CapabilityVariantCard, capabilityCellKey } = helpers;
  const zh = dictionaries.zh;
  const t = translator(zh);

  const loadingTree = CapabilitiesPanel({ t, controller: controllerStub({ loading: true }) });
  const loadingText = textOf(loadingTree);
  assert.match(loadingText, /统一能力/);
  assert.match(loadingText, /基线说明/);
  const busyLoading = findAll(loadingTree, (element) => element.props['aria-busy'] === 'true');
  assert.equal(busyLoading.length, 1);
  assert.equal(busyLoading[0].props['aria-label'], zh['cap.list.loading'], 'loading state is announced with the capability loading copy');
  const loadingRefresh = findAll(loadingTree, (element) => element.props && element.props['data-skc-cap-refresh'] === 'true');
  assert.equal(loadingRefresh.length, 1);
  assert.equal(loadingRefresh[0].props.disabled, true, 'refresh is disabled during the first load');

  let retries = 0;
  const errorTree = CapabilitiesPanel({ t, controller: controllerStub({ error: { code: 'network', message: 'offline' }, retry() { retries += 1; } }) });
  const errorText = textOf(errorTree);
  assert.match(errorText, /无法加载能力目录/);
  assert.ok(errorText.includes(zh['error.network']));
  assert.ok(errorText.includes(zh['action.retry']));
  const retryButtons = findAll(errorTree, (element) => typeof element.props.onClick === 'function' && textOf(element).includes(zh['action.retry']));
  assert.equal(retryButtons.length, 1);
  retryButtons[0].props.onClick();
  assert.equal(retries, 1, 'the retry button calls retry');

  const emptyCatalog = { engines: makeEngines(), skills: [], mcp: makeCatalog().mcp, summary: {} };
  const emptyTree = CapabilitiesPanel({ t, controller: controllerStub({ data: emptyCatalog }) });
  const emptyText = textOf(emptyTree);
  assert.ok(emptyText.includes(zh['cap.empty.skills.title']));
  assert.ok(emptyText.includes(zh['cap.empty.skills.body']));
  assert.ok(emptyText.includes(zh['cap.welcome.title']));
  assert.equal(findAll(emptyTree, (element) => element.props && element.props['data-skc-group']).length, 0);
  assert.equal(findAll(emptyTree, (element) => element.type === CapabilityVariantCard).length, 0);

  const catalog = makeCatalog();
  let refreshes = 0;
  let clears = 0;
  const toggle = () => {};
  const pending = { [capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code')]: true };
  const tree = CapabilitiesPanel({
    t,
    controller: controllerStub({
      data: catalog,
      pending,
      refresh() { refreshes += 1; },
      toggle,
      clearActionError() { clears += 1; },
    }),
  });
  const text = textOf(tree);
  assert.ok(text.includes(zh['cap.subtitle']));
  assert.ok(text.includes(zh['cap.baseline']));
  assert.ok(text.includes(zh['cap.notice.conflict']));
  assert.ok(text.includes('共发现 4 处同名定义，内容一致的已合并为 2 个变体'));
  assert.ok(text.includes('已改 1 处'));

  const refreshButton = findAll(tree, (element) => element.props && element.props['data-skc-cap-refresh'] === 'true')[0];
  assert.equal(refreshButton.props.disabled, false);
  refreshButton.props.onClick();
  assert.equal(refreshes, 1);

  const kindButtons = findAll(tree, (element) => element.props && element.props['data-skc-kind']);
  assert.deepEqual(kindButtons.map((button) => button.props['data-skc-kind']), ['skill', 'mcp']);
  assert.equal(kindButtons[0].props['aria-pressed'], 'true');
  assert.equal(kindButtons[1].props['aria-pressed'], 'false');
  assert.ok(textOf(kindButtons[0]).includes('技能'));
  assert.ok(textOf(kindButtons[0]).includes('2'));
  assert.ok(textOf(kindButtons[0]).includes('MCP') === false);
  assert.ok(textOf(kindButtons[1]).includes('MCP'));
  assert.ok(textOf(kindButtons[1]).includes('1'));

  const search = findAll(tree, (element) => element.props && element.props['data-skc-cap-search'] === 'true')[0];
  assert.equal(search.type, 'input');
  assert.equal(search.props.placeholder, zh['cap.search.placeholder']);
  assert.equal(search.props['aria-label'], zh['cap.search.label']);

  const select = findAll(tree, (element) => element.type === 'select')[0];
  const options = findAll(select, (element) => element.type === 'option');
  assert.deepEqual(options.map((option) => option.props.value), ['all', ...ENGINE_IDS], 'selector lists All engines plus the 11 response engines');
  assert.deepEqual(options.map((option) => textOf(option)), [zh['cap.engine.all'], ...ENGINE_NAMES], 'engine names come from the response');
  assert.equal(select.props.value, 'all');

  const groups = findAll(tree, (element) => element.props && element.props['data-skc-group'] !== undefined);
  assert.deepEqual(groups.map((group) => group.props['data-skc-group']), ['skill:code-review', 'skill:alpha']);
  assert.equal(groups[0].props['aria-current'], 'true');
  assert.equal(groups[1].props['aria-current'], undefined);
  const firstGroupText = textOf(groups[0]);
  assert.ok(firstGroupText.includes('code-review'));
  assert.ok(firstGroupText.includes('冲突'));
  assert.ok(firstGroupText.includes('变体 2'));
  assert.ok(firstGroupText.includes('重复 ×4'));
  assert.ok(firstGroupText.includes('Review code changes before merge.'));
  assert.ok(firstGroupText.includes('已开启 9 个引擎绑定'));
  assert.ok(firstGroupText.includes('已改 1 处'));
  assert.ok(textOf(groups[1]).includes('基线'));
  assert.ok(!textOf(groups[1]).includes('冲突'));

  const detail = findAll(tree, (element) => element.props && element.props['data-skc-group-detail'] === 'skill:code-review');
  assert.equal(detail.length, 1);
  const detailText = textOf(detail[0]);
  assert.ok(detailText.includes(zh['cap.notice.conflict']));
  assert.ok(detailText.includes(zh['cap.notice.duplicate'].split('{duplicates}').join('4').split('{variants}').join('2')));

  const cards = findAll(tree, (element) => element.type === CapabilityVariantCard);
  assert.equal(cards.length, 2, 'every variant is rendered');
  assert.equal(cards[0].props.kind, 'skill');
  assert.equal(cards[0].props.engine, null, 'All engines starts in read-only matrix mode');
  assert.equal(cards[0].props.engines.length, 11);
  assert.equal(cards[0].props.variant.id, 'sk_ab12cd34ef56');
  assert.equal(cards[0].props.index, 0);
  assert.equal(cards[1].props.variant.id, 'sk_ff00ee11dd22');
  assert.equal(cards[1].props.index, 1);
  assert.equal(cards[0].props.pending, pending);
  assert.equal(cards[0].props.onToggle, toggle);

  const errorTreeWithData = CapabilitiesPanel({ t, controller: controllerStub({ data: catalog, actionError: { message: 'boom' } }) });
  assert.ok(textOf(errorTreeWithData).includes('切换失败，已保留原状态：boom'));
});

test('variant card shows descriptions and bindings, and the all-engine matrix is read-only', async () => {
  const { helpers, dictionaries } = await createClient();
  const { CapabilityVariantCard } = helpers;
  const zh = dictionaries.zh;
  const t = translator(zh);
  const catalog = makeCatalog();
  const group = catalog.skills[0];
  const variant = group.variants[0];
  const picked = [];
  const toggled = [];
  const card = CapabilityVariantCard({
    t, kind: 'skill', group, variant, index: 0, engines: catalog.engines, engine: null, pending: {},
    onPickEngine(id) { picked.push(id); },
    onToggle(...args) { toggled.push(args); },
  });
  const text = textOf(card);
  assert.ok(text.includes('变体 1'));
  assert.ok(text.includes('内容哈希 · ab12cd34ef56'));
  assert.ok(text.includes('外部'));
  assert.ok(text.includes('已改 1 处'));
  assert.ok(text.includes('Review code changes before merge.'));
  assert.ok(text.includes('Claude Code · 用户技能'));
  assert.ok(text.includes('C:\\Users\\me\\.claude\\skills\\code-review\\SKILL.md'));
  assert.ok(text.includes('Codex · 用户技能'));
  assert.ok(text.includes('/home/me/.codex/skills/code-review/SKILL.md'));
  assert.ok(text.includes(zh['cap.engine.hintAll']));
  assert.equal(findAll(card, (element) => element.props && element.props.role === 'switch').length, 0, 'All engines never renders switches');
  assert.equal(toggled.length, 0);

  const rows = findAll(card, (element) => element.props && element.props['data-skc-matrix-row'] === 'true');
  assert.equal(rows.length, 11, 'the matrix has one row per response engine');
  const rowById = new Map(rows.map((row) => [row.props['data-skc-engine'], row]));
  assert.deepEqual([...rowById.keys()], ENGINE_IDS);

  const dshRowText = textOf(rowById.get('dsh'));
  assert.ok(dshRowText.includes('DeepSeek Harness'));
  assert.ok(dshRowText.includes('已开启'));
  assert.ok(dshRowText.includes('只读'));
  assert.ok(dshRowText.includes('基线'));
  assert.ok(dshRowText.includes('原因：该能力由引擎或来源固定管理，此处不可切换。'));

  const unsupportedRowText = textOf(rowById.get('oh-my-pi'));
  assert.ok(unsupportedRowText.includes('Oh My Pi'));
  assert.ok(unsupportedRowText.includes('不支持'));
  assert.ok(unsupportedRowText.includes('原因：该引擎不支持此能力，无法开启。'));
  assert.ok(!unsupportedRowText.includes('基线'));
  assert.ok(!unsupportedRowText.includes('只读'));

  const piRowText = textOf(rowById.get('pi'));
  assert.ok(piRowText.includes('已关闭'));
  assert.ok(piRowText.includes('已改'));
  assert.ok(!piRowText.includes('基线'));

  const claudeRowText = textOf(rowById.get('claude-code'));
  assert.ok(claudeRowText.includes('已开启'));
  assert.ok(claudeRowText.includes('基线'));
  assert.ok(!claudeRowText.includes('已改'));
  assert.ok(!claudeRowText.includes('只读'));

  const links = findAll(card, (element) => element.props && element.props['data-skc-engine-link']);
  assert.equal(links.length, 11);
  const claudeLink = links.find((link) => link.props['data-skc-engine-link'] === 'claude-code');
  assert.equal(claudeLink.props['aria-label'], '切到 Claude Code 视图');
  claudeLink.props.onClick();
  assert.deepEqual(picked, ['claude-code'], 'clicking an engine name asks the panel to switch engine view');
  rows[0].props.children[0].props.children.props.onClick();
  assert.deepEqual(picked, ['claude-code', 'dsh']);

  // Fallback when a response omits engines: the cell map's own ids are listed.
  const bare = CapabilityVariantCard({
    t, kind: 'skill', group, variant, index: 0, engines: [], engine: null, pending: {},
    onPickEngine() {}, onToggle() {},
  });
  assert.equal(findAll(bare, (element) => element.props && element.props['data-skc-matrix-row'] === 'true').length, 11);
  assert.ok(textOf(bare).includes('claude-code'));

  const mcpGroup = catalog.mcp[0];
  const mcpCard = CapabilityVariantCard({
    t, kind: 'mcp', group: mcpGroup, variant: mcpGroup.variants[0], index: 0, engines: catalog.engines, engine: null, pending: {},
    onPickEngine() {}, onToggle() {},
  });
  const mcpText = textOf(mcpCard);
  assert.ok(mcpText.includes('指纹 · fp_1234abcd'));
  assert.ok(mcpText.includes('stdio'));
  assert.ok(mcpText.includes('原生'));
  assert.ok(mcpText.includes(zh['cap.variant.mcpNote']));
  assert.ok(mcpText.includes('Claude Code · 用户 MCP'));
  assert.ok(mcpText.includes('~/.claude.json'));
  assert.equal(findAll(mcpCard, (element) => element.props && element.props.role === 'switch').length, 0);
});

test('variant card engine switch is enabled only for supported && controllable cells', async () => {
  const { helpers, dictionaries } = await createClient();
  const { CapabilityVariantCard, capabilityCellKey } = helpers;
  const zh = dictionaries.zh;
  const t = translator(zh);
  const catalog = makeCatalog();
  const group = catalog.skills[0];
  const variant = group.variants[0];
  const engineById = new Map(catalog.engines.map((engine) => [engine.id, engine]));
  const toggled = [];

  function renderFor(engineId, pending) {
    return CapabilityVariantCard({
      t, kind: 'skill', group, variant, index: 0, engines: catalog.engines,
      engine: engineById.get(engineId), pending: pending || {},
      onPickEngine() {},
      onToggle(...args) { toggled.push(args); },
    });
  }
  function switchOf(card) {
    const switches = findAll(card, (element) => element.props && element.props.role === 'switch');
    assert.equal(switches.length, 1, 'a chosen engine shows exactly one switch per variant');
    return switches[0];
  }

  const claudeCard = renderFor('claude-code');
  const claudeSwitch = switchOf(claudeCard);
  assert.equal(claudeSwitch.props['aria-checked'], 'true');
  assert.equal(claudeSwitch.props.disabled, false);
  assert.equal(claudeSwitch.props['aria-describedby'], undefined);
  assert.equal(claudeSwitch.props['data-skc-toggle'], capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code'));
  assert.ok(textOf(claudeCard).includes('已开启'));
  assert.ok(textOf(claudeCard).includes('基线'));
  claudeSwitch.props.onClick();
  assert.deepEqual(toggled, [['skill', 'sk_ab12cd34ef56', 'claude-code', false, 'code-review', 'Claude Code']]);

  const dshCard = renderFor('dsh');
  const dshSwitch = switchOf(dshCard);
  const dshText = textOf(dshCard);
  assert.equal(dshSwitch.props.disabled, true, 'non-controllable cells are disabled');
  assert.equal(dshSwitch.props['aria-checked'], 'true');
  assert.ok(dshText.includes('DeepSeek Harness'));
  assert.ok(dshText.includes('只读'));
  assert.ok(dshText.includes('原因：该能力由引擎或来源固定管理，此处不可切换。'));
  assert.ok(dshText.includes('基线'));
  assert.equal(typeof dshSwitch.props['aria-describedby'], 'string');
  const described = findAll(dshCard, (element) => element.props && element.props.id === dshSwitch.props['aria-describedby']);
  assert.equal(described.length, 1);
  assert.ok(textOf(described[0]).includes('原因：该能力由引擎或来源固定管理，此处不可切换。'));
  dshSwitch.props.onClick();
  assert.equal(toggled.length, 1, 'clicking a disabled switch does not toggle');

  const unsupportedCard = renderFor('oh-my-pi');
  const unsupportedSwitch = switchOf(unsupportedCard);
  const unsupportedText = textOf(unsupportedCard);
  assert.equal(unsupportedSwitch.props.disabled, true, 'unsupported cells are disabled');
  assert.equal(unsupportedSwitch.props['aria-checked'], 'false');
  assert.ok(unsupportedText.includes('不支持'));
  assert.ok(unsupportedText.includes('原因：该引擎不支持此能力，无法开启。'));
  assert.ok(unsupportedText.includes('不支持'));
  assert.equal(typeof unsupportedSwitch.props['aria-describedby'], 'string');
  unsupportedSwitch.props.onClick();
  assert.equal(toggled.length, 1, 'clicking an unsupported switch does not toggle');

  const piCard = renderFor('pi');
  const piSwitch = switchOf(piCard);
  const piText = textOf(piCard);
  assert.equal(piSwitch.props.disabled, false);
  assert.equal(piSwitch.props['aria-checked'], 'false');
  assert.ok(piText.includes('已关闭'));
  assert.ok(piText.includes('已改'));
  assert.ok(!piText.includes('基线'));
  piSwitch.props.onClick();
  assert.deepEqual(toggled[1], ['skill', 'sk_ab12cd34ef56', 'pi', true, 'code-review', 'Pi']);

  const pendingKey = capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code');
  const pendingCard = renderFor('claude-code', { [pendingKey]: true });
  const pendingSwitch = switchOf(pendingCard);
  assert.equal(pendingSwitch.props.disabled, true, 'the switch is disabled while its request is in flight');
  assert.ok(textOf(pendingCard).includes('保存中…'));
  assert.ok(textOf(pendingCard).includes('已开启'), 'the previous state stays visible while pending');
  assert.ok(findAll(pendingCard, (element) => typeof element.type === 'function' && element.props && element.props.size === 14).length >= 1, 'a pending spinner is rendered');
  pendingSwitch.props.onClick();
  assert.equal(toggled.length, 2, 'a pending switch ignores clicks');

  const unknownEngineCard = CapabilityVariantCard({
    t, kind: 'skill', group, variant, index: 0, engines: catalog.engines,
    engine: { id: 'unknown-engine', name: 'Unknown Engine' }, pending: {},
    onPickEngine() {}, onToggle() { toggled.push(['unknown']); },
  });
  const unknownSwitch = switchOf(unknownEngineCard);
  assert.equal(unknownSwitch.props.disabled, true);
  assert.ok(textOf(unknownEngineCard).includes(zh['cap.reason.unknown']));
  unknownSwitch.props.onClick();
  assert.equal(toggled.length, 2);

  const mcpGroup = catalog.mcp[0];
  const mcpVariant = mcpGroup.variants[0];
  const mcpToggled = [];
  const mcpCard = CapabilityVariantCard({
    t, kind: 'mcp', group: mcpGroup, variant: mcpVariant, index: 0, engines: catalog.engines,
    engine: engineById.get('claude-code'), pending: {},
    onPickEngine() {},
    onToggle(...args) { mcpToggled.push(args); },
  });
  switchOf(mcpCard).props.onClick();
  assert.deepEqual(mcpToggled, [['mcp', 'mc_1234567890ab', 'claude-code', false, 'github', 'Claude Code']]);
});

test('capabilities controller fetches lazily, guards pending toggles, applies responses, and keeps old state on failure', async () => {
  const harness = createHooksHarness();
  const { helpers, dictionaries } = await createClient(harness.react);
  const { useCapabilitiesController, capabilityCellKey } = helpers;
  const zh = dictionaries.zh;
  const t = translator(zh);
  const calls = [];
  const toasts = [];
  let catalog = makeCatalog();
  let failToggle = null;
  let malformedToggle = false;
  let failRefresh = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const opts = options || {};
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url, method, body, headers: opts.headers || {}, credentials: opts.credentials, cache: opts.cache });
    if (url === '/skills-console/api/capabilities' && method === 'GET') {
      if (failRefresh) return jsonResponse({ ok: false, error: { code: 'network', message: 'offline' } }, 503);
      return jsonResponse(Object.assign({ ok: true }, catalog));
    }
    if (url === '/skills-console/api/capabilities/toggle' && method === 'POST') {
      if (failToggle) return jsonResponse({ ok: false, error: failToggle }, failToggle.code === 'not_found' ? 404 : 400);
      if (malformedToggle) return jsonResponse({ ok: true, changed: true, policy: {} });
      const next = clone(catalog);
      const groups = body.kind === 'mcp' ? next.mcp : next.skills;
      for (const group of groups) {
        for (const variant of group.variants || []) {
          if (variant.id !== body.variantId) continue;
          const cell = variant.engines[body.engine];
          cell.enabled = body.enabled;
          cell.overridden = cell.enabled !== cell.baseline;
        }
      }
      next.generatedAt = '2026-12-19T00:00:05.000Z';
      return jsonResponse({ ok: true, changed: true, policy: next.policy || {}, capabilities: next });
    }
    throw new Error('unexpected fetch: ' + method + ' ' + url);
  };
  try {
    const showToast = (message, tone) => toasts.push({ message, tone });
    let controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.data, null);
    assert.equal(controller.loading, false);
    assert.equal(calls.length, 0, 'creating the page controller does not request capabilities');

    controller.ensure();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.loading, true);
    assert.equal(calls.length, 1);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.loading, false);
    assert.equal(controller.error, null);
    assert.equal(controller.data.skills.length, 2);
    assert.equal(controller.data.mcp.length, 1);
    assert.equal(controller.data.engines.length, 11);
    assert.equal(calls[0].url, '/skills-console/api/capabilities');
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].credentials, 'same-origin');
    assert.equal(calls[0].cache, 'no-store');
    assert.equal(calls[0].headers.Accept, 'application/json');

    controller.ensure();
    assert.equal(calls.length, 1, 'ensure does not refetch a loaded catalog');

    const key = capabilityCellKey('skill', 'sk_ab12cd34ef56', 'claude-code');
    const pendingPromise = controller.toggle('skill', 'sk_ab12cd34ef56', 'claude-code', false, 'code-review', 'Claude Code');
    const duplicateResult = await controller.toggle('skill', 'sk_ab12cd34ef56', 'claude-code', false, 'code-review', 'Claude Code');
    assert.equal(duplicateResult, false, 'a second toggle for the same cell while in flight is ignored');
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.pending[key], true);
    assert.equal(calls.filter((call) => call.method === 'POST').length, 1);
    assert.equal(await pendingPromise, true);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    const postCall = calls.find((call) => call.method === 'POST');
    assert.equal(postCall.url, '/skills-console/api/capabilities/toggle');
    assert.deepEqual(postCall.body, { kind: 'skill', variantId: 'sk_ab12cd34ef56', engine: 'claude-code', enabled: false });
    assert.equal(postCall.headers['Content-Type'], 'application/json');
    assert.equal(controller.pending[key], undefined);
    const updatedCell = findVariant(controller.data, 'skill', 'sk_ab12cd34ef56').engines['claude-code'];
    assert.equal(updatedCell.enabled, false, 'the response capabilities replace local cells');
    assert.equal(updatedCell.overridden, true);
    assert.equal(controller.data.generatedAt, '2026-12-19T00:00:05.000Z');
    assert.equal(controller.actionError, null);
    assert.deepEqual(toasts[toasts.length - 1], { message: '已更新「code-review」在 Claude Code 上的状态：已关闭', tone: 'success' });

    failToggle = { code: 'not_controllable', message: 'cell is not controllable' };
    const beforeFailure = controller.data;
    assert.equal(await controller.toggle('skill', 'sk_ab12cd34ef56', 'claude-code', true, 'code-review', 'Claude Code'), false);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.data, beforeFailure, 'a failed toggle keeps the previous capabilities object');
    assert.equal(controller.pending[key], undefined, 'pending clears after a failure');
    assert.equal(controller.actionError.message, zh['cap.error.notControllable']);
    assert.deepEqual(toasts[toasts.length - 1], { message: zh['cap.error.notControllable'], tone: 'error' });
    assert.equal(calls[calls.length - 1].body.enabled, true);
    controller.clearActionError();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.actionError, null);

    failToggle = null;
    malformedToggle = true;
    assert.equal(await controller.toggle('skill', 'sk_ab12cd34ef56', 'claude-code', true, 'code-review', 'Claude Code'), false);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.data, beforeFailure, 'a response without capabilities never wipes the local catalog');
    assert.equal(controller.actionError.message, zh['error.bad_response']);
    assert.equal(controller.pending[key], undefined);
    controller.clearActionError();

    malformedToggle = false;
    const refreshStart = calls.length;
    catalog = Object.assign({}, catalog, { generatedAt: '2026-12-19T00:00:09.000Z' });
    controller.refresh();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.refreshing, true);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.refreshing, false);
    assert.equal(calls.length, refreshStart + 1);
    assert.equal(calls[calls.length - 1].url, '/skills-console/api/capabilities');
    assert.equal(controller.data.generatedAt, '2026-12-19T00:00:09.000Z');
    assert.deepEqual(toasts[toasts.length - 1], { message: zh['cap.toast.refreshed'], tone: 'success' });

    failRefresh = true;
    const beforeRefreshFailure = controller.data;
    controller.refresh();
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.refreshing, false);
    assert.equal(controller.data, beforeRefreshFailure, 'a failed refresh keeps the loaded catalog');
    assert.equal(controller.error, null);
    assert.deepEqual(toasts[toasts.length - 1], { message: zh['error.network'], tone: 'error' });
  } finally {
    harness.unmount();
    globalThis.fetch = originalFetch;
  }
});

test('capabilities controller exposes a load error with no data and retries on demand', async () => {
  const harness = createHooksHarness();
  const { helpers, dictionaries } = await createClient(harness.react);
  const { useCapabilitiesController } = helpers;
  const zh = dictionaries.zh;
  const t = translator(zh);
  let failGet = true;
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const opts = options || {};
    assert.equal(url, '/skills-console/api/capabilities');
    assert.equal(opts.method || 'GET', 'GET');
    requests += 1;
    if (failGet) return jsonResponse({ ok: false, error: { code: 'internal_error', message: 'boom' } }, 500);
    return jsonResponse(Object.assign({ ok: true }, makeCatalog()));
  };
  try {
    const toasts = [];
    const showToast = (message, tone) => toasts.push({ message, tone });
    let controller = harness.render(() => useCapabilitiesController(t, showToast));
    controller.ensure();
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(requests, 1);
    assert.equal(controller.loading, false);
    assert.equal(controller.data, null);
    assert.equal(controller.error.code, 'internal_error');
    controller.ensure();
    await flush();
    assert.equal(requests, 1, 'ensure does not loop after a failure');

    failGet = false;
    controller.retry();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(controller.loading, true);
    assert.equal(controller.error, null);
    await flush();
    controller = harness.render(() => useCapabilitiesController(t, showToast));
    assert.equal(requests, 2);
    assert.equal(controller.loading, false);
    assert.equal(controller.error, null);
    assert.equal(controller.data.skills.length, 2);
    assert.equal(toasts.length, 0, 'a failed initial load is shown inline, not only as a toast');
  } finally {
    harness.unmount();
    globalThis.fetch = originalFetch;
  }
});

test('SkillsConsolePage switches top-level views without unmounting a dirty editor and fetches capabilities lazily', async () => {
  const harness = createHooksHarness();
  const { dictionaries, registrations } = await createClient(harness.react);
  const zh = dictionaries.zh;
  const t = translator(zh);
  const main = registrations.find((entry) => entry.options.name === 'main');
  assert.ok(main && typeof main.component === 'function');
  const page = main.component;
  const calls = [];
  const catalog = makeCatalog();
  const statePayload = {
    ok: true,
    libraryDir: 'D:\\skills-library',
    counts: { total: 1, library: 1, external: 0, invalid: 0 },
    skills: [{ id: 'skill:demo', name: 'demo', description: 'Demo skill', editable: true, valid: true, source: 'library', path: 'D:\\skills-library\\demo\\SKILL.md' }],
  };
  const detailPayload = {
    ok: true,
    skill: {
      id: 'skill:demo',
      name: 'demo',
      description: 'Demo skill',
      editable: true,
      valid: true,
      source: 'library',
      kind: 'dir',
      path: 'D:\\skills-library\\demo\\SKILL.md',
      updatedAt: '2026-12-19T00:00:00.000Z',
      raw: '---\nname: demo\ndescription: Demo skill\n---\nDo the demo.',
      body: 'Do the demo.',
      whenToUse: '',
      modelInvocable: true,
      userInvocable: true,
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const method = (options && options.method) || 'GET';
    calls.push({ url, method });
    if (url === '/skills-console/api/state' && method === 'GET') return jsonResponse(statePayload);
    if (url.startsWith('/skills-console/api/detail?id=') && method === 'GET') return jsonResponse(detailPayload);
    if (url === '/skills-console/api/capabilities' && method === 'GET') return jsonResponse(Object.assign({ ok: true }, catalog));
    throw new Error('unexpected fetch: ' + method + ' ' + url);
  };
  try {
    const libraryWrappers = (tree) => findAll(tree, (element) => element.props && element.props['data-skc-view'] === 'library');
    const capabilityWrappers = (tree) => findAll(tree, (element) => element.props && element.props['data-skc-view'] === 'capabilities');
    const viewTab = (tree, id) => findAll(tree, (element) => element.props && element.props['data-skc-view-tab'] === id)[0];
    const editorElements = (tree) => findAll(tree, (element) => element.props && element.props.detail && element.props.detail.id === 'skill:demo' && typeof element.props.onDirtyChange === 'function');
    const capPanel = (tree) => findAll(capabilityWrappers(tree)[0], (element) => typeof element.type === 'function' && element.type.name === 'CapabilitiesPanel')[0];
    const pageSection = (tree) => findAll(tree, (element) => element.type === 'section' && element.props.className === 'skc-page')[0];

    let tree = harness.render(() => page({ t }));
    await flush();
    tree = harness.render(() => page({ t }));
    await flush();
    tree = harness.render(() => page({ t }));
    await flush();
    tree = harness.render(() => page({ t }));

    assert.equal(calls.filter((call) => call.url === '/skills-console/api/state').length, 1);
    assert.equal(calls.filter((call) => call.url.startsWith('/skills-console/api/detail')).length, 1);
    assert.equal(calls.filter((call) => call.url === '/skills-console/api/capabilities').length, 0, 'the capability route is not requested before the view is opened');
    assert.equal(viewTab(tree, 'library').props['aria-pressed'], 'true');
    assert.equal(viewTab(tree, 'capabilities').props['aria-pressed'], 'false');
    assert.equal(capabilityWrappers(tree).length, 0, 'the capability view is not mounted before first use');
    assert.equal(pageSection(tree).props['aria-labelledby'], 'skc-title');

    const library = libraryWrappers(tree);
    assert.equal(library.length, 1);
    assert.equal(library[0].props.hidden, false);
    assert.ok(textOf(library[0]).includes(zh['page.title']), 'the original library header is preserved');

    let editors = editorElements(tree);
    assert.equal(editors.length, 1, 'the library editor is rendered in the library view');
    assert.equal(editors[0].props.shortcutEnabled, true);
    assert.equal(editors[0].props.detail.name, 'demo');
    const onDirtyChange = editors[0].props.onDirtyChange;
    onDirtyChange(true);
    tree = harness.render(() => page({ t }));

    viewTab(tree, 'capabilities').props.onClick();
    tree = harness.render(() => page({ t }));
    assert.equal(calls.filter((call) => call.url === '/skills-console/api/capabilities').length, 1, 'first entry triggers GET /capabilities');
    assert.equal(viewTab(tree, 'capabilities').props['aria-pressed'], 'true');
    assert.equal(viewTab(tree, 'library').props['aria-pressed'], 'false');
    assert.equal(pageSection(tree).props['aria-labelledby'], 'skc-cap-title');
    assert.equal(capabilityWrappers(tree).length, 1);

    const hiddenLibrary = libraryWrappers(tree);
    assert.equal(hiddenLibrary.length, 1, 'the library subtree is hidden, not unmounted');
    assert.equal(hiddenLibrary[0].props.hidden, true);
    assert.ok(textOf(hiddenLibrary[0]).includes(zh['page.title']), 'the library header still exists while hidden');
    editors = editorElements(tree);
    assert.equal(editors.length, 1, 'the dirty editor element is still mounted');
    assert.equal(editors[0].props.shortcutEnabled, false, 'the hidden editor pauses its save shortcut');
    assert.equal(editors[0].props.detail.name, 'demo');
    assert.equal(editors[0].props.onDirtyChange, onDirtyChange, 'the original dirty-tracking callback is kept');
    assert.ok(!textOf(tree).includes(zh['discard.title']), 'no discard dialog is opened because the editor is never unmounted');
    assert.equal(findAll(tree, (element) => element.props && element.props['data-skills-modal'] === 'true').length, 0);

    let panel = capPanel(tree);
    assert.ok(panel, 'CapabilitiesPanel is mounted on first entry');
    assert.equal(panel.props.t, t);
    assert.equal(panel.props.controller.loading, true);
    assert.equal(panel.props.controller.data, null);
    assert.equal(typeof panel.props.controller.toggle, 'function');

    await flush();
    tree = harness.render(() => page({ t }));
    panel = capPanel(tree);
    assert.equal(panel.props.controller.loading, false);
    assert.ok(panel.props.controller.data);
    assert.equal(panel.props.controller.data.skills.length, 2);
    assert.equal(panel.props.controller.data.engines.length, 11);
    assert.equal(calls.filter((call) => call.url === '/skills-console/api/capabilities').length, 1);
    assert.equal(libraryWrappers(tree)[0].props.hidden, true, 'the library stays hidden after the capability catalog loads');
    assert.equal(editorElements(tree).length, 1);

    viewTab(tree, 'library').props.onClick();
    tree = harness.render(() => page({ t }));
    assert.equal(libraryWrappers(tree)[0].props.hidden, false);
    assert.equal(capabilityWrappers(tree).length, 0, 'only the capability view unmounts when leaving it');
    assert.equal(pageSection(tree).props['aria-labelledby'], 'skc-title');
    assert.equal(viewTab(tree, 'library').props['aria-pressed'], 'true');
    editors = editorElements(tree);
    assert.equal(editors.length, 1);
    assert.equal(editors[0].props.shortcutEnabled, true, 'the editor save shortcut resumes when the library returns');
    assert.equal(editors[0].props.onDirtyChange, onDirtyChange);
    assert.equal(editors[0].props.detail.name, 'demo');

    viewTab(tree, 'capabilities').props.onClick();
    tree = harness.render(() => page({ t }));
    assert.equal(calls.filter((call) => call.url === '/skills-console/api/capabilities').length, 1, 're-entering reuses the catalog already loaded');
    panel = capPanel(tree);
    assert.equal(panel.props.controller.loading, false);
    assert.equal(panel.props.controller.data.skills.length, 2);
    assert.equal(libraryWrappers(tree)[0].props.hidden, true);
    assert.equal(editorElements(tree).length, 1);
  } finally {
    harness.unmount();
    globalThis.fetch = originalFetch;
  }
});

test('client source wires the capability view and HTTP contract without native dialogs, title hints, or external URLs', async () => {
  const source = await readFile(resolve(root, 'client.js'), 'utf8');
  const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

  assert.match(source, /apiJson\('\/capabilities'\)/, 'GET /skills-console/api/capabilities is used');
  assert.match(source, /apiJson\('\/capabilities\/toggle', \{ method: 'POST', body: JSON\.stringify\(request\) \}\)/);
  assert.match(source, /function buildToggleRequest\(kind, variantId, engine, enabled\)/);
  assert.match(source, /kind: kind === 'mcp' \? 'mcp' : 'skill'/);
  assert.match(source, /variantId: String\(variantId == null \? '' : variantId\)/);
  assert.match(source, /enabled: Boolean\(enabled\)/);
  assert.match(source, /function applyCapabilitiesToggle\(previous, payload\)/);
  assert.match(source, /capabilityCellTogglable\(cell\)/);
  assert.match(source, /cell\.supported === true && cell\.controllable === true/);
  assert.match(source, /role: 'switch'/);
  assert.match(source, /'aria-checked': enabledNow \? 'true' : 'false'/);
  assert.match(source, /disabled: !togglable \|\| isPending/);
  assert.match(source, /'data-skc-engine-link'/);
  assert.match(source, /'data-skc-toggle': key/);
  assert.match(source, /'data-skc-view-tab': 'capabilities'/);
  assert.match(source, /'data-skc-view-tab': 'library'/);
  assert.match(source, /view === 'capabilities'/);
  assert.match(source, /hidden: view !== 'library'/, 'the library stays mounted while the capability view is active');
  assert.match(source, /shortcutEnabled: view === 'library' && !modal/, 'the hidden editor pauses its save shortcut');
  assert.match(source, /useCapabilitiesController\(t, showToast\)/);
  assert.match(source, /function CapabilitiesPanel\(props\)/);
  assert.match(source, /function CapabilityVariantCard\(props\)/);
  assert.match(source, /cap\.engine\.hintAll/);
  assert.match(source, /cap\.engine\.hintOne/);
  assert.match(source, /cap\.notice\.conflict/);
  assert.match(source, /cap\.notice\.duplicate/);

  const capabilitySlice = source.slice(source.indexOf('// ---------- Capability catalog helpers ----------'), source.indexOf('// ---------- The console page ----------'));
  assert.ok(capabilitySlice.length > 1000);
  assert.doesNotMatch(capabilitySlice, /https?:\/\//, 'no external URLs in the capability view');
  assert.doesNotMatch(capabilitySlice, /\bfetch\s*\(/, 'the capability view only uses apiJson');
  assert.doesNotMatch(capabilitySlice, /\btitle\s*:/, 'no native title tooltips in the new capability markup');
  assert.doesNotMatch(capabilitySlice, /window\.(?:prompt|confirm|alert)\s*\(/);
  assert.doesNotMatch(source, /https?:\/\//, 'the client bundle requests no external address');
  assert.doesNotMatch(source, /\bwindow\.(?:prompt|confirm|alert)\s*\(/, 'native dialogs are never used');
  assert.doesNotMatch(source, /(?<![.\w$])(?:prompt|confirm|alert)\s*\(/, 'no bare native dialog calls');
  assert.deepEqual([...source.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((match) => match[2]), ['react'], 'no new client dependency');
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);
  assert.equal(manifest.optionalDependencies, undefined);
});
