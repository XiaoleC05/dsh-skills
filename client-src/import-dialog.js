const { ImportModal } = (() => {
  const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

  async function fileToBase64(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
  }

  function ImportModal(props) {
    const t = props.t;
    const [files, setFiles] = useState([]);
    const [policy, setPolicy] = useState('skip');
    const [scope, setScope] = useState('library');
    const [workspacePath, setWorkspacePath] = useState('');
    const [fileError, setFileError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(null);
    const [results, setResults] = useState(null);
    const [dragOver, setDragOver] = useState(false);
    const inputRef = useRef(null);
    const dropRef = useRef(null);
    const doneRef = useRef(null);
    const importing = useRef(false);
    const seqRef = useRef(0);
    const mountedRef = useRef(true);
    useEffect(() => {
      mountedRef.current = true;
      return () => { mountedRef.current = false; };
    }, []);
    useEffect(() => { if (results) doneRef.current?.focus(); }, [results]);

    const addFiles = (fileList) => {
      if (busy) return;
      const incoming = Array.from(fileList || []);
      if (incoming.length === 0) return;
      const accepted = [];
      const errors = [];
      for (const file of incoming) {
        const lower = String(file.name || '').toLowerCase();
        if (!/\.(md|markdown|zip)$/.test(lower)) {
          errors.push(tr(t, 'import.err.type', { name: file.name }));
        } else if (file.size > MAX_IMPORT_BYTES) {
          errors.push(tr(t, 'import.err.size', { name: file.name, size: formatBytes(MAX_IMPORT_BYTES) }));
        } else {
          seqRef.current += 1;
          accepted.push({ key: seqRef.current + ':' + file.name, file });
        }
      }
      setFileError(errors.length > 0 ? errors.join(' ') : null);
      if (accepted.length > 0) {
        setFiles((previous) => previous.concat(accepted));
        setResults(null);
      }
    };

    const removeFile = (key) => {
      if (busy) return;
      dropRef.current?.focus();
      setFiles((previous) => previous.filter((item) => item.key !== key));
      setFileError(null);
    };

    const runImport = async () => {
      if (importing.current) return;
      if (files.length === 0) {
        setFileError(t('import.err.empty'));
        return;
      }
      importing.current = true;
      setBusy(true);
      setFileError(null);
      const collected = [];
      const writes = [];
      try {
        for (let index = 0; index < files.length; index += 1) {
          if (mountedRef.current) setProgress({ current: index + 1, total: files.length });
          const entry = files[index];
          try {
            const dataBase64 = await fileToBase64(entry.file);
            const data = await apiJson('/import', {
              method: 'POST',
              body: JSON.stringify({
                fileName: entry.file.name,
                dataBase64,
                mode: policy,
                scope: scope === 'project' ? 'project' : 'library',
                workspacePath: scope === 'project' ? workspacePath : undefined,
              }),
            });
            const result = data.result || {};
            collected.push(Object.assign({ key: entry.key, fileName: entry.file.name }, result));
            if (result.status !== 'skipped' && result.id) writes.push(result);
          } catch (error) {
            collected.push({ key: entry.key, fileName: entry.file.name, status: 'failed', message: errorMessage(t, error) });
          }
        }
      } finally {
        importing.current = false;
        if (mountedRef.current) {
          setBusy(false);
          setProgress(null);
          setResults(collected);
        }
      }
      if (writes.length > 0 && typeof props.onWrites === 'function') {
        try { await props.onWrites(writes); } catch (_error) { /* the import itself already succeeded */ }
      }
    };

    const summaryText = (() => {
      if (!results) return null;
      const written = results.filter((item) => item.status === 'imported' || item.status === 'overwritten' || item.status === 'renamed').length;
      return tr(t, 'import.doneSummary', { written, other: results.length - written });
    })();

    const footer = results
      ? [h(Button, { key: 'done', ref: doneRef, variant: 'primary', onClick: props.onClose, 'data-autofocus': true }, t('action.done'))]
      : [
          h(Button, { key: 'cancel', variant: 'secondary', onClick: props.onClose, disabled: busy }, t('action.cancel')),
          h(
            Button,
            { key: 'start', variant: 'primary', onClick: runImport, disabled: busy || files.length === 0 },
            busy ? h(Spinner, { size: 13 }) : h(Icon, { name: 'upload', size: 14 }),
            busy ? t('import.working', { current: progress ? progress.current : 1, total: progress ? progress.total : files.length }) : t('action.startImport'),
          ),
        ];

    const body = results
      ? [
          h(Notice, { key: 'summary', tone: summaryText && results.every((item) => item.status === 'failed') ? 'error' : 'info' }, summaryText),
          h(
            'ul',
            { key: 'results', className: 'skc-results', 'aria-label': t('import.resultsTitle') },
            results.map((item) => {
              const ok = item.status === 'imported' || item.status === 'overwritten' || item.status === 'renamed';
              const skipped = item.status === 'skipped';
              const tone = ok ? 'ok' : skipped ? 'warn' : 'error';
              const icon = ok ? 'check' : skipped ? 'alert' : 'alert';
              let text;
              if (ok) {
                text = item.status === 'renamed' ? tr(t, 'import.status.renamed', { name: item.name || '' }) : t('import.status.' + item.status);
              } else if (skipped) {
                text = t('import.status.skipped');
              } else {
                text = item.message || t('import.status.failed');
              }
              const displayName = ok && item.name ? item.fileName + ' → ' + item.name : item.fileName;
              return h(
                'li',
                { key: item.key, className: 'skc-resultRow' },
                h('span', { className: 'skc-resultIcon skc-resultIcon--' + tone }, h(Icon, { name: icon, size: 14 })),
                h(
                  'div',
                  { className: 'skc-resultMain' },
                  h('span', { className: 'skc-resultName' }, displayName),
                  h('span', { className: 'skc-resultText' }, text),
                ),
              );
            }),
          ),
        ]
      : [
          h(ScopeSelect, {
            key: 'scope',
            t,
            scope,
            workspacePath,
            workspaces: props.workspaces,
            id: 'skc-import-scope',
            helpId: 'skc-import-scope-help',
            disabled: busy,
            describedBy: 'skc-import-scope-help',
            onChange: (next) => { setScope(next.scope); setWorkspacePath(next.workspacePath); },
          }),
          h(
            'button',
            {
              key: 'drop',
              ref: dropRef,
              type: 'button',
              className: classNames('skc-drop', dragOver && 'skc-drop--active'),
              'aria-label': t('action.chooseFiles'),
              'aria-describedby': 'skc-import-file-hint',
              disabled: busy,
              'data-autofocus': true,
              onClick: () => inputRef.current?.click(),
              onDragOver: (event) => { event.preventDefault(); if (!busy) setDragOver(true); },
              onDragLeave: () => { setDragOver(false); },
              onDrop: (event) => { event.preventDefault(); setDragOver(false); if (!busy) addFiles(event.dataTransfer && event.dataTransfer.files); },
            },
            h('span', { className: 'skc-dropIcon' }, h(Icon, { name: 'upload', size: 17 })),
            h('span', { className: 'skc-dropTitle' }, dragOver ? t('import.dropActive') : t('import.dropTitle')),
            h('span', { className: 'skc-dropHint', id: 'skc-import-file-hint' }, tr(t, 'import.dropHint', { size: formatBytes(MAX_IMPORT_BYTES) })),
          ),
          h('input', {
              key: 'file-input',
              ref: inputRef,
              hidden: true,
              type: 'file',
              accept: '.md,.markdown,.zip',
              multiple: true,
              disabled: busy,
              onChange: (event) => { addFiles(event.target.files); event.target.value = ''; },
          }),
          fileError ? h(Notice, { key: 'fileError', tone: 'error' }, fileError) : null,
          files.length > 0
            ? h(
                'div',
                { key: 'files' },
                h('p', { className: 'skc-importSectionTitle' }, tr(t, 'import.filesLabel', { count: files.length })),
                h(
                  'ul',
                  { className: 'skc-fileList', style: { marginTop: '6px' } },
                  files.map((item) => h(
                    'li',
                    { key: item.key, className: 'skc-fileRow' },
                    h('span', { className: 'skc-fileIcon' }, h(Icon, { name: 'file', size: 14 })),
                    h('span', { className: 'skc-fileName' }, item.file.name),
                    h('span', { className: 'skc-fileSize' }, formatBytes(item.file.size)),
                    h(IconButton, {
                      className: 'skc-fileRemove',
                      icon: 'close',
                      label: tr(t, 'action.removeFile', { name: item.file.name }),
                      disabled: busy,
                      onClick: () => removeFile(item.key),
                    }),
                  )),
                ),
              )
            : null,
          h(
            'div',
            { key: 'policy' },
            h('p', { className: 'skc-importSectionTitle', style: { marginBottom: '6px' } }, t('import.policy.label')),
            h(
              'div',
              { className: 'skc-policy', role: 'radiogroup', 'aria-label': t('import.policy.label') },
              [
                ['skip', 'import.policy.skip', 'import.policy.skipDesc'],
                ['overwrite', 'import.policy.overwrite', 'import.policy.overwriteDesc'],
                ['rename', 'import.policy.rename', 'import.policy.renameDesc'],
              ].map(([value, titleKey, descKey]) => h(
                'label',
                { key: value, className: classNames('skc-policyCard', policy === value && 'skc-policyCard--active') },
                h('input', {
                  type: 'radio',
                  className: 'skc-policyRadio',
                  name: 'skc-import-policy',
                  value,
                  checked: policy === value,
                  disabled: busy,
                  onChange: () => setPolicy(value),
                }),
                h(
                  'span',
                  { className: 'skc-policyText' },
                  h('span', { className: 'skc-policyTitle' }, t(titleKey)),
                  h('span', { className: 'skc-policyDesc' }, t(descKey)),
                ),
              )),
            ),
          ),
          busy
            ? h(
                Notice,
                { key: 'progress', tone: 'info' },
                h('span', { role: 'status', className: 'skc-importProgress' },
                  h(Spinner, { size: 13 }),
                  t('import.working', { current: progress ? progress.current : 1, total: progress ? progress.total : files.length }),
                ),
              )
            : null,
        ];

    return h(
      Modal,
      {
        title: t('import.title'),
        returnFocus: props.returnFocus,
        description: t('import.desc'),
        wide: true,
        busy,
        onClose: props.onClose,
        closeLabel: t('action.close'),
        footer,
      },
      body,
    );
  }
  return { ImportModal };
})();
