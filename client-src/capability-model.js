const { capabilityCellKey, capabilityDomId, buildToggleRequest, capabilityCellTogglable, capabilityCellOverridden, capabilityCellReason, capabilityCellState, capabilityOriginLabel, capabilityErrorMessage, capabilityEngines, normalizeCapabilitiesPayload, applyCapabilitiesToggle, filterCapabilityGroups, capabilityVariantStats, capabilityGroupStats, capabilityCellForEngine, capabilityGroupEngineStats, capabilityGroupsForEngine, capabilityGroupOverriddenForEngine, capabilityQuickCounts, filterCapabilityGroupsByQuick } = (() => {
  const CAP_REASON_KEYS = {
    unsupported: 'cap.reason.unsupported',
    not_controllable: 'cap.reason.readonly',
    'native-discovery': 'cap.reason.nativeDiscovery',
  };

  const CAP_ORIGIN_KEYS = {
    dsh: 'cap.origin.dsh',
    external: 'cap.origin.external',
    native: 'cap.origin.native',
    builtin: 'cap.origin.builtin',
    bundled: 'cap.origin.builtin',
    registry: 'cap.origin.registry',
    workspace: 'cap.origin.workspace',
    project: 'cap.origin.workspace',
    user: 'cap.origin.user',
  };


  function capabilityCellKey(kind, variantId, engine) {
    return [kind === 'mcp' ? 'mcp' : 'skill', String(variantId == null ? '' : variantId), String(engine == null ? '' : engine)].join('|');
  }

  function capabilityDomId(value) {
    return String(value == null ? '' : value).replace(/[^A-Za-z0-9_-]+/g, '-');
  }

  // Only these four keys ever leave the client for the toggle route.
  function buildToggleRequest(kind, variantId, engine, enabled) {
    return {
      kind: kind === 'mcp' ? 'mcp' : 'skill',
      variantId: String(variantId == null ? '' : variantId),
      engine: String(engine == null ? '' : engine),
      enabled: Boolean(enabled),
    };
  }

  function capabilityCellTogglable(cell) {
    return Boolean(cell && cell.supported === true && cell.controllable === true);
  }

  function capabilityCellOverridden(cell) {
    if (!cell) return false;
    if (typeof cell.overridden === 'boolean') return cell.overridden;
    return typeof cell.baseline === 'boolean' && typeof cell.enabled === 'boolean' && cell.baseline !== cell.enabled;
  }

  function capabilityCellReason(t, cell) {
    if (!cell) return t('cap.reason.unknown');
    if (capabilityCellTogglable(cell)) return '';
    const code = typeof cell.reason === 'string' ? cell.reason : '';
    if (code && CAP_REASON_KEYS[code]) return t(CAP_REASON_KEYS[code]);
    if (code) return code;
    return cell.supported === true ? t('cap.reason.readonly') : t('cap.reason.unsupported');
  }

  function capabilityCellState(t, cell) {
    if (!cell) return t('cap.state.unknown');
    if (cell.supported !== true) return t('cap.state.unsupported');
    return cell.enabled === true ? t('cap.state.on') : t('cap.state.off');
  }

  function capabilityOriginLabel(t, origin) {
    const value = origin == null ? '' : String(origin);
    const key = value && CAP_ORIGIN_KEYS[value.toLowerCase()];
    return key ? t(key) : value;
  }

  function capabilityErrorMessage(t, error) {
    if (error && error.code === 'not_found') return t('cap.error.notFound');
    if (error && error.code === 'not_controllable') return t('cap.error.notControllable');
    return errorMessage(t, error);
  }

  function capabilityEngines(data) {
    const list = data && Array.isArray(data.engines) ? data.engines : [];
    return list.filter((engine) => engine && typeof engine.id === 'string' && engine.id.length > 0).map((engine) => Object.assign({}, engine, {
      id: engine.id,
      name: typeof engine.name === 'string' && engine.name ? engine.name : engine.id,
      kind: typeof engine.kind === 'string' ? engine.kind : '',
    }));
  }

  function normalizeCapabilitiesPayload(payload) {
    const source = payload && typeof payload === 'object' ? payload : {};
    return Object.assign({}, source, {
      engines: capabilityEngines(source),
      skills: Array.isArray(source.skills) ? source.skills : [],
      mcp: Array.isArray(source.mcp) ? source.mcp : [],
      summary: source.summary && typeof source.summary === 'object' && !Array.isArray(source.summary) ? source.summary : {},
    });
  }

  // A toggle response replaces the whole catalog. Anything without the three
  // catalog arrays is rejected so the previous state stays on screen.
  function applyCapabilitiesToggle(previous, payload) {
    const caps = payload && payload.capabilities;
    if (!caps || typeof caps !== 'object' || !Array.isArray(caps.engines) || !Array.isArray(caps.skills) || !Array.isArray(caps.mcp)) return previous;
    return normalizeCapabilitiesPayload(Object.assign({}, previous || {}, caps));
  }

  function capabilitySearchText(group) {
    if (!group || typeof group !== 'object') return '';
    const parts = [];
    const push = (value) => { if (typeof value === 'string' && value) parts.push(value); };
    push(group.name);
    push(group.description);
    push(group.id);
    const variants = Array.isArray(group.variants) ? group.variants : [];
    for (const variant of variants) {
      if (!variant) continue;
      push(variant.name);
      push(variant.description);
      push(variant.hash);
      push(variant.fingerprint);
      push(variant.transport);
      push(variant.origin);
      push(variant.path);
      const bindings = Array.isArray(variant.bindings) ? variant.bindings : [];
      for (const binding of bindings) {
        if (!binding) continue;
        push(binding.label);
        push(binding.path);
        push(binding.engine);
      }
    }
    return parts.join(' ').toLowerCase();
  }

  function filterCapabilityGroups(groups, query) {
    const list = Array.isArray(groups) ? groups : [];
    const needle = String(query == null ? '' : query).trim().toLowerCase();
    if (!needle) return list;
    return list.filter((group) => capabilitySearchText(group).includes(needle));
  }

  function capabilityVariantStats(variant) {
    const engines = variant && variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
    let total = 0;
    let enabled = 0;
    let overridden = 0;
    for (const id of Object.keys(engines)) {
      total += 1;
      const cell = engines[id];
      if (cell && cell.enabled === true) enabled += 1;
      if (capabilityCellOverridden(cell)) overridden += 1;
    }
    return { total, enabled, overridden };
  }

  function capabilityGroupStats(group) {
    const variants = group && Array.isArray(group.variants) ? group.variants : [];
    let total = 0;
    let enabled = 0;
    let overridden = 0;
    let controllable = 0;
    for (const variant of variants) {
      const engines = variant && variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
      for (const id of Object.keys(engines)) {
        total += 1;
        const cell = engines[id];
        if (cell && cell.enabled === true) enabled += 1;
        if (capabilityCellOverridden(cell)) overridden += 1;
        if (capabilityCellTogglable(cell)) controllable += 1;
      }
    }
    return { variants: variants.length, total, enabled, overridden, controllable };
  }

  function capabilityCellForEngine(variant, engineId) {
    if (!variant || !engineId || !variant.engines || typeof variant.engines !== 'object') return null;
    return variant.engines[engineId] || null;
  }

  // Per-engine group totals: only supported variants count toward enabled/controllable.
  function capabilityGroupEngineStats(group, engineId) {
    const variants = group && Array.isArray(group.variants) ? group.variants : [];
    let supported = 0;
    let controllable = 0;
    let enabled = 0;
    let overridden = 0;
    for (const variant of variants) {
      const cell = capabilityCellForEngine(variant, engineId);
      if (!cell || cell.supported !== true) continue;
      supported += 1;
      if (cell.controllable === true) controllable += 1;
      if (cell.enabled === true) enabled += 1;
      if (capabilityCellOverridden(cell)) overridden += 1;
    }
    return { supported, controllable, enabled, overridden, readonly: supported > 0 && controllable === 0 };
  }

  function capabilityGroupsForEngine(groups, engineId) {
    const list = Array.isArray(groups) ? groups : [];
    if (!engineId || engineId === 'all') return list;
    return list.filter((group) => capabilityGroupEngineStats(group, engineId).supported > 0);
  }

  function capabilityGroupOverriddenForEngine(group, engineId) {
    if (!engineId || engineId === 'all') return capabilityGroupStats(group).overridden;
    return capabilityGroupEngineStats(group, engineId).overridden;
  }

  function capabilityQuickCounts(groups, engineId) {
    const list = capabilityGroupsForEngine(groups, engineId);
    let conflict = 0;
    let changed = 0;
    for (const group of list) {
      if (!group) continue;
      if (group.conflict === true) conflict += 1;
      if (capabilityGroupOverriddenForEngine(group, engineId) > 0) changed += 1;
    }
    return { all: list.length, conflict, changed };
  }

  function filterCapabilityGroupsByQuick(groups, quick, engineId) {
    const list = capabilityGroupsForEngine(groups, engineId);
    if (quick === 'conflict') return list.filter((group) => group && group.conflict === true);
    if (quick === 'changed') return list.filter((group) => capabilityGroupOverriddenForEngine(group, engineId) > 0);
    return list;
  }
  return { capabilityCellKey, capabilityDomId, buildToggleRequest, capabilityCellTogglable, capabilityCellOverridden, capabilityCellReason, capabilityCellState, capabilityOriginLabel, capabilityErrorMessage, capabilityEngines, normalizeCapabilitiesPayload, applyCapabilitiesToggle, filterCapabilityGroups, capabilityVariantStats, capabilityGroupStats, capabilityCellForEngine, capabilityGroupEngineStats, capabilityGroupsForEngine, capabilityGroupOverriddenForEngine, capabilityQuickCounts, filterCapabilityGroupsByQuick };
})();
