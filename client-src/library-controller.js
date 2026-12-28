const { useLibraryController } = (() => {
  function useLibraryController(t, showToast) {
    const [state, setState] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [refreshing, setRefreshing] = useState(false);
    const [selection, setSelectionState] = useState(null);
    const selectionRef = useRef(null);
    const setSel = useCallback((next) => {
      selectionRef.current = next;
      setSelectionState(next);
    }, []);
    const [detail, setDetail] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState(null);
    const [detailNonce, setDetailNonce] = useState(0);
    const editorDirtyRef = useRef(false);
    const onDirtyChange = useCallback((value) => {
      editorDirtyRef.current = Boolean(value);
    }, []);
    const [filter, setFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [modal, setModal] = useState(null);
    const [exportingId, setExportingId] = useState(null);
    const [cloningId, setCloningId] = useState(null);
    const draftSeqRef = useRef(0);
    const latestStateRequest = useRef(0);
    const deleting = useRef(false);

    const openModal = useCallback((next) => {
      setModal({ ...next, returnFocus: document.activeElement });
    }, []);

    const discardDraftBackup = useCallback(() => {
      const current = selectionRef.current;
      if (!current) return;
      const key = current.kind === 'skill' ? 'dsh.skillsConsole.draft.v1:skill:' + current.id : 'dsh.skillsConsole.draft.v1:new';
      try { window.localStorage.removeItem(key); } catch (_error) { /* ignore unavailable storage */ }
    }, []);

    const refreshState = useCallback(async (options) => {
      const opts = options || {};
      const request = ++latestStateRequest.current;
      if (!opts.silent) setRefreshing(true);
      try {
        const data = await apiJson('/state');
        if (!Array.isArray(data.skills)) throw makeError('bad_response', 'Invalid library response');
        if (request !== latestStateRequest.current) return data;
        setState(data);
        setLoadError(null);
        const list = data.skills;
        if (!opts.selectId && editorDirtyRef.current) {
          // Never re-select or unmount a dirty editor; its unsaved draft owns the right pane.
        } else {
          let next = selectionRef.current;
          if (opts.selectId) {
            next = { kind: 'skill', id: opts.selectId };
          } else if (next && next.kind === 'skill' && !list.some((item) => item.id === next.id)) {
            next = null;
          }
          if (!next && list.length > 0) {
            const preferred = list.find((item) => item.editable && item.valid) || list[0];
            next = { kind: 'skill', id: preferred.id };
          }
          if (next !== selectionRef.current) setSel(next);
        }
        if (opts.reloadDetail) setDetailNonce((value) => value + 1);
        return data;
      } catch (error) {
        if (request !== latestStateRequest.current) throw error;
        setLoadError(error);
        if (opts.selectId) {
          setSel({ kind: 'skill', id: opts.selectId });
          setDetailNonce((value) => value + 1);
        }
        throw error;
      } finally {
        if (!opts.silent) setRefreshing(false);
      }
    }, [setSel]);

    useEffect(() => {
      let alive = true;
      (async () => {
        try {
          await refreshState({ silent: true });
        } catch (_error) {
          // loadError is set by refreshState
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => { alive = false; };
    }, [refreshState]);

    useEffect(() => {
      if (!selection || selection.kind !== 'skill') {
        setDetail(null);
        setDetailError(null);
        setDetailLoading(false);
        return undefined;
      }
      let cancelled = false;
      setDetail((previous) => previous?.id === selection.id ? previous : null);
      setDetailError(null);
      setDetailLoading(true);
      apiJson('/detail?id=' + encodeURIComponent(selection.id)).then((data) => {
        if (cancelled) return;
        if (data.skill?.id !== selection.id) throw makeError('bad_response', 'Invalid skill detail response');
        if (!editorDirtyRef.current) setDetail(data.skill);
        setDetailLoading(false);
      }).catch((error) => {
        if (cancelled) return;
        setDetailError(error);
        setDetailLoading(false);
      });
      return () => { cancelled = true; };
    }, [selection, detailNonce]);

    const runAction = useCallback((action) => {
      setModal(null);
      if (action.type === 'select') {
        setDetail(null);
        setSel({ kind: 'skill', id: action.id });
      } else if (action.type === 'new') {
        draftSeqRef.current += 1;
        setDetail(null);
        setDetailError(null);
        setSel({ kind: 'draft', prefill: null, sourceName: null, token: draftSeqRef.current });
      } else if (action.type === 'clearSelection') {
        setDetail(null);
        setDetailError(null);
        setSel(null);
      }
    }, [setSel]);

    const guardAction = useCallback((action) => {
      if (action.type === 'select') {
        const current = selectionRef.current;
        if (current && current.kind === 'skill' && current.id === action.id) return;
      }
      if (action.type === 'new') {
        const current = selectionRef.current;
        if (current && current.kind === 'draft' && !current.sourceName) return;
      }
      if (editorDirtyRef.current) {
        openModal({ type: 'discard', action });
        return;
      }
      runAction(action);
    }, [openModal, runAction]);

    const handleSaved = useCallback(async (saved) => {
      onDirtyChange(false);
      const name = saved && saved.skill && saved.skill.name ? saved.skill.name : '';
      showToast(tr(t, 'toast.saved', { name }), 'success');
      try {
        await refreshState({ selectId: saved.id, silent: true });
      } catch (_error) {
        setSel({ kind: 'skill', id: saved.id });
        setDetailNonce((value) => value + 1);
      }
    }, [onDirtyChange, refreshState, setSel, showToast, t]);

    const handleRefresh = useCallback(async () => {
      if (refreshing) return;
      const canReloadDetail = !editorDirtyRef.current;
      try {
        await refreshState({ silent: false, reloadDetail: canReloadDetail });
        if (canReloadDetail) showToast(t('toast.refreshed'), 'info');
      } catch (_error) {
        // refreshState keeps the last response and exposes the error
      }
    }, [refreshing, refreshState, showToast, t]);

    const handleRetryLoad = useCallback(async () => {
      setLoading(true);
      try {
        await refreshState({ silent: true });
      } catch (_error) {
        // loadError is set by refreshState
      } finally {
        setLoading(false);
      }
    }, [refreshState]);

    const confirmDelete = useCallback(async () => {
      if (deleting.current || !modal || modal.type !== 'delete' || !modal.skill) return;
      deleting.current = true;
      const target = modal.skill;
      setModal((current) => current && current.type === 'delete' ? Object.assign({}, current, { busy: true, error: null }) : current);
      try {
        await apiJson('/delete', { method: 'POST', body: JSON.stringify({ id: target.id }) });
        try { window.localStorage.removeItem('dsh.skillsConsole.draft.v1:skill:' + target.id); } catch (_error) { /* ignore unavailable storage */ }
        setState((previous) => {
          if (!Array.isArray(previous?.skills)) return previous;
          const removed = previous.skills.find((item) => item.id === target.id);
          if (!removed) return previous;
          const skills = previous.skills.filter((item) => item.id !== target.id);
          const isProjectItem = (item) => item.source === 'project-dsh' || item.source === 'project-agents';
          const library = skills.filter((item) => item.source === 'library').length;
          const project = skills.filter(isProjectItem).length;
          const counts = { ...previous.counts, total: skills.length, library, project, external: skills.length - library - project, invalid: skills.filter((item) => item.valid === false).length, shadowed: skills.filter((item) => item.shadowedBy).length };
          return { ...previous, skills, counts };
        });
        setModal(null);
        onDirtyChange(false);
        setDetail(null);
        setSel(null);
        showToast(tr(t, 'toast.deleted', { name: target.name }), 'success');
        try { await refreshState({ silent: true }); } catch (_error) { /* the delete itself succeeded */ }
      } catch (error) {
        setModal((current) => current && current.type === 'delete' ? Object.assign({}, current, { busy: false, error }) : current);
      } finally {
        deleting.current = false;
      }
    }, [modal, onDirtyChange, refreshState, setSel, showToast, t]);

    const handleExport = useCallback(async (skill) => {
      if (!skill || exportingId) return;
      setExportingId(skill.id);
      try {
        let response;
        try {
          response = await fetch(API_BASE + '/export?id=' + encodeURIComponent(skill.id), { credentials: 'same-origin', cache: 'no-store' });
        } catch (cause) {
          throw makeError('network', cause && cause.message ? cause.message : 'network error');
        }
        if (!response.ok) {
          let payload = null;
          try { payload = await response.json(); } catch (_error) { /* ignore non-JSON error bodies */ }
          const info = payload && payload.error ? payload.error : {};
          throw makeError(info.code || 'internal_error', info.message || ('HTTP ' + response.status), { fieldErrors: info.fieldErrors });
        }
        const blob = await response.blob();
        const disposition = response.headers.get('content-disposition') || '';
        const match = /filename="?([^";]+)"?/i.exec(disposition);
        const filename = match ? match[1] : skill.name + '.zip';
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast(tr(t, 'toast.exported', { file: filename }), 'success');
      } catch (error) {
        showToast(errorMessage(t, error), 'error');
      } finally {
        setExportingId(null);
      }
    }, [exportingId, showToast, t]);

    const handleClone = useCallback(async (source) => {
      if (!source || cloningId) return;
      const list = state && Array.isArray(state.skills) ? state.skills : [];
      const originSelection = selectionRef.current;
      const candidates = [uniqueCopyName(source.name, list)];
      for (let n = 2; n <= 30; n += 1) candidates.push(source.name + '-copy-' + n);
      const uniqueCandidates = [...new Set(candidates)];
      setCloningId(source.id);
      try {
        let data = null;
        let lastConflict = null;
        for (const candidateName of uniqueCandidates) {
          try {
            data = await apiJson('/clone', { method: 'POST', body: JSON.stringify({ id: source.id, name: candidateName }) });
            lastConflict = null;
            break;
          } catch (error) {
            // A hidden or differently named folder can occupy <name>-copy without
            // appearing as a same-named skill; try the next suffix instead.
            if (error && error.code === 'conflict') {
              lastConflict = error;
              continue;
            }
            throw error;
          }
        }
        if (!data) throw lastConflict || makeError('conflict', 'conflict');
        const createdName = data.name || source.name;
        showToast(tr(t, 'toast.cloned', { name: createdName }), 'success');
        const stillOnSource = selectionRef.current === originSelection && !editorDirtyRef.current;
        if (stillOnSource) {
          onDirtyChange(false);
          try {
            await refreshState({ selectId: data.id, silent: true });
          } catch (_error) {
            setSel({ kind: 'skill', id: data.id });
            setDetailNonce((value) => value + 1);
          }
        } else {
          // The user moved on (or started editing) while cloning. Never take
          // over their editor; just make the new library entry visible.
          try { await refreshState({ silent: true }); } catch (_error) { /* the clone itself succeeded */ }
        }
      } catch (error) {
        showToast(errorMessage(t, error), 'error');
      } finally {
        setCloningId(null);
      }
    }, [cloningId, onDirtyChange, refreshState, setSel, showToast, state, t]);

    const handleImportWrites = useCallback(async (writes) => {
      const first = writes && writes[0];
      if (!first || !first.id) return;
      if (!editorDirtyRef.current) {
        onDirtyChange(false);
        try {
          await refreshState({ selectId: first.id, silent: true });
        } catch (_error) {
          setSel({ kind: 'skill', id: first.id });
          setDetailNonce((value) => value + 1);
        }
      } else {
        try { await refreshState({ silent: true }); } catch (_error) { /* keep the current draft */ }
      }
    }, [onDirtyChange, refreshState, setSel]);

    const selectedDetail = selection?.id === detail?.id ? detail : null;
    return { state, loading, loadError, refreshing, selection, detail: selectedDetail, detailLoading, detailError, setDetailNonce, onDirtyChange, filter, setFilter, query, setQuery, modal, setModal, exportingId, cloningId, openModal, discardDraftBackup, runAction, guardAction, handleSaved, handleRefresh, handleRetryLoad, confirmDelete, handleExport, handleClone, handleImportWrites };
  }
  return { useLibraryController };
})();
