const { SkillEditor } = (() => {
  function joinPath(base, tail) {
    const cleaned = String(base || '').replace(/[\\/]+$/, '');
    const sep = cleaned.includes('\\') && !cleaned.includes('/') ? '\\' : '/';
    return cleaned + sep + tail.split('/').join(sep);
  }

  function SkillEditor(props) {
    const t = props.t;
    const detail = props.detail || null;
    const prefill = props.prefill || null;
    const isExisting = Boolean(detail);
    // Existing project skills stay in their project; new drafts pick a scope.
    const detailScope = detail && detail.source === 'project-dsh' && detail.workspace && detail.workspace.path
      ? { scope: 'project', workspacePath: detail.workspace.path }
      : { scope: 'library', workspacePath: '' };
    const initialScope = isExisting ? detailScope : { scope: 'library', workspacePath: '' };
    const initialForm = useMemo(() => ({
      name: detail ? (detail.name || '') : (prefill && prefill.name ? prefill.name : ''),
      description: detail ? (detail.description || '') : (prefill && prefill.description ? prefill.description : ''),
      whenToUse: detail ? (detail.whenToUse || '') : (prefill && prefill.whenToUse ? prefill.whenToUse : ''),
      body: detail ? (detail.body || '') : (prefill && prefill.body ? prefill.body : ''),
      modelInvocable: detail ? detail.modelInvocable !== false : !(prefill && prefill.modelInvocable === false),
      userInvocable: detail ? detail.userInvocable !== false : !(prefill && prefill.userInvocable === false),
    }), [detail, prefill]);
    const initialRaw = detail && detail.raw ? detail.raw : '';
    const initialMode = detail && !detail.valid && initialRaw ? 'raw' : 'form';
    const draftStorageKey = 'dsh.skillsConsole.draft.v1:' + (props.draftKey || (detail ? 'skill:' + detail.id : 'new'));
    const baseUpdatedAt = detail ? (detail.updatedAt || null) : null;
    const storedDraft = useMemo(() => {
      try {
        const serialized = window.localStorage.getItem(draftStorageKey);
        if (!serialized) return null;
        const value = JSON.parse(serialized);
        if (!value || typeof value !== 'object') return null;
        if ((value.baseUpdatedAt || null) !== baseUpdatedAt) return null;
        const sourceForm = value.form && typeof value.form === 'object' ? value.form : {};
        const restoredForm = {
          name: typeof sourceForm.name === 'string' ? sourceForm.name : initialForm.name,
          description: typeof sourceForm.description === 'string' ? sourceForm.description : initialForm.description,
          whenToUse: typeof sourceForm.whenToUse === 'string' ? sourceForm.whenToUse : initialForm.whenToUse,
          body: typeof sourceForm.body === 'string' ? sourceForm.body : initialForm.body,
          modelInvocable: typeof sourceForm.modelInvocable === 'boolean' ? sourceForm.modelInvocable : initialForm.modelInvocable,
          userInvocable: typeof sourceForm.userInvocable === 'boolean' ? sourceForm.userInvocable : initialForm.userInvocable,
        };
        const restoredRaw = typeof value.raw === 'string' ? value.raw : initialRaw;
        const restoredMode = value.mode === 'raw' || value.mode === 'form' ? value.mode : initialMode;
        const restoredScope = value.scope === 'project' && typeof value.workspacePath === 'string' && value.workspacePath !== ''
          ? { scope: 'project', workspacePath: value.workspacePath }
          : initialScope;
        if (JSON.stringify(restoredForm) === JSON.stringify(initialForm) && restoredRaw === initialRaw) return null;
        return { form: restoredForm, raw: restoredRaw, mode: restoredMode, scope: restoredScope };
      } catch (_error) {
        return null;
      }
    }, []);
    const [form, setForm] = useState(storedDraft ? storedDraft.form : initialForm);
    const [raw, setRaw] = useState(storedDraft ? storedDraft.raw : initialRaw);
    const [mode, setMode] = useState(storedDraft ? storedDraft.mode : initialMode);
    const [scope, setScope] = useState(storedDraft && storedDraft.scope ? storedDraft.scope : initialScope);
    const [restoredNotice, setRestoredNotice] = useState(Boolean(storedDraft));
    const [backupFailed, setBackupFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [fieldErrors, setFieldErrors] = useState({});
    const savingRef = useRef(false);
    const mountedRef = useRef(true);
    const submitRef = useRef(null);

    const formDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm]);
    const rawDirty = raw !== initialRaw;
    const scopeDirty = !isExisting && (scope.scope !== initialScope.scope || scope.workspacePath !== initialScope.workspacePath);
    const anyDirty = formDirty || rawDirty || scopeDirty;
    const bothDirty = formDirty && rawDirty;
    const effectiveMode = rawDirty && (!formDirty || mode === 'raw') ? 'raw' : 'form';

    useEffect(() => {
      if (typeof props.onDirtyChange === 'function') props.onDirtyChange(anyDirty);
    }, [anyDirty, props.onDirtyChange]);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        if (typeof props.onDirtyChange === 'function') props.onDirtyChange(false);
      };
    }, [props.onDirtyChange]);

    useEffect(() => {
      try {
        if (!anyDirty) {
          window.localStorage.removeItem(draftStorageKey);
          setBackupFailed((previous) => previous ? false : previous);
          return;
        }
        window.localStorage.setItem(draftStorageKey, JSON.stringify({ form, raw, mode, scope, baseUpdatedAt, savedAt: Date.now() }));
        setBackupFailed((previous) => previous ? false : previous);
      } catch (_error) {
        // Storage may be unavailable or full; editing and explicit saves still work.
        setBackupFailed(Boolean(anyDirty));
      }
    }, [draftStorageKey, anyDirty, form, raw, mode, scope, baseUpdatedAt]);

    const changeField = (field, value) => {
      setForm((previous) => Object.assign({}, previous, { [field]: value }));
      setFieldErrors((previous) => {
        if (!previous[field]) return previous;
        const next = Object.assign({}, previous);
        delete next[field];
        return next;
      });
      setError(null);
    };

    const changeRaw = (value) => {
      setRaw(value);
      setError(null);
    };

    const switchMode = (next) => {
      if (next === mode) return;
      if (next === 'raw' && raw === initialRaw && initialRaw === '' && (formDirty || Boolean(prefill))) {
        setRaw(formToRaw(form));
      }
      setMode(next);
      setError(null);
      setFieldErrors({});
    };

    const resetCurrent = () => {
      if (savingRef.current) return;
      setForm(initialForm);
      setRaw(initialRaw);
      setScope(initialScope);
      setRestoredNotice(false);
      setError(null);
      setFieldErrors({});
      try { window.localStorage.removeItem(draftStorageKey); } catch (_error) { /* ignore unavailable storage */ }
    };

    const submit = async () => {
      if (savingRef.current) return;
      if (!anyDirty && isExisting) return;
      const saveMode = effectiveMode;
      let payload;
      if (saveMode === 'raw') {
        if (!String(raw || '').trim()) {
          const fe = { rawContent: 'invalid_raw' };
          setFieldErrors(fe);
          setError(makeError('invalid_skill', 'invalid raw', { fieldErrors: fe }));
          return;
        }
        payload = { id: detail ? detail.id : null, rawContent: normalizeLf(raw) };
        if (!isExisting && scope.scope === 'project') {
          payload.scope = 'project';
          payload.workspacePath = scope.workspacePath;
        }
      } else {
        const name = String(form.name || '').trim();
        const description = String(form.description || '').trim();
        const fe = {};
        if (!name) fe.name = 'missing_name';
        else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) fe.name = 'invalid_name';
        else if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) fe.name = 'reserved_name';
        if (!description) fe.description = 'missing_description';
        if (Object.keys(fe).length > 0) {
          setFieldErrors(fe);
          setError(makeError('invalid_skill', 'invalid skill', { fieldErrors: fe }));
          return;
        }
        payload = {
          id: detail ? detail.id : null,
          name,
          description,
          whenToUse: String(form.whenToUse || '').trim(),
          body: String(form.body || ''),
          modelInvocable: Boolean(form.modelInvocable),
          userInvocable: Boolean(form.userInvocable),
        };
        if (!isExisting && scope.scope === 'project') {
          payload.scope = 'project';
          payload.workspacePath = scope.workspacePath;
        }
      }
      savingRef.current = true;
      setSaving(true);
      setError(null);
      setFieldErrors({});
      try {
        const saved = await apiJson('/save', { method: 'POST', body: JSON.stringify(payload) });
        try { window.localStorage.removeItem(draftStorageKey); } catch (_error) { /* ignore unavailable storage */ }
        if (typeof props.onSaved === 'function') await props.onSaved(saved);
      } catch (caught) {
        if (mountedRef.current) {
          setError(caught);
          setFieldErrors(caught && caught.fieldErrors ? caught.fieldErrors : {});
        }
      } finally {
        savingRef.current = false;
        if (mountedRef.current) setSaving(false);
      }
    };
    submitRef.current = submit;

    useEffect(() => {
      if (!props.shortcutEnabled) return undefined;
      const onKey = (event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 's' || event.key === 'S')) {
          event.preventDefault();
          if (submitRef.current) submitRef.current();
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [props.shortcutEnabled]);

    useEffect(() => {
      if (!anyDirty) return undefined;
      const onBeforeUnload = (event) => {
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [anyDirty]);

    const errorDetails = error && error.code === 'invalid_skill' && error.fieldErrors
      ? Object.keys(error.fieldErrors).map((field) => fieldErrorText(t, error.fieldErrors[field])).join(t('common.listSeparator'))
      : '';
    const existingErrors = detail && detail.valid === false && Array.isArray(detail.errors)
      ? detail.errors.map((code) => fieldErrorText(t, detail.kind === 'bundle' && !detail.raw && code === 'missing_frontmatter' ? 'missing_skill_file' : code)).join(t('common.listSeparator'))
      : '';

    let previewPath;
    const projectBase = isExisting && detailScope.scope === 'project'
      ? joinPath(detailScope.workspacePath, '.dsh/skills')
      : null;
    const newBase = !isExisting && scope.scope === 'project' && scope.workspacePath
      ? joinPath(scope.workspacePath, '.dsh/skills')
      : null;
    const previewDir = projectBase || newBase || props.libraryDir || '';
    if (detail && detail.editable) {
      if (detail.kind === 'flat') {
        previewPath = detail.path && form.name.trim() === detail.name ? detail.path : joinPath(previewDir, (form.name.trim() || '<name>') + '.md');
      } else {
        previewPath = detail.path || joinPath(previewDir, (form.name.trim() || '<name>') + '/SKILL.md');
      }
    } else {
      previewPath = joinPath(previewDir, (form.name.trim() || '<name>') + '/SKILL.md');
    }

    const heading = detail ? detail.name : (props.sourceName ? t('editor.copyTitle') : (form.name.trim() || t('editor.newTitle')));
    const scopeBadgeText = isExisting
      ? sourceLabel(t, detail)
      : (scope.scope === 'project'
        ? tr(t, 'scope.projectShort', { name: (function () {
            const workspaces = Array.isArray(props.workspaces) ? props.workspaces : [];
            const ws = workspaces.find((item) => item && item.path === scope.workspacePath);
            return ws && ws.title ? ws.title : t('scope.workspaceFallback');
          })() })
        : t('source.library'));
    const canSave = !saving && (anyDirty || !isExisting);
    const inputNameId = 'skc-skill-name';
    const inputDescId = 'skc-skill-description';
    const inputWhenId = 'skc-skill-when';
    const inputBodyId = 'skc-skill-body';
    const inputRawId = 'skc-skill-raw';
    const errorIdFor = (field) => 'skc-error-' + field;
    const describedBy = (field, helpId) => {
      const parts = [];
      if (fieldErrors[field]) parts.push(errorIdFor(field));
      if (helpId) parts.push(helpId);
      return parts.length > 0 ? parts.join(' ') : undefined;
    };

    const fieldError = (field) => fieldErrors[field]
      ? h('p', { className: 'skc-fieldError', id: errorIdFor(field) }, h(Icon, { name: 'alert', size: 13 }), h('span', null, fieldErrorText(t, fieldErrors[field])))
      : null;

    const switchControl = (checked, onChange, label, desc, labelId, descId) => h(
      'div',
      {
        className: 'skc-switchCard',
        onClick: () => { if (!saving) onChange(!checked); },
      },
      h(
        'span',
        { className: 'skc-switchText' },
        h('span', { className: 'skc-switchTitle', id: labelId }, label),
        h('span', { className: 'skc-switchDesc', id: descId }, desc),
      ),
      h(
        'button',
        {
          type: 'button',
          role: 'switch',
          className: 'skc-switch',
          'aria-checked': checked ? 'true' : 'false',
          'aria-labelledby': labelId,
          'aria-describedby': descId,
          disabled: saving,
          onClick: (event) => { event.stopPropagation(); onChange(!checked); },
        },
        h('span', { className: 'skc-switchThumb' }),
      ),
    );

    const formNode = h(
      'div',
      { className: 'skc-form', role: 'form', 'aria-label': t('editor.tabForm') },
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('label', { className: 'skc-label', htmlFor: inputNameId }, t('field.name.label')), h('span', { className: 'skc-labelAux' }, t('field.name.required'))),
        h('input', {
          id: inputNameId,
          className: 'skc-input',
          type: 'text',
          value: form.name,
          placeholder: t('field.name.placeholder'),
          autoComplete: 'off',
          autoCapitalize: 'off',
          spellCheck: false,
          disabled: saving,
          'aria-invalid': fieldErrors.name ? 'true' : undefined,
          'aria-describedby': describedBy('name', 'skc-help-name'),
          onChange: (event) => changeField('name', event.target.value),
        }),
        h('p', { className: 'skc-help', id: 'skc-help-name' }, t('field.name.help')),
        fieldError('name'),
      ),
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('label', { className: 'skc-label', htmlFor: inputDescId }, t('field.description.label')), h('span', { className: 'skc-labelAux' }, t('field.name.required'))),
        h('textarea', {
          id: inputDescId,
          className: 'skc-textarea',
          rows: 3,
          style: { minHeight: '80px' },
          value: form.description,
          placeholder: t('field.description.placeholder'),
          disabled: saving,
          'aria-invalid': fieldErrors.description ? 'true' : undefined,
          'aria-describedby': describedBy('description', 'skc-help-description'),
          onChange: (event) => changeField('description', event.target.value),
        }),
        h('p', { className: 'skc-help', id: 'skc-help-description' }, t('field.description.help')),
        fieldError('description'),
      ),
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('label', { className: 'skc-label', htmlFor: inputWhenId }, t('field.whenToUse.label')), h('span', { className: 'skc-labelAux' }, t('field.whenToUse.optional'))),
        h('input', {
          id: inputWhenId,
          className: 'skc-input',
          type: 'text',
          value: form.whenToUse,
          placeholder: t('field.whenToUse.placeholder'),
          disabled: saving,
          'aria-invalid': fieldErrors.whenToUse ? 'true' : undefined,
          'aria-describedby': describedBy('whenToUse', null),
          onChange: (event) => changeField('whenToUse', event.target.value),
        }),
        fieldError('whenToUse'),
      ),
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('label', { className: 'skc-label', htmlFor: inputBodyId }, t('field.body.label'))),
        h('p', { className: 'skc-help', id: 'skc-help-body', style: { marginTop: '-1px', marginBottom: '8px' } }, t('editor.formHelp')),
        h('textarea', {
          id: inputBodyId,
          className: 'skc-textarea skc-textarea--body',
          value: form.body,
          placeholder: t('field.body.placeholder'),
          spellCheck: false,
          disabled: saving,
          'aria-invalid': fieldErrors.body ? 'true' : undefined,
          'aria-describedby': describedBy('body', 'skc-help-body'),
          onChange: (event) => changeField('body', event.target.value),
        }),
        fieldError('body'),
        rawDirty ? h('div', { style: { marginTop: '10px' } }, h(Notice, { tone: 'warn' }, bothDirty ? t('editor.bothPending') : t('editor.rawPending'))) : null,
      ),
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('span', { className: 'skc-label' }, t('field.invocation.label'))),
        h('div', { className: 'skc-switches' },
          switchControl(form.modelInvocable, (value) => changeField('modelInvocable', value), t('switch.model.label'), t('switch.model.desc'), 'skc-switch-model-label', 'skc-switch-model-desc'),
          switchControl(form.userInvocable, (value) => changeField('userInvocable', value), t('switch.user.label'), t('switch.user.desc'), 'skc-switch-user-label', 'skc-switch-user-desc'),
        ),
      ),
    );

    const rawNode = h(
      'div',
      { className: 'skc-form', role: 'form', 'aria-label': t('editor.tabRaw') },
      h(
        'div',
        { className: 'skc-field' },
        h('div', { className: 'skc-fieldHead' }, h('label', { className: 'skc-label', htmlFor: inputRawId }, t('field.raw.label')), h('span', { className: 'skc-labelAux' }, 'SKILL.md')),
        h('textarea', {
          id: inputRawId,
          className: 'skc-textarea skc-textarea--raw',
          value: raw,
          placeholder: '---\nname: my-skill\ndescription: What this skill does and when to use it.\n---\n\n## Instructions\n\n1. First step\n2. Next step\n',
          spellCheck: false,
          autoCapitalize: 'off',
          disabled: saving,
          'aria-invalid': fieldErrors.rawContent ? 'true' : undefined,
          'aria-describedby': describedBy('rawContent', 'skc-help-raw'),
          onChange: (event) => changeRaw(event.target.value),
        }),
        h('p', { className: 'skc-help', id: 'skc-help-raw' }, t('editor.rawHint')),
        fieldError('rawContent'),
        formDirty ? h('div', { style: { marginTop: '10px' } }, h(Notice, { tone: 'warn' }, bothDirty ? t('editor.bothPending') : t('editor.formPending'))) : null,
      ),
    );

    const actionButtons = [];
    if (!isExisting) {
      actionButtons.push(h(Button, { key: 'cancel', variant: 'secondary', onClick: props.onCancel, disabled: saving }, t('action.cancel')));
    }
    actionButtons.push(h(Button, { key: 'reset', variant: 'ghost', onClick: resetCurrent, disabled: !anyDirty || saving }, t('action.reset')));
    actionButtons.push(h(
      Button,
      { key: 'save', variant: 'primary', onClick: submit, disabled: !canSave },
      saving ? h(Spinner, { size: 13 }) : null,
      saving ? t('action.saving') : t('action.save'),
    ));

    return h(
      'div',
      { className: 'skc-detailBody' },
      h(
        'div',
        { className: 'skc-detailHead' },
        h(
          'div',
          { className: 'skc-detailTitleGroup' },
          h('h2', { className: 'skc-detailName' }, heading),
          h(
            'div',
            { className: 'skc-detailBadges' },
            h(Badge, { tone: 'accent' }, scopeBadgeText),
            detail && detail.valid === false ? h(Badge, { tone: 'danger' }, t('badge.invalid')) : null,
            detail && detail.shadowedBy ? h(Badge, { tone: 'warn' }, t('badge.shadowed')) : null,
            detail && detail.duplicateInLibrary ? h(Badge, { tone: 'warn' }, t('badge.duplicate')) : null,
            props.sourceName ? h(Badge, null, tr(t, 'editor.from', { name: props.sourceName })) : null,
            anyDirty ? h(Badge, { tone: 'warn' }, t('badge.unsaved')) : null,
          ),
        ),
        h(
          'div',
          { className: 'skc-detailActions' },
          isExisting && detail.valid !== false ? h(
            Button,
            { variant: 'secondary', onClick: props.onExport, disabled: Boolean(props.exporting) || saving },
            props.exporting ? h(Spinner, { size: 13 }) : h(Icon, { name: 'download', size: 14 }),
            t('action.export'),
          ) : null,
          isExisting ? h(
            Button,
            { variant: 'danger', 'aria-haspopup': 'dialog', onClick: props.onDelete, disabled: saving },
            h(Icon, { name: 'trash', size: 14 }),
            t('action.delete'),
          ) : null,
        ),
      ),
      h(
        'div',
        { className: 'skc-path' },
        h('span', { className: 'skc-pathIcon' }, h(Icon, { name: 'folder', size: 13 })),
        h('span', null, t('field.path.label')),
        h('span', { className: 'skc-mono' }, previewPath),
      ),
      !isExisting ? h(ScopeSelect, {
        t,
        scope: scope.scope,
        workspacePath: scope.workspacePath,
        workspaces: props.workspaces,
        id: 'skc-editor-scope',
        helpId: 'skc-editor-scope-help',
        describedBy: 'skc-editor-scope-help',
        disabled: saving,
        onChange: (next) => { setScope(next); setError(null); },
      }) : null,
      restoredNotice ? h(Notice, { tone: 'info' }, t('editor.draftRestored')) : null,
      backupFailed ? h(Notice, { tone: 'warn' }, t('editor.backupFailed')) : null,
      props.sourceName ? h(Notice, { tone: 'info' }, t('editor.copiedHint')) : null,
      detail && detail.valid === false && existingErrors ? h(Notice, { tone: 'error' }, tr(t, 'invalid.banner', { details: existingErrors })) : null,
      detail && detail.shadowedBy ? h(Notice, { tone: 'warn' }, tr(t, 'shadowed.banner', { source: sourceLabel(t, detail.shadowedBy) })) : null,
      detail && detail.duplicateInLibrary ? h(Notice, { tone: 'warn' }, t('duplicate.banner')) : null,
      error ? h(Notice, { tone: 'error' }, errorDetails ? tr(t, 'error.fixFields', { details: errorDetails }) : errorMessage(t, error)) : null,
      h(
        'div',
        { className: 'skc-tabs skc-tabs--editor', role: 'group', 'aria-label': t('editor.tabForm') + ' / ' + t('editor.tabRaw') },
        h('button', { type: 'button', className: 'skc-tab', 'aria-pressed': mode === 'form' ? 'true' : 'false', onClick: () => switchMode('form') }, t('editor.tabForm')),
        h('button', { type: 'button', className: 'skc-tab', 'aria-pressed': mode === 'raw' ? 'true' : 'false', onClick: () => switchMode('raw') }, t('editor.tabRaw')),
      ),
      mode === 'form' ? formNode : rawNode,
      h(
        'div',
        { className: 'skc-editorFoot' },
        h(
          'div',
          { className: 'skc-editorFootInfo' },
          anyDirty ? h(Badge, { tone: 'warn' }, t('badge.unsaved')) : null,
          props.shortcutEnabled ? h('span', null, t('shortcut.save')) : null,
        ),
        h('div', { className: 'skc-editorFootActions' }, actionButtons),
      ),
    );
  }
  return { SkillEditor };
})();
