function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'skills-console: dictionaries');
  const t = ctx.locale.bind(NS);
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay' }, SkillsToastHost));
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
  }, SkillsConsolePage));
  // Keep the standalone launcher registered even while Workbench is active.
  // Workbench additionally links to the same main panel from its home card.
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 5,
    label: () => t('panel.label'),
    locale: NS,
  }, SkillsPanelIcon));
}

const plugin = {
  inject: ['slots', 'locale'],
  apply,
};
// Test-only pure helpers and presentational components; not plugin API.
Object.defineProperty(plugin, '__test', {
  enumerable: false,
  value: {
    zh,
    en,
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
    capabilityGroupEngineStats,
    capabilityGroupsForEngine,
    capabilityQuickCounts,
    filterCapabilityGroupsByQuick,
    focusCapabilityDetail,
    buildToggleRequest,
    useCapabilitiesController,
    CapabilitiesPanel,
    CapabilityVariantCard,
    ScopeSelect,
  },
});
