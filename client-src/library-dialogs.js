const { renderLibraryDialog } = (() => {
  function renderLibraryDialog(t, library) {
    const { modal, setModal, discardDraftBackup, runAction, confirmDelete, state, handleImportWrites } = library;
    return !modal ? null : modal.type === 'discard'
      ? h(
          ConfirmDialog,
          {
            t,
            returnFocus: modal.returnFocus,
            title: t('discard.title'),
            confirmLabel: t('discard.confirm'),
            cancelLabel: t('discard.keep'),
            confirmVariant: 'primary',
            onClose: () => setModal(null),
            onConfirm: () => {
              const action = modal.action;
              discardDraftBackup();
              setModal(null);
              runAction(action);
            },
          },
          t('discard.body'),
        )
      : modal.type === 'delete'
        ? h(
            ConfirmDialog,
            {
              t,
              returnFocus: modal.returnFocus,
              title: t('confirm.delete.title'),
              confirmLabel: t('confirm.delete.confirm'),
              busyLabel: t('confirm.delete.deleting'),
              confirmVariant: 'dangerSolid',
              busy: Boolean(modal.busy),
              error: modal.error || null,
              onClose: () => { if (!modal.busy) setModal(null); },
              onConfirm: confirmDelete,
            },
            tr(t, 'confirm.delete.body', { name: modal.skill.name, path: modal.skill.path || (state && state.libraryDir) || modal.skill.name }),
          )
        : modal.type === 'import'
          ? h(ImportModal, { t, returnFocus: modal.returnFocus, onClose: () => setModal(null), onWrites: handleImportWrites, workspaces: state && Array.isArray(state.workspaces) ? state.workspaces : [] })
          : null;
  }
  return { renderLibraryDialog };
})();
