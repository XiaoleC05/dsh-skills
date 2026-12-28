const { CapabilitiesPanel, focusCapabilityDetail } = (() => {
  // Engine switches can unmount the control that had focus; land on the first
  // operable switch, or on the detail heading when nothing is switchable.
  function focusCapabilityDetail(root) {
    if (!root || typeof root.querySelector !== 'function') return false;
    let target = null;
    try {
      target = root.querySelector('[data-skc-toggle]:not([disabled])') || root.querySelector('[data-skc-detail-title]');
    } catch (_error) {
      target = null;
    }
    if (!target || typeof target.focus !== 'function') return false;
    try {
      target.focus({ preventScroll: true });
    } catch (_error) {
      try { target.focus(); } catch (_ignored) { return false; }
    }
    return true;
  }

  function CapabilitiesPanel(props) {
    const t = props.t;
    const ctrl = props.controller || {};
    const data = ctrl.data || null;
    const [kind, setKind] = useState('skill');
    const [query, setQuery] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [engineChoice, setEngineChoice] = useState('all');
    const [quick, setQuick] = useState('all');
    const engines = useMemo(() => capabilityEngines(data), [data]);
    const rawGroups = data ? (kind === 'mcp' ? data.mcp : data.skills) : EMPTY_SKILLS;
    const groups = Array.isArray(rawGroups) ? rawGroups : EMPTY_SKILLS;
    const activeEngineId = engineChoice !== 'all' && engines.some((item) => item.id === engineChoice) ? engineChoice : 'all';
    const activeEngine = activeEngineId === 'all' ? null : (engines.find((item) => item.id === activeEngineId) || null);
    const scopeGroups = useMemo(() => capabilityGroupsForEngine(groups, activeEngineId), [groups, activeEngineId]);
    const searched = useMemo(() => filterCapabilityGroups(scopeGroups, query), [scopeGroups, query]);
    const filtered = useMemo(() => filterCapabilityGroupsByQuick(searched, quick, activeEngineId), [searched, quick, activeEngineId]);
    const quickCounts = useMemo(() => capabilityQuickCounts(scopeGroups, activeEngineId), [scopeGroups, activeEngineId]);
    const kindCounts = useMemo(() => ({
      skill: capabilityGroupsForEngine(data && data.skills, activeEngineId).length,
      mcp: capabilityGroupsForEngine(data && data.mcp, activeEngineId).length,
    }), [data, activeEngineId]);
    const selectedGroup = useMemo(() => {
      if (filtered.length === 0) return null;
      const found = filtered.find((item) => item && item.id === selectedId);
      return found || filtered[0] || null;
    }, [filtered, selectedId]);

    const detailRef = useRef(null);
    const previousEngineRef = useRef(activeEngineId);
    useEffect(() => {
      if (previousEngineRef.current === activeEngineId) return;
      previousEngineRef.current = activeEngineId;
      focusCapabilityDetail(detailRef.current);
    }, [activeEngineId]);

    const clearActionError = () => { if (typeof ctrl.clearActionError === 'function') ctrl.clearActionError(); };
    const pickKind = (next) => {
      if (next === kind) return;
      setKind(next);
      setSelectedId(null);
      clearActionError();
    };
    const pickGroup = (id) => { setSelectedId(id); clearActionError(); };
    const pickEngine = (id) => { setEngineChoice(id); clearActionError(); };
    const pickQuick = (next) => { setQuick(next); clearActionError(); };
    const clearFilters = () => { setQuery(''); setQuick('all'); clearActionError(); };
    const handleRefresh = () => {
      if (ctrl.refreshing) return;
      if (data) { if (typeof ctrl.refresh === 'function') ctrl.refresh(); }
      else if (typeof ctrl.retry === 'function') ctrl.retry();
    };

    const header = h(
      'div',
      { className: 'skc-head' },
      h(
        'div',
        { className: 'skc-headText' },
        h('h1', { className: 'skc-title', id: 'skc-cap-title' }, t('cap.title')),
        h('p', { className: 'skc-subtitle' }, t('cap.subtitle')),
      ),
      h(
        'div',
        { className: 'skc-headActions' },
        h(
          Button,
          {
            variant: 'secondary',
            onClick: handleRefresh,
            disabled: Boolean(ctrl.refreshing) || (Boolean(ctrl.loading) && !data),
            'data-skc-cap-refresh': 'true',
          },
          ctrl.refreshing ? h(Spinner, { size: 14 }) : h(Icon, { name: 'refresh', size: 14 }),
          t('cap.refresh'),
        ),
      ),
    );

    let body;
    if (!data) {
      if (ctrl.error) {
        body = h(
          'div',
          { className: 'skc-detailPanel' },
          h(
            'div',
            { className: 'skc-loadError', role: 'alert' },
            h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
            h('h2', { className: 'skc-loadErrorTitle' }, t('cap.error.title')),
            h('p', { className: 'skc-loadErrorBody' }, capabilityErrorMessage(t, ctrl.error)),
            h(Button, { variant: 'primary', onClick: () => { if (typeof ctrl.retry === 'function') ctrl.retry(); } }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
          ),
        );
      } else {
        body = h(ListLoading, { listLabel: t('cap.list.loading'), detailLabel: t('cap.list.loading') });
      }
    } else {
      const engineDisplayName = activeEngine ? activeEngine.name : activeEngineId;
      const kindDisplayName = t('cap.kind.' + kind);
      const kindTabs = [
        { id: 'skill', label: t('cap.kind.skill'), count: kindCounts.skill },
        { id: 'mcp', label: t('cap.kind.mcp'), count: kindCounts.mcp },
      ];
      const toolbar = h(
        'div',
        { className: 'skc-toolbar skc-capToolbar' },
        h(
          'div',
          { className: 'skc-tabs', role: 'group', 'aria-label': t('cap.kind.label') },
          kindTabs.map((tab) => h(
            'button',
            {
              key: tab.id,
              type: 'button',
              className: 'skc-tab',
              'aria-pressed': kind === tab.id ? 'true' : 'false',
              'data-skc-kind': tab.id,
              onClick: () => pickKind(tab.id),
            },
            h('span', null, tab.label),
            h('span', { className: 'skc-tabCount' }, String(tab.count)),
          )),
        ),
        h(
          'div',
          { className: 'skc-capFilters' },
          h(
            'div',
            { className: 'skc-search' },
            h('span', { className: 'skc-searchIcon' }, h(Icon, { name: 'search', size: 15 })),
            h('input', {
              className: 'skc-searchInput',
              type: 'text',
              inputMode: 'search',
              value: query,
              placeholder: t('cap.search.placeholder'),
              'aria-label': t('cap.search.label'),
              'data-skc-cap-search': 'true',
              autoComplete: 'off',
              spellCheck: false,
              onChange: (event) => setQuery(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Escape') setQuery(''); },
            }),
            query ? h(IconButton, { icon: 'close', label: t('action.clearSearch'), onClick: () => setQuery(''), className: 'skc-clearSearch' }) : null,
          ),
          h(
            'label',
            { className: 'skc-enginePick' },
            h('span', { className: 'skc-enginePickLabel' }, t('cap.engine.label')),
            h(
              'select',
              {
                className: 'skc-select',
                value: activeEngineId,
                'aria-label': t('cap.engine.label'),
                'data-skc-engine-select': 'true',
                onChange: (event) => pickEngine(event.target.value),
              },
              h('option', { value: 'all' }, t('cap.engine.all')),
              engines.map((engineInfo) => h('option', { key: engineInfo.id, value: engineInfo.id }, engineInfo.name)),
            ),
          ),
        ),
      );

      const quickChips = [
        { id: 'all', label: tr(t, 'cap.quick.all', { count: quickCounts.all }) },
        { id: 'conflict', label: tr(t, 'cap.quick.conflict', { count: quickCounts.conflict }) },
        { id: 'changed', label: tr(t, 'cap.quick.changed', { count: quickCounts.changed }) },
      ];
      const subbar = h(
        'div',
        { className: 'skc-capSubbar' },
        h(
          'div',
          { className: 'skc-tabs skc-quickTabs', role: 'group', 'aria-label': t('cap.quick.label') },
          quickChips.map((chip) => h(
            'button',
            {
              key: chip.id,
              type: 'button',
              className: 'skc-tab',
              'aria-pressed': quick === chip.id ? 'true' : 'false',
              'data-skc-quick': chip.id,
              onClick: () => pickQuick(chip.id),
            },
            h('span', null, chip.label),
          )),
        ),
        h(
          'p',
          {
            className: 'skc-engineModeNote',
            'data-skc-engine-mode': activeEngineId === 'all' ? 'readonly' : 'editable',
            'data-skc-engine-note': 'true',
          },
          activeEngineId === 'all'
            ? t('cap.engine.modeAll')
            : tr(t, 'cap.engine.modeOne', { engine: engineDisplayName }),
        ),
      );

      let listBody;
      if (groups.length === 0) {
        listBody = h(
          'div',
          { className: 'skc-listEmpty', 'data-skc-empty': 'none' },
          h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: kind === 'mcp' ? 'sliders' : 'spark', size: 18 })),
          h('p', { className: 'skc-listEmptyTitle' }, t(kind === 'mcp' ? 'cap.empty.mcp.title' : 'cap.empty.skills.title')),
          h('p', { className: 'skc-listEmptyBody' }, t(kind === 'mcp' ? 'cap.empty.mcp.body' : 'cap.empty.skills.body')),
        );
      } else if (scopeGroups.length === 0) {
        const engineEmptyVars = { engine: engineDisplayName, kind: kindDisplayName };
        listBody = h(
          'div',
          { className: 'skc-listEmpty', 'data-skc-empty': 'engine' },
          h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: 'lock', size: 18 })),
          h('p', { className: 'skc-listEmptyTitle' }, tr(t, 'cap.empty.engine.title', engineEmptyVars)),
          h('p', { className: 'skc-listEmptyBody' }, tr(t, 'cap.empty.engine.body', engineEmptyVars)),
          h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: () => pickEngine('all') }, t('cap.empty.engine.action'))),
        );
      } else if (filtered.length === 0) {
        listBody = h(
          'div',
          { className: 'skc-listEmpty', 'data-skc-empty': 'noMatches' },
          h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: 'search', size: 18 })),
          h('p', { className: 'skc-listEmptyTitle' }, t('cap.empty.noMatches.title')),
          h('p', { className: 'skc-listEmptyBody' }, t('cap.empty.noMatches.body')),
          query || quick !== 'all'
            ? h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: clearFilters }, t('action.clearFilters')))
            : null,
        );
      } else {
        listBody = h(
          'ul',
          { ref: props.listRef, className: 'skc-list', 'aria-label': t('cap.list.label') },
          filtered.map((group) => {
            const selected = Boolean(selectedGroup && group && selectedGroup.id === group.id);
            const variants = Array.isArray(group.variants) ? group.variants.filter(Boolean) : [];
            const stats = capabilityGroupStats(group);
            const engineStats = activeEngineId === 'all' ? null : capabilityGroupEngineStats(group, activeEngineId);
            const overriddenCount = engineStats ? engineStats.overridden : stats.overridden;
            const duplicates = typeof group.duplicateCount === 'number' ? group.duplicateCount : variants.length;
            let desc = '';
            if (kind === 'mcp') {
              const transports = [];
              for (const variant of variants) {
                if (variant && variant.transport && transports.indexOf(variant.transport) === -1) transports.push(variant.transport);
              }
              desc = transports.join(' / ');
            } else {
              desc = group.description || (variants[0] && variants[0].description) || '';
            }
            const badges = [];
            if (group.conflict === true) badges.push(h(Badge, { key: 'conflict', tone: 'danger' }, t('cap.badge.conflict')));
            if (variants.length > 1) badges.push(h(Badge, { key: 'variants' }, tr(t, 'cap.badge.variants', { count: variants.length })));
            if (duplicates > 1) badges.push(h(Badge, { key: 'duplicates', tone: 'quiet' }, tr(t, 'cap.badge.duplicates', { count: duplicates })));
            if (overriddenCount > 0) badges.push(h(Badge, { key: 'changed', tone: 'warn' }, tr(t, 'cap.badge.overriddenCount', { count: overriddenCount })));
            else badges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));
            const metaText = engineStats
              ? (engineStats.controllable > 0
                ? tr(t, 'cap.list.metaEngine', { controllable: engineStats.controllable, enabled: engineStats.enabled })
                : tr(t, 'cap.list.metaEngineReadonly', { enabled: engineStats.enabled }))
              : tr(t, 'cap.list.meta', { enabled: stats.enabled });
            return h(
              'li',
              { key: group.id || group.name },
              h(
                'button',
                {
                  type: 'button',
                  className: 'skc-itemBtn',
                  'aria-current': selected ? 'true' : undefined,
                  'data-skc-group': group.id || '',
                  onClick: () => pickGroup(group.id || group.name),
                },
                h('span', { className: 'skc-itemIcon skc-itemIcon--cap' }, h(Icon, { name: kind === 'mcp' ? 'sliders' : 'spark', size: 16 })),
                h(
                  'span',
                  { className: 'skc-itemMain' },
                  h('span', { className: 'skc-itemTop' }, h('span', { className: 'skc-itemName' }, group.name || t('source.unknown')), badges),
                  h('span', { className: classNames('skc-itemDesc', !desc && 'skc-itemDesc--empty') }, desc || '—'),
                  h('span', { className: 'skc-itemMeta' }, h('span', { className: 'skc-dot' }), h('span', { className: 'skc-itemMetaText' }, metaText)),
                ),
              ),
            );
          }),
        );
      }

      const listPanel = h(
        'aside',
        { className: 'skc-listPanel', 'aria-label': t('cap.list.label') },
        h('div', { className: 'skc-listHead', 'aria-live': 'polite', 'aria-atomic': 'true' }, h('span', null, tr(t, 'cap.list.summary', { shown: filtered.length, total: scopeGroups.length }))),
        listBody,
      );

      let detailPanel;
      if (!selectedGroup) {
        detailPanel = h(
          'section',
          { ref: detailRef, className: 'skc-detailPanel', 'aria-label': t('cap.title') },
          h(
            'div',
            { className: 'skc-welcome' },
            h('span', { className: 'skc-welcomeArt' }, h(Icon, { name: 'sliders', size: 32 })),
            h('h2', { className: 'skc-welcomeTitle', tabIndex: -1, 'data-skc-detail-title': 'true' }, t('cap.welcome.title')),
            h('p', { className: 'skc-welcomeBody' }, t('cap.welcome.body')),
          ),
        );
      } else {
        const variantList = Array.isArray(selectedGroup.variants) ? selectedGroup.variants.filter(Boolean) : [];
        const stats = capabilityGroupStats(selectedGroup);
        const headerOverridden = activeEngineId === 'all' ? stats.overridden : capabilityGroupEngineStats(selectedGroup, activeEngineId).overridden;
        const duplicates = typeof selectedGroup.duplicateCount === 'number' ? selectedGroup.duplicateCount : variantList.length;
        const groupBadges = [];
        groupBadges.push(h(Badge, { key: 'kind', tone: 'accent' }, t('cap.kind.' + kind)));
        if (selectedGroup.conflict === true) groupBadges.push(h(Badge, { key: 'conflict', tone: 'danger' }, t('cap.badge.conflict')));
        if (variantList.length > 1) groupBadges.push(h(Badge, { key: 'variants' }, tr(t, 'cap.badge.variants', { count: variantList.length })));
        if (duplicates > 1) groupBadges.push(h(Badge, { key: 'duplicates', tone: 'quiet' }, tr(t, 'cap.badge.duplicates', { count: duplicates })));
        if (headerOverridden > 0) groupBadges.push(h(Badge, { key: 'changed', tone: 'warn' }, tr(t, 'cap.badge.overriddenCount', { count: headerOverridden })));
        else groupBadges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));

        const notices = [];
        if (selectedGroup.conflict === true) notices.push(h(Notice, { key: 'conflict', tone: 'warn' }, t('cap.notice.conflict')));
        // Only mention merged display when bindings outnumber distinct variants.
        if (variantList.length > 0 && duplicates > variantList.length) notices.push(h(Notice, { key: 'merged' }, tr(t, 'cap.notice.merged', { duplicates, variants: variantList.length })));

        detailPanel = h(
          'section',
          { ref: detailRef, className: 'skc-detailPanel', 'aria-label': selectedGroup.name || t('cap.title'), 'data-skc-group-detail': selectedGroup.id || '' },
          h(
            'div',
            { className: 'skc-detailBody' },
            h(
              'div',
              { className: 'skc-detailHead' },
              h(
                'div',
                { className: 'skc-detailTitleGroup' },
                h('h2', { className: 'skc-detailName', tabIndex: -1, 'data-skc-detail-title': 'true' }, selectedGroup.name || t('source.unknown')),
                h('div', { className: 'skc-detailBadges' }, groupBadges),
              ),
            ),
            notices.length > 0 ? h('div', { className: 'skc-capNotices' }, notices) : null,
            h(
              'div',
              { className: 'skc-capVariants' },
              variantList.map((variant, index) => h(CapabilityVariantCard, {
                key: variant.id || ('variant-' + index),
                t,
                kind,
                group: selectedGroup,
                variant,
                index,
                engines,
                engine: activeEngine,
                pending: ctrl.pending || EMPTY_PENDING,
                onPickEngine: pickEngine,
                onToggle: ctrl.toggle,
              })),
            ),
          ),
        );
      }

      body = h(
        React.Fragment,
        null,
        toolbar,
        subbar,
        ctrl.refreshError ? h(RetryNotice, {
          message: capabilityErrorMessage(t, ctrl.refreshError), label: t('action.retry'), busy: ctrl.refreshing, onRetry: handleRefresh,
        }) : null,
        ctrl.actionError
          ? h(Notice, { tone: 'error' }, tr(t, 'cap.actionError', { message: (ctrl.actionError && ctrl.actionError.message) || '' }))
          : null,
        h('div', { className: 'skc-grid' }, listPanel, detailPanel),
      );
    }

    return h(
      React.Fragment,
      null,
      header,
      h('div', { className: 'skc-capBody' }, h(Notice, null, t('cap.baseline')), body),
    );
  }
  return { CapabilitiesPanel, focusCapabilityDetail };
})();
