const { Button, IconButton, Badge, Notice, ListLoading, DetailLoading, RetryNotice, ScopeSelect } = (() => {
  function Button(props) {
    const variant = props.variant || 'secondary';
    const size = props.size === 'sm' ? 'sm' : 'md';
    const rest = Object.assign({}, props);
    delete rest.variant;
    delete rest.size;
    delete rest.className;
    delete rest.children;
    return h(
      'button',
      Object.assign({ type: 'button', className: classNames('skc-btn', 'skc-btn--' + variant, size === 'sm' && 'skc-btn--sm', props.className) }, rest),
      props.children,
    );
  }

  function IconButton({ icon, label, className, children, ...rest }) {
    const { handlers, tooltip } = useIconTooltip(label, rest.disabled);
    const button = h(
      'button',
      { type: 'button', className: classNames('skc-iconbtn', className), 'aria-label': label, ...handlers, ...rest },
      h('span', { className: 'skc-iconBox' }, children || h(Icon, { name: icon, size: 16 })),
    );
    return h(React.Fragment, null, button, tooltip);
  }

  function Badge(props) {
    return h('span', { className: classNames('skc-badge', props.tone && 'skc-badge--' + props.tone, props.className) }, props.children);
  }

  function Notice(props) {
    const tone = props.tone || 'info';
    const icon = tone === 'error' ? 'alert' : tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'info';
    return h(
      'div',
      { className: classNames('skc-notice', 'skc-notice--' + tone), role: tone === 'error' ? 'alert' : undefined },
      h('span', { className: 'skc-noticeIcon' }, h(Icon, { name: icon, size: 15 })),
      h('div', { className: 'skc-noticeBody' }, props.children),
    );
  }
  function DetailLoading({ label }) {
    return h(
      'div',
      { className: 'skc-detailLoading', role: 'status', 'aria-label': label },
      h(Spinner, { size: 20 }),
    );
  }

  function ListLoading({ listLabel, detailLabel }) {
    return h(
      'div',
      { className: 'skc-loadingPage' },
      h(
        'div',
        { className: 'skc-listPanel', 'aria-busy': 'true', 'aria-label': listLabel },
        h('div', { className: 'skc-skeletonList', 'aria-hidden': true },
          Array.from({ length: 3 }, (_, index) => h('div', { key: index, className: 'skc-skeleton skc-skeleton--row' })),
        ),
      ),
      h('div', { className: 'skc-detailPanel' }, h(DetailLoading, { label: detailLabel })),
    );
  }

  function RetryNotice({ message, onRetry, busy, label }) {
    return h(
      Notice,
      { tone: 'error' },
      h('div', { className: 'skc-retryNotice' },
        h('span', null, message),
        h(Button, { size: 'sm', variant: 'secondary', disabled: Boolean(busy), onClick: onRetry }, label),
      ),
    );
  }

  // Shared "where does this skill live" picker: the global library or one
  // registered workspace's managed .dsh/skills directory.
  const PROJECT_PREFIX = 'project:';
  function ScopeSelect(props) {
    const t = props.t;
    const scope = props.scope === 'project' ? 'project' : 'library';
    const workspacePath = scope === 'project' ? String(props.workspacePath || '') : '';
    const workspaces = Array.isArray(props.workspaces) ? props.workspaces.filter((ws) => ws && typeof ws.path === 'string' && ws.path !== '') : [];
    const value = scope === 'project' && workspacePath ? PROJECT_PREFIX + workspacePath : 'library';
    const describedBy = props.describedBy || undefined;
    return h(
      'div',
      { className: 'skc-field skc-scopeSelect' },
      h('label', { className: 'skc-label', htmlFor: props.id }, t('scope.label')),
      h(
        'select',
        {
          id: props.id,
          className: 'skc-select',
          value,
          'aria-label': t('scope.label'),
          'aria-describedby': describedBy,
          disabled: Boolean(props.disabled),
          'data-skc-scope-select': 'true',
          onChange: (event) => {
            const next = event.target.value;
            if (!props.onChange) return;
            if (next === 'library') props.onChange({ scope: 'library', workspacePath: '' });
            else props.onChange({ scope: 'project', workspacePath: next.slice(PROJECT_PREFIX.length) });
          },
        },
        h('option', { value: 'library' }, t('scope.global')),
        workspaces.map((ws) => h('option', { key: ws.path, value: PROJECT_PREFIX + ws.path }, tr(t, 'scope.project', { name: ws.title || ws.path }))),
      ),
      h('p', { className: 'skc-help', id: props.helpId, style: describedBy ? undefined : null }, t('scope.help')),
    );
  }

  return { Button, IconButton, Badge, Notice, ListLoading, DetailLoading, RetryNotice, ScopeSelect };
})();
