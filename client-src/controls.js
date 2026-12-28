const { Button, IconButton, Badge, Notice, ListLoading, DetailLoading, RetryNotice } = (() => {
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

  return { Button, IconButton, Badge, Notice, ListLoading, DetailLoading, RetryNotice };
})();
