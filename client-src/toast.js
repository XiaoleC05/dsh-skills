const { showToast, SkillsToastHost } = (() => {
  let current = null;
  let timer;
  let sequence = 0;
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const snapshot = () => current;
  function publish(next) {
    current = next;
    for (const listener of listeners) listener();
  }
  function showToast(message, tone = 'info') {
    clearTimeout(timer);
    publish({ message, tone, key: ++sequence });
    timer = setTimeout(() => publish(null), tone === 'error' ? 5200 : 3400);
  }

  function SkillsToastHost() {
    const toast = React.useSyncExternalStore(subscribe, snapshot);
    return h(
      React.Fragment,
      null,
      h('style', null, TOAST_CSS),
      h('div', { className: 'skc-toastRegion', 'aria-live': 'polite', 'aria-atomic': 'true' }, toast && toast.tone !== 'error' ? renderToast(toast) : null),
      h('div', { className: 'skc-toastRegion', 'aria-live': 'assertive', 'aria-atomic': 'true' }, toast?.tone === 'error' ? renderToast(toast) : null),
    );
  }

  function renderToast(toast) {
    return h(
      'div',
      { key: toast.key, className: classNames('skc-toast', toast.tone === 'error' && 'skc-toast--error') },
      h('span', { className: 'skc-toastIcon' }, h(Icon, { name: toast.tone === 'error' ? 'alert' : toast.tone === 'success' ? 'check' : 'info', size: 15 })),
      h('span', null, toast.message),
    );
  }

  return { showToast, SkillsToastHost };
})();
