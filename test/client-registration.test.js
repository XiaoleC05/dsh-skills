import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

test('client bundle registers locale, main panel, and sidebar entry', async () => {
  let loaded;
  globalThis.window = {
    __ModuleLoader__: {
      load(definition) {
        loaded = definition;
      },
    },
  };
  try {
    await import(pathToFileURL(resolve(root, 'client.js')).href + '?registration-test=' + Date.now());
  } finally {
    delete globalThis.window;
  }
  assert.ok(loaded, 'the bundle calls window.__ModuleLoader__.load');
  assert.equal(loaded.id, '@local/dsh-skills-console');
  assert.equal(typeof loaded.factory, 'function');

  const reactStub = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: Object.assign({}, props || {}, { children: children.length <= 1 ? children[0] : children }) };
    },
    useState() { return [undefined, () => {}]; },
    useEffect() {},
    useRef() { return { current: undefined }; },
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
  };
  const plugin = loaded.factory((specifier) => {
    if (specifier === 'react') return reactStub;
    throw new Error('unexpected client require: ' + specifier);
  });
  assert.deepEqual(plugin.inject, ['slots', 'locale']);
  assert.equal(typeof plugin.apply, 'function');

  let dictionaries;
  let currentLocale = 'zh';
  const registrations = [];
  const effects = [];
  const ctx = {
    effect(fn, label) {
      const dispose = fn();
      effects.push({ label, dispose });
      return dispose;
    },
    locale: {
      register(namespace, dicts) {
        assert.equal(namespace, 'skillsConsole');
        dictionaries = dicts;
        return () => {};
      },
      bind(namespace) {
        assert.equal(namespace, 'skillsConsole');
        return (key) => dictionaries[currentLocale][key] ?? key;
      },
    },
    slots: {
      inject(owner, callback) {
        const dispose = callback();
        return dispose ?? (() => {});
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  plugin.apply(ctx);

  assert.ok(dictionaries.zh && dictionaries.en, 'registers zh and en dictionaries');
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort());
  const main = registrations.find((entry) => entry.options.name === 'main');
  const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist');
  assert.equal(registrations.some((entry) => entry.options.name === 'sidebar.footer.action'), false, 'does not register a bottom-left footer shortcut');
  assert.deepEqual(registrations.map((entry) => entry.options.name).sort(), ['main', 'sidebar.panellist']);
  assert.ok(main, 'registers the main panel');
  assert.equal(main.options.key, 'skills-console');
  assert.equal(main.options.locale, 'skillsConsole');
  assert.equal(typeof main.component, 'function');
  assert.ok(sidebar, 'registers the sidebar entry');
  assert.equal(sidebar.options.id, 'skills-console');
  assert.equal(sidebar.options.order, 5);
  assert.equal(typeof sidebar.component, 'function');
  assert.equal(typeof sidebar.options.label, 'function');
  assert.equal(sidebar.options.label(), '技能库');
  currentLocale = 'en';
  assert.equal(sidebar.options.label(), 'Skills');
  assert.ok(effects.some((entry) => entry.label === 'skills-console: dictionaries'));
});

test('the sidebar entry hides while Workbench is active and returns when it stops', async () => {
  const listeners = new Map();
  let loaded;
  const win = {
    __ModuleLoader__: { load(definition) { loaded = definition; } },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    dispatch(type) { for (const listener of listeners.get(type) || []) listener({ type }); },
  };
  globalThis.window = win;
  try {
    await import(pathToFileURL(resolve(root, 'client.js')).href + '?presence-test=' + Date.now());
    const ReactStub = {
      Fragment: Symbol('Fragment'),
      createElement() { return {}; },
      useState() { return [undefined, () => {}]; },
      useEffect() {},
      useRef() { return { current: undefined }; },
      useMemo(fn) { return fn(); },
      useCallback(fn) { return fn; },
    };
    const plugin = loaded.factory(specifier => {
      if (specifier === 'react') return ReactStub;
      throw new Error('unexpected client require: ' + specifier);
    });
    const registrations = [];
    let dispositions = 0;
    const ctx = {
      effect(fn) { return fn(); },
      locale: { register() { return () => {}; }, bind() { return key => key; } },
      slots: {
        inject(owner, callback) { return callback(); },
        register(options, component) {
          registrations.push({ options, component });
          return () => { dispositions += 1; };
        },
      },
    };
    plugin.apply(ctx);
    assert.equal(registrations.filter(entry => entry.options.name === 'sidebar.panellist').length, 1);
    assert.equal(registrations.filter(entry => entry.options.name === 'main').length, 1);
    win.__DSH_WORKBENCH_ACTIVE__ = true;
    win.dispatch('dsh-workbench:presence');
    assert.equal(dispositions, 1, 'the sidebar registration is disposed while Workbench is active');
    assert.equal(registrations.filter(entry => entry.options.name === 'sidebar.panellist').length, 1);
    win.__DSH_WORKBENCH_ACTIVE__ = false;
    win.dispatch('dsh-workbench:presence');
    assert.equal(registrations.filter(entry => entry.options.name === 'sidebar.panellist').length, 2);
    assert.equal(registrations.filter(entry => entry.options.name === 'main').length, 1, 'the main panel stays registered');
  } finally {
    delete globalThis.window;
  }
});

test('manifest and display metadata point at existing files', async () => {
  const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  assert.equal(manifest.name, '@local/dsh-skills-console');
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.3');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.exports['./icon'], './icon.svg');
  for (const locale of ['zh', 'en']) {
    const meta = JSON.parse(await readFile(resolve(root, 'locale', locale + '.json'), 'utf8'));
    assert.ok(meta.meta.title.length > 0);
    assert.ok(meta.meta.description.length > 30);
    assert.equal(meta.meta.detail, undefined, 'README fallback is used; no preview document is declared');
  }
  const icon = await readFile(resolve(root, 'icon.svg'), 'utf8');
  assert.match(icon, /^<svg[^>]+width="36"[^>]+height="36"[^>]+viewBox="0 0 36 36"/);
  assert.doesNotMatch(icon, /<script|<style|<foreignObject|<image/i);
  for (const file of ['index.js', 'client.js', 'cordis.patch.yml', 'README.md', 'docs/API.md', 'icon.svg']) {
    await readFile(resolve(root, file));
  }
});
