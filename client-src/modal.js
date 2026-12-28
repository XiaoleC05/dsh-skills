const { Modal } = (() => {
  function Modal(props) {
    const titleId = 'skc-modal-title';
    const descriptionId = 'skc-modal-description';
    const dialogRef = useRef(null);
    const pointerOnMask = useRef(false);
    const returnFocus = useRef(props.returnFocus);

    useLayoutEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const previous = returnFocus.current || document.activeElement;
      const page = dialog.closest('.skc-page');
      dialog.showModal();
      const first = dialog.querySelector('[data-autofocus]:not(:disabled)');
      if (first) first.focus();
      return () => {
        dialog.close();
        // A successful delete can remove the original trigger in this commit.
        queueMicrotask(() => {
          if (!page?.isConnected || page.querySelector('dialog[open]')) return;
          const candidate = previous?.isConnected && !previous.disabled
            ? previous : page.querySelector('[data-skc-view-tab][aria-pressed="true"]');
          candidate?.focus({ preventScroll: true });
        });
      };
    }, []);

    const close = () => { if (!props.busy) props.onClose?.(); };
    const trapTab = (event) => {
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      const list = Array.from(root.querySelectorAll(
        'button, input, select, textarea, a[href], [tabindex]',
      )).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const index = list.indexOf(document.activeElement);
      if (!list.length || index < 0 || index === (event.shiftKey ? 0 : list.length - 1)) {
        event.preventDefault();
        (list[event.shiftKey ? list.length - 1 : 0] || root.querySelector('.skc-modal')).focus();
      }
    };

    return h(
      'dialog',
      {
        className: 'skc-modalRoot',
        'data-skills-modal': 'true',
        'aria-labelledby': titleId,
        'aria-describedby': props.description ? descriptionId : undefined,
        'aria-busy': props.busy || undefined,
        ref: dialogRef,
        onCancel: (event) => { event.preventDefault(); close(); },
        onKeyDown: trapTab,
      },
      h('div', {
        className: 'skc-modalMask',
        'aria-hidden': true,
        onPointerDown: () => { pointerOnMask.current = true; },
        onPointerLeave: () => { pointerOnMask.current = false; },
        onClick: () => { if (pointerOnMask.current) close(); pointerOnMask.current = false; },
      }),
      h(
        'div',
        { className: classNames('skc-modal', props.wide && 'skc-modal--wide'), tabIndex: -1 },
        h(
          'div',
          { className: 'skc-modalHead' },
          h(
            'div',
            { className: 'skc-modalHeadText' },
            h('h2', { className: 'skc-modalTitle', id: titleId }, props.title),
            props.description ? h('p', { className: 'skc-modalDesc', id: descriptionId }, props.description) : null,
          ),
          h(IconButton, { icon: 'close', label: props.closeLabel, onClick: close, disabled: Boolean(props.busy) }),
        ),
        h('div', { className: 'skc-modalContent' }, props.children),
        props.footer ? h('div', { className: 'skc-modalFoot' }, props.footer) : null,
      ),
    );
  }

  return { Modal };
})();
