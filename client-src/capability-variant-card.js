const { CapabilityVariantCard } = (() => {
  // One variant card: description, bindings, then either the read-only
  // all-engine matrix or the switch for the chosen engine.
  function CapabilityVariantCard(props) {
    const t = props.t;
    const kind = props.kind === 'mcp' ? 'mcp' : 'skill';
    const isMcp = kind === 'mcp';
    const group = props.group || {};
    const variant = props.variant || {};
    const index = typeof props.index === 'number' ? props.index : 0;
    const engines = Array.isArray(props.engines) ? props.engines : [];
    const chosen = props.engine || null;
    const pending = props.pending || EMPTY_PENDING;
    const variantEngines = variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
    const variantId = variant.id || (isMcp ? variant.fingerprint : variant.hash) || ('variant-' + index);
    const fallbackEngines = Object.keys(variantEngines).map((id) => ({ id, name: id }));
    const cells = engines.length > 0 ? engines : fallbackEngines;
    const stats = capabilityVariantStats(variant);
    const fingerprint = (isMcp ? variant.fingerprint : variant.hash) || '';
    const title = variant.name || group.name || variantId;

    const headBadges = [];
    if (variant.origin) headBadges.push(h(Badge, { key: 'origin' }, capabilityOriginLabel(t, variant.origin)));
    if (isMcp && variant.transport) headBadges.push(h(Badge, { key: 'transport', tone: 'accent' }, String(variant.transport)));
    // With a concrete engine chosen, report that engine's cell only.
    let headSupported = true;
    let headOverridden = stats.overridden;
    if (chosen) {
      const chosenCell = variantEngines[chosen.id];
      headSupported = Boolean(chosenCell && chosenCell.supported === true);
      headOverridden = capabilityCellOverridden(chosenCell) ? 1 : 0;
    }
    if (!chosen || headSupported) {
      if (headOverridden > 0) headBadges.push(h(Badge, { key: 'changed', tone: 'warn' }, chosen ? t('cap.badge.overridden') : tr(t, 'cap.badge.overriddenCount', { count: headOverridden })));
      else headBadges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));
    }

    const description = isMcp
      ? t('cap.variant.mcpNote')
      : (variant.description || group.description || '');
    const descriptionNode = h(
      'div',
      { className: 'skc-capSection' },
      h('p', { className: 'skc-sectionLabel' }, t('cap.variant.description')),
      h('p', { className: classNames('skc-detailText', !isMcp && !description && 'skc-capMuted') }, description || t('cap.variant.noDescription')),
    );

    const bindings = Array.isArray(variant.bindings) ? variant.bindings.filter(Boolean) : [];
    let bindingsNode;
    if (bindings.length > 0) {
      bindingsNode = h(
        'ul',
        { className: 'skc-bindingList' },
        bindings.map((binding, i) => {
          const engineInfo = engines.find((item) => item.id === binding.engine);
          const label = binding.label || (engineInfo && engineInfo.name) || binding.engine || '—';
          return h(
            'li',
            { key: (binding.engine || 'binding') + ':' + i, className: 'skc-bindingItem' },
            h(Badge, null, label),
            binding.path ? h('span', { className: 'skc-mono skc-bindingPath' }, binding.path) : null,
          );
        }),
      );
    } else if (variant.path) {
      bindingsNode = h('span', { className: 'skc-mono' }, variant.path);
    } else {
      bindingsNode = h('p', { className: 'skc-detailText skc-capMuted' }, t('cap.variant.noBindings'));
    }
    const bindingSection = h(
      'div',
      { className: 'skc-capSection' },
      h('p', { className: 'skc-sectionLabel' }, t('cap.variant.bindings')),
      bindingsNode,
    );

    let engineNode;
    if (!chosen) {
      engineNode = h(
        React.Fragment,
        null,
        h('p', { className: 'skc-capHint' }, t('cap.engine.hintAll')),
        h(
          'div',
          { className: 'skc-capMatrixWrap' },
          h(
            'table',
            { className: 'skc-capMatrix' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col' }, t('cap.engine.header')),
              h('th', { scope: 'col' }, t('cap.engine.headerState')),
            )),
            h(
              'tbody',
              null,
              cells.map((engineInfo) => {
                const cell = variantEngines[engineInfo.id];
                const supported = Boolean(cell && cell.supported === true);
                const readonly = supported && cell.controllable !== true;
                const overridden = capabilityCellOverridden(cell);
                const reason = capabilityCellTogglable(cell) ? '' : capabilityCellReason(t, cell);
                const stateTone = supported ? (cell.enabled === true ? 'success' : 'neutral') : 'neutral';
                return h(
                  'tr',
                  { key: engineInfo.id, 'data-skc-engine': engineInfo.id, 'data-skc-matrix-row': 'true' },
                  h(
                    'td',
                    null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'skc-engineLink',
                        'data-skc-engine-link': engineInfo.id,
                        'aria-label': tr(t, 'cap.engine.open', { engine: engineInfo.name || engineInfo.id }),
                        onClick: () => props.onPickEngine(engineInfo.id),
                      },
                      h(Icon, { name: 'chevron', size: 12 }),
                      h('span', null, engineInfo.name || engineInfo.id),
                    ),
                  ),
                  h(
                    'td',
                    null,
                    h(
                      'div',
                      { className: 'skc-matrixState' },
                      h(Badge, { tone: stateTone }, capabilityCellState(t, cell)),
                      readonly ? h(Badge, { tone: 'quiet' }, t('cap.badge.readonly')) : null,
                      supported ? (overridden ? h(Badge, { tone: 'warn' }, t('cap.badge.overridden')) : h(Badge, { tone: 'quiet' }, t('cap.badge.baseline'))) : null,
                    ),
                    reason ? h('p', { className: 'skc-cellNote' }, tr(t, 'cap.reason.label', { reason })) : null,
                  ),
                );
              }),
            ),
          ),
        ),
      );
    } else {
      const engineInfo = chosen;
      const engineTitle = engineInfo.name || engineInfo.id;
      const cell = variantEngines[engineInfo.id];
      const key = capabilityCellKey(kind, variantId, engineInfo.id);
      const isPending = Boolean(pending[key]);
      const supported = Boolean(cell && cell.supported === true);
      const togglable = capabilityCellTogglable(cell);
      const enabledNow = Boolean(cell && cell.enabled === true);
      const overridden = capabilityCellOverridden(cell);
      const readonly = supported && cell.controllable !== true;
      const reason = togglable ? '' : capabilityCellReason(t, cell);
      const reasonId = 'skc-cap-reason-' + capabilityDomId(variantId) + '-' + capabilityDomId(engineInfo.id);
      const stateTone = supported ? (enabledNow ? 'success' : 'neutral') : 'neutral';
      const toggleProps = {
        type: 'button',
        role: 'switch',
        className: 'skc-switch',
        'data-skc-toggle': key,
        'aria-checked': enabledNow ? 'true' : 'false',
        'aria-label': tr(t, 'cap.switch.label', { name: title, engine: engineTitle }),
        disabled: !togglable || isPending,
        onClick: () => {
          if (!togglable || isPending) return;
          props.onToggle(kind, variantId, engineInfo.id, !enabledNow, group.name || variant.name || variantId, engineTitle);
        },
      };
      if (reason) toggleProps['aria-describedby'] = reasonId;
      engineNode = h(
        React.Fragment,
        null,
        h('p', { className: 'skc-capHint' }, tr(t, 'cap.engine.hintOne', { engine: engineTitle })),
        h(
          'div',
          { className: 'skc-engineRow', 'data-skc-engine': engineInfo.id, 'data-skc-toggle-row': 'true', 'aria-busy': isPending ? 'true' : undefined },
          h(
            'div',
            { className: 'skc-engineMain' },
            h(
              'div',
              { className: 'skc-engineTitleRow' },
              h('span', { className: 'skc-engineName' }, engineTitle),
              h(Badge, { tone: stateTone }, capabilityCellState(t, cell)),
              readonly ? h(Badge, { tone: 'quiet' }, t('cap.badge.readonly')) : null,
              supported ? (overridden ? h(Badge, { tone: 'warn' }, t('cap.badge.overridden')) : h(Badge, { tone: 'quiet' }, t('cap.badge.baseline'))) : null,
            ),
            reason
              ? h('p', { className: 'skc-cellNote skc-cellReason', id: reasonId }, tr(t, 'cap.reason.label', { reason }))
              : (isPending ? h('p', { className: 'skc-cellNote' }, t('cap.state.pending')) : null),
          ),
          h(
            'div',
            { className: 'skc-engineControl' },
            isPending ? h(Spinner, { size: 14 }) : null,
            h('button', toggleProps, h('span', { className: 'skc-switchThumb' })),
          ),
        ),
      );
    }

    const engineSection = h(
      'div',
      { className: 'skc-capSection' },
      h('p', { className: 'skc-sectionLabel' }, t('cap.variant.enginesTitle')),
      engineNode,
    );

    return h(
      'article',
      { className: 'skc-variant', 'data-skc-variant': variantId },
      h(
        'div',
        { className: 'skc-variantHead' },
        h(
          'div',
          { className: 'skc-variantTitleWrap' },
          h('h3', { className: 'skc-variantTitle' }, tr(t, 'cap.variant.title', { index: index + 1 })),
          h(
            'span',
            { className: 'skc-mono skc-variantHash' },
            (isMcp ? t('cap.variant.fingerprint') : t('cap.variant.hash')) + ' · ' + (fingerprint || '—'),
          ),
        ),
        h('div', { className: 'skc-detailBadges' }, headBadges),
      ),
      descriptionNode,
      bindingSection,
      engineSection,
    );
  }
  return { CapabilityVariantCard };
})();
