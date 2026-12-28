const { useIconTooltip } = (() => {
  function useIconTooltip(label, disabled) {
    const tipRef = useRef(null);
    const triggerRef = useRef(null);
    const [open, setOpen] = useState(false);
    const dismiss = () => setOpen(false);
    const show = () => { if (label && !disabled) setOpen(true); };

    useLayoutEffect(() => {
      const hint = tipRef.current;
      const trigger = triggerRef.current;
      if (!open || disabled || !hint?.showPopover || !trigger) return;
      hint.showPopover();
      const rect = trigger.getBoundingClientRect();
      const box = hint.getBoundingClientRect();
      const margin = 8;
      const x = (rect.left + rect.right - box.width) / 2;
      const below = rect.bottom + margin;
      const above = rect.top - margin - box.height;
      const y = below + box.height <= window.innerHeight - margin || above < margin ? below : above;
      hint.style.left = Math.max(margin, Math.min(x, window.innerWidth - box.width - margin)) + 'px';
      hint.style.top = Math.max(margin, Math.min(y, window.innerHeight - box.height - margin)) + 'px';
      const close = () => setOpen(false);
      const onKey = (event) => { if (event.key === 'Escape') close(); };
      document.addEventListener('pointerdown', close, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('scroll', close, true);
      window.addEventListener('resize', close);
      return () => {
        hint.hidePopover();
        document.removeEventListener('pointerdown', close, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('scroll', close, true);
        window.removeEventListener('resize', close);
      };
    }, [label, open, disabled]);

    return {
      handlers: {
        ref: triggerRef,
        onPointerEnter: (event) => { if (event.pointerType === 'mouse') show(); },
        onPointerLeave: dismiss,
        onFocus: (event) => { if (event.currentTarget.matches(':focus-visible')) show(); },
        onBlur: dismiss,
      },
      tooltip: label ? h('span', { ref: tipRef, className: 'skc-tooltip', popover: 'manual', 'aria-hidden': true }, label) : null,
    };
  }

  return { useIconTooltip };
})();
