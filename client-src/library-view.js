const { renderLibrary } = (() => {
  function renderLibrary(t, library, view) {
    const { state, loading, loadError, refreshing, selection, detail, detailLoading, detailError, setDetailNonce, onDirtyChange, filter, setFilter, query, setQuery, modal, exportingId, cloningId, openModal, guardAction, handleSaved, handleRefresh, handleRetryLoad, handleExport, handleClone } = library;
    const skills = state && Array.isArray(state.skills) ? state.skills : EMPTY_SKILLS;
    const countsSource = state && state.counts ? state.counts : null;
    const isProject = (item) => item.source === 'project-dsh' || item.source === 'project-agents';
    const libraryCount = countsSource && typeof countsSource.library === 'number' ? countsSource.library : skills.filter((item) => item.source === 'library').length;
    const projectCount = countsSource && typeof countsSource.project === 'number' ? countsSource.project : skills.filter(isProject).length;
    const totalCount = countsSource && typeof countsSource.total === 'number' ? countsSource.total : skills.length;
    const externalCount = countsSource && typeof countsSource.external === 'number' ? countsSource.external : Math.max(0, totalCount - libraryCount - projectCount);
    const invalidCount = countsSource && typeof countsSource.invalid === 'number' ? countsSource.invalid : skills.filter((item) => item.valid === false).length;
    const queryText = query.trim().toLowerCase();
    const filtered = useMemo(() => {
      return skills.filter((item) => {
        if (filter === 'library' && item.source !== 'library') return false;
        if (filter === 'project' && !isProject(item)) return false;
        if (filter === 'external' && (item.source === 'library' || isProject(item))) return false;
        if (filter === 'invalid' && item.valid !== false) return false;
        if (queryText) {
          const haystack = [item.name, item.description, item.whenToUse, item.source, sourceLabel(t, item), item.workspace && item.workspace.title, item.workspace && item.workspace.path]
            .filter(Boolean).join(' ').toLowerCase();
          if (!haystack.includes(queryText)) return false;
        }
        return true;
      });
    }, [skills, filter, queryText, t]);

    const tabs = [
      { id: 'all', label: t('filter.all'), count: totalCount },
      { id: 'library', label: t('filter.library'), count: libraryCount },
      { id: 'project', label: t('filter.project'), count: projectCount },
      { id: 'external', label: t('filter.external'), count: externalCount },
      { id: 'invalid', label: t('filter.invalid'), count: invalidCount, danger: true },
    ];
    const selectedId = selection && selection.kind === 'skill' ? selection.id : null;

    const refreshControl = h(IconButton, {
      icon: refreshing || loading ? undefined : 'refresh',
      label: t('action.refresh'),
      onClick: handleRefresh,
      disabled: loading || refreshing,
    }, refreshing ? h(Spinner, { size: 14 }) : h(Icon, { name: 'refresh', size: 16 }));

    const header = h(
      'div',
      { className: 'skc-head' },
      h(
        'div',
        { className: 'skc-headText' },
        h('h1', { className: 'skc-title', id: 'skc-title' }, t('page.title')),
        h('p', { className: 'skc-subtitle' }, t('page.subtitle')),
      ),
      h(
        'div',
        { className: 'skc-headActions' },
        refreshControl,
        h(Button, { variant: 'secondary', 'aria-haspopup': 'dialog', onClick: () => openModal({ type: 'import' }), disabled: loading || !state }, h(Icon, { name: 'upload', size: 14 }), t('action.import')),
        h(Button, { variant: 'primary', onClick: () => guardAction({ type: 'new' }), disabled: loading || !state }, h(Icon, { name: 'plus', size: 15 }), t('action.new')),
      ),
    );

    let content;
    if (loading && !state) {
      content = h(ListLoading, { listLabel: t('list.loading'), detailLabel: t('detail.loading') });
    } else if (loadError && !state) {
      content = h(
        'div',
        { className: 'skc-detailPanel', style: { marginTop: '22px' } },
        h(
          'div',
          { className: 'skc-loadError', role: 'alert' },
          h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
          h('h2', { className: 'skc-loadErrorTitle' }, t('library.errorTitle')),
          h('p', { className: 'skc-loadErrorBody' }, errorMessage(t, loadError)),
          h(Button, { variant: 'primary', onClick: handleRetryLoad }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
        ),
      );
    } else {
      const toolbar = h(
        'div',
        { className: 'skc-toolbar' },
        h(
          'div',
          { className: 'skc-tabs', role: 'group', 'aria-label': t('list.label') },
          tabs.map((tab) => h(
            'button',
            {
              key: tab.id,
              type: 'button',
              className: classNames('skc-tab', tab.danger && 'skc-tab--danger'),
              'aria-pressed': filter === tab.id ? 'true' : 'false',
              onClick: () => setFilter(tab.id),
            },
            h('span', null, tab.label),
            h('span', { className: 'skc-tabCount' }, String(tab.count)),
          )),
        ),
        h(
          'div',
          { className: 'skc-search' },
          h('span', { className: 'skc-searchIcon' }, h(Icon, { name: 'search', size: 15 })),
          h('input', {
            className: 'skc-searchInput',
            type: 'text',
            inputMode: 'search',
            value: query,
            placeholder: t('search.placeholder'),
            'aria-label': t('search.label'),
            autoComplete: 'off',
            spellCheck: false,
            onChange: (event) => setQuery(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Escape') setQuery(''); },
          }),
          query ? h(IconButton, { icon: 'close', label: t('action.clearSearch'), onClick: () => setQuery(''), className: 'skc-clearSearch' }) : null,
        ),
      );

      let listBody;
      if (filtered.length === 0) {
        const noSkills = skills.length === 0;
        listBody = h(
          'div',
          { className: 'skc-listEmpty' },
          h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: noSkills ? 'spark' : 'search', size: 18 })),
          h('p', { className: 'skc-listEmptyTitle' }, noSkills ? t('empty.noSkills.title') : t('empty.noMatches.title')),
          h('p', { className: 'skc-listEmptyBody' }, noSkills ? t('empty.noSkills.body') : t('empty.noMatches.body')),
          !noSkills && (query || filter !== 'all')
            ? h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: () => { setQuery(''); setFilter('all'); } }, t('action.clearFilters')))
            : null,
        );
      } else {
        listBody = h(
          'ul',
          { className: 'skc-list', 'aria-label': t('list.label') },
          filtered.map((item) => {
            const selected = selectedId === item.id;
            const sourceText = sourceLabel(t, item);
            const invalid = item.valid === false;
            const iconName = invalid ? 'alert' : item.editable ? 'file' : 'lock';
            // Registry skills have no local directory; their workspace is only the lookup context.
            const metaText = item.path || sourceText;
            const badges = [
              h(Badge, { key: 'source', tone: item.editable ? 'accent' : 'neutral' }, sourceText),
              invalid ? h(Badge, { key: 'invalid', tone: 'danger' }, t('badge.invalid')) : null,
              item.shadowedBy ? h(Badge, { key: 'shadowed', tone: 'warn' }, t('badge.shadowed')) : null,
              item.duplicateInLibrary ? h(Badge, { key: 'duplicate', tone: 'warn' }, t('badge.duplicate')) : null,
              !item.editable ? h(Badge, { key: 'readonly', tone: 'quiet' }, t('badge.readonly')) : null,
            ];
            return h(
              'li',
              { key: item.id },
              h(
                'button',
                {
                  type: 'button',
                  className: 'skc-itemBtn',
                  'aria-current': selected ? 'true' : undefined,
                  onClick: () => guardAction({ type: 'select', id: item.id }),
                },
                h('span', { className: classNames('skc-itemIcon', item.editable && 'skc-itemIcon--library', invalid && 'skc-itemIcon--invalid') }, h(Icon, { name: iconName, size: 16 })),
                h(
                  'span',
                  { className: 'skc-itemMain' },
                  h('span', { className: 'skc-itemTop' }, h('span', { className: 'skc-itemName' }, item.name || t('source.unknown')), badges.filter(Boolean)),
                  h('span', { className: classNames('skc-itemDesc', !item.description && 'skc-itemDesc--empty') }, item.description || (invalid ? t('badge.invalid') : '—')),
                  h('span', { className: 'skc-itemMeta' }, h('span', { className: 'skc-dot' }), h('span', { className: 'skc-itemMetaText' }, metaText)),
                ),
              ),
            );
          }),
        );
      }

      const listPanel = h(
        'aside',
        { className: 'skc-listPanel', 'aria-label': t('list.label') },
        h('div', { className: 'skc-listHead', 'aria-live': 'polite', 'aria-atomic': 'true' }, h('span', null, tr(t, 'list.summary', { shown: filtered.length, total: skills.length }))),
        listBody,
      );

      let detailNode;
      if (selection && selection.kind === 'draft') {
        detailNode = h(
          'section',
          { className: 'skc-detailPanel', 'aria-label': selection.sourceName ? t('editor.copyTitle') : t('editor.newTitle') },
          h(SkillEditor, {
            key: 'draft:' + selection.token,
            t,
            draftKey: 'new',
            detail: null,
            prefill: selection.prefill,
            sourceName: selection.sourceName,
            libraryDir: state ? state.libraryDir : '',
            workspaces: state && Array.isArray(state.workspaces) ? state.workspaces : [],
            shortcutEnabled: view === 'library' && !modal,
            exporting: false,
            onDirtyChange,
            onSaved: handleSaved,
            onCancel: () => guardAction({ type: 'clearSelection' }),
          }),
        );
      } else if (selection && selection.kind === 'skill') {
        if (!detail && (detailLoading || !detailError)) {
          detailNode = h(
            'section',
            { className: 'skc-detailPanel', 'aria-busy': 'true', 'aria-label': t('detail.loading') },
            h(DetailLoading, { label: t('detail.loading') }),
          );
        } else if (!detail && detailError) {
          detailNode = h(
            'section',
            { className: 'skc-detailPanel', 'aria-label': t('detail.errorTitle') },
            h(
              'div',
              { className: 'skc-loadError', role: 'alert' },
              h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
              h('h2', { className: 'skc-loadErrorTitle' }, t('detail.errorTitle')),
              h('p', { className: 'skc-loadErrorBody' }, errorMessage(t, detailError)),
              h(Button, { variant: 'primary', onClick: () => setDetailNonce((value) => value + 1) }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
            ),
          );
        } else {
          const retainedError = detailError ? h(RetryNotice, {
            message: errorMessage(t, detailError), label: t('action.retry'), busy: detailLoading,
            onRetry: () => setDetailNonce((value) => value + 1),
          }) : null;
          detailNode = detail.editable
            ? h(
                'section',
                { className: 'skc-detailPanel', 'aria-label': detail.name, 'aria-busy': detailLoading || undefined },
                retainedError ? h('div', { className: 'skc-retainedNotice' }, retainedError) : null,
                h(SkillEditor, {
                  key: detail.id + ':' + (detail.updatedAt || ''),
                  t,
                  draftKey: 'skill:' + detail.id,
                  detail,
                  prefill: null,
                  sourceName: null,
                  libraryDir: state ? state.libraryDir : '',
                  workspaces: state && Array.isArray(state.workspaces) ? state.workspaces : [],
                  shortcutEnabled: view === 'library' && !modal,
                  exporting: exportingId === detail.id,
                  onDirtyChange,
                  onSaved: handleSaved,
                  onExport: () => handleExport(detail),
                  onDelete: () => openModal({ type: 'delete', skill: detail }),
                }),
              )
            : h(
                'section',
                { className: 'skc-detailPanel', 'aria-label': detail.name, 'aria-busy': detailLoading || undefined },
                retainedError ? h('div', { className: 'skc-retainedNotice' }, retainedError) : null,
                h(ReadOnlyDetail, {
                  t,
                  detail,
                  exporting: exportingId === detail.id,
                  cloning: cloningId === detail.id,
                  onClone: () => handleClone(detail),
                  onExport: () => handleExport(detail),
                }),
              );
        }
      } else {
        const emptyLibrary = skills.length === 0;
        detailNode = h(
          'section',
          { className: 'skc-detailPanel', 'aria-label': t('page.title') },
          h(
            'div',
            { className: 'skc-welcome' },
            h('span', { className: 'skc-welcomeArt' }, h('svg', { width: 34, height: 34, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true }, h('rect', { x: 8.5, y: 6.2, width: 17, height: 22, rx: 3, fill: 'currentColor', fillOpacity: 0.24, transform: 'rotate(-7 8.5 6.2)' }), h('rect', { x: 11.3, y: 7.6, width: 17.4, height: 22.2, rx: 3.2, fill: 'currentColor', fillOpacity: 0.88 }), h('path', { d: 'M20 12.8C20.7 15.7 22 17.2 25 17.9C22 18.5 20.7 19.9 20 22.8C19.3 19.9 18 18.5 15 17.9C18 17.2 19.3 15.7 20 12.8Z', fill: 'var(--dsw-alias-bg-layer-1)' }), h('path', { d: 'M16.1 25H23.9', stroke: 'var(--dsw-alias-bg-layer-1)', strokeWidth: 1.35, strokeLinecap: 'round' }))),
            h('h2', { className: 'skc-welcomeTitle' }, emptyLibrary ? t('empty.noSkills.title') : t('welcome.title')),
            h('p', { className: 'skc-welcomeBody' }, emptyLibrary ? t('empty.noSkills.body') : t('welcome.body')),
            h(
              'div',
              { className: 'skc-welcomeActions' },
              h(Button, { variant: 'primary', onClick: () => guardAction({ type: 'new' }) }, h(Icon, { name: 'plus', size: 15 }), t('action.new')),
              h(Button, { variant: 'secondary', 'aria-haspopup': 'dialog', onClick: () => openModal({ type: 'import' }) }, h(Icon, { name: 'upload', size: 14 }), t('action.import')),
            ),
            h(
              'div',
              { className: 'skc-welcomeFormat' },
              h('p', { className: 'skc-welcomeFormatTitle' }, t('welcome.formatTitle')),
              h('p', { className: 'skc-welcomeFormatBody' }, t('welcome.formatBody')),
            ),
            state && state.libraryDir ? h('p', { className: 'skc-welcomeLocation' }, tr(t, 'welcome.location', { path: state.libraryDir })) : null,
          ),
        );
      }

      content = h(
        React.Fragment,
        null,
        toolbar,
        loadError ? h('div', { className: 'skc-listNotice' }, h(RetryNotice, {
          message: errorMessage(t, loadError), label: t('action.retry'), busy: refreshing, onRetry: handleRefresh,
        })) : null,
        h('div', { className: 'skc-grid' }, listPanel, detailNode),
      );
    }
    return { header, content };
  }
  return { renderLibrary };
})();
