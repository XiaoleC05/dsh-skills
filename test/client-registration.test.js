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
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'layout']);
  assert.equal(typeof plugin.apply, 'function');

  let dictionaries;
  let currentLocale = 'zh';
  const registrations = [];
  const effects = [];
  const selectedPanels = [];
  const ctx = {
    layout: {
      selectPanel(id) { selectedPanels.push(id); },
    },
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
  const footer = registrations.find((entry) => entry.options.name === 'sidebar.footer.action');
  assert.ok(footer, 'registers the persistent sidebar footer action');
  assert.equal(footer.options.id, 'skills-console');
  assert.equal(footer.options.locale, 'skillsConsole');
  assert.equal(typeof footer.component, 'function');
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

  const tree = footer.component({
    t: (key) => dictionaries.en[key] ?? key,
    wide: true,
    usePanelInfo: (selector) => selector({ activePanelId: 'conversation' }),
  });
  const footerWrap = tree.props.children[1];
  const footerButton = footerWrap.props.children;
  assert.equal(footerButton.props['aria-label'], 'Open Skills console');
  footerButton.props.onClick();
  assert.deepEqual(selectedPanels, ['skills-console']);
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
