const { ConfirmDialog } = (() => {
  function ConfirmDialog(props) {
    const t = props.t;
    const busy = Boolean(props.busy);
    const footer = [
      h(
        Button,
        {
          key: 'cancel',
          variant: 'secondary',
          onClick: busy ? undefined : props.onClose,
          disabled: busy,
          'data-autofocus': true,
        },
        props.cancelLabel || t('action.cancel'),
      ),
      h(
        Button,
        {
          key: 'confirm',
          variant: props.confirmVariant || 'primary',
          onClick: busy ? undefined : props.onConfirm,
          disabled: busy,
        },
        busy ? (props.busyLabel || props.confirmLabel) : props.confirmLabel,
      ),
    ];
    return h(
      Modal,
      {
        title: props.title,
        description: props.children,
        returnFocus: props.returnFocus,
        onClose: props.onClose,
        closeLabel: t('action.close'),
        busy,
        footer,
      },
      props.error ? h(Notice, { tone: 'error' }, errorMessage(t, props.error)) : null,
    );
  }
  return { ConfirmDialog };
})();
