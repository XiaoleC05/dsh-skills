const { useCapabilitiesController } = (() => {
  // Keeps the catalog across view switches and owns every /capabilities request.
  function useCapabilitiesController(t, showToast) {
    const tRef = useRef(t);
    tRef.current = t;
    const [data, setData] = useState(null);
    const dataRef = useRef(null);
    const [loading, setLoading] = useState(false);
    const loadingRef = useRef(false);
    const [error, setError] = useState(null);
    const errorRef = useRef(null);
    const [refreshing, setRefreshing] = useState(false);
    const [refreshError, setRefreshError] = useState(null);
    const refreshingRef = useRef(false);
    const [pending, setPending] = useState(EMPTY_PENDING);
    const pendingRef = useRef({});
    const [actionError, setActionError] = useState(null);
    const aliveRef = useRef(true);

    useEffect(() => {
      aliveRef.current = true;
      return () => { aliveRef.current = false; };
    }, []);

    const load = useCallback(async (mode) => {
      const isRefresh = mode === 'refresh';
      if (isRefresh) {
        if (refreshingRef.current || loadingRef.current) return;
        refreshingRef.current = true;
        setRefreshing(true);
      } else {
        if (loadingRef.current) return;
        loadingRef.current = true;
        errorRef.current = null;
        setError(null);
        setLoading(true);
      }
      try {
        const payload = await apiJson('/capabilities');
        const next = normalizeCapabilitiesPayload(payload);
        dataRef.current = next;
        errorRef.current = null;
        if (aliveRef.current) {
          setData(next);
          setError(null);
          setRefreshError(null);
          if (isRefresh) showToast(tRef.current('cap.toast.refreshed'), 'success');
        }
      } catch (caught) {
        if (isRefresh && dataRef.current) {
          if (aliveRef.current) setRefreshError(caught);
        } else {
          errorRef.current = caught;
          if (aliveRef.current) setError(caught);
        }
      } finally {
        if (isRefresh) {
          refreshingRef.current = false;
          if (aliveRef.current) setRefreshing(false);
        } else {
          loadingRef.current = false;
          if (aliveRef.current) setLoading(false);
        }
      }
    }, [showToast]);

    const ensure = useCallback(() => {
      if (dataRef.current || loadingRef.current || errorRef.current) return;
      load('initial');
    }, [load]);

    const retry = useCallback(() => {
      if (dataRef.current) load('refresh');
      else load('initial');
    }, [load]);

    const refresh = useCallback(() => load('refresh'), [load]);

    const clearActionError = useCallback(() => setActionError(null), []);

    const toggle = useCallback(async (kind, variantId, engine, enabled, name, engineName) => {
      const key = capabilityCellKey(kind, variantId, engine);
      if (pendingRef.current[key]) return false;
      pendingRef.current[key] = true;
      setPending((previous) => {
        if (previous[key]) return previous;
        const next = Object.assign({}, previous);
        next[key] = true;
        return next;
      });
      setActionError(null);
      const tNow = tRef.current;
      try {
        const request = buildToggleRequest(kind, variantId, engine, enabled);
        const payload = await apiJson('/capabilities/toggle', { method: 'POST', body: JSON.stringify(request) });
        const next = applyCapabilitiesToggle(dataRef.current, payload);
        if (!next || next === dataRef.current) throw makeError('bad_response', 'Invalid capabilities response');
        dataRef.current = next;
        if (aliveRef.current) {
          setData(next);
          showToast(tr(tNow, 'cap.toast.toggled', {
            name: name || variantId,
            engine: engineName || engine,
            status: enabled ? tNow('cap.state.on') : tNow('cap.state.off'),
          }), 'success');
        }
        return true;
      } catch (caught) {
        if (aliveRef.current) {
          const message = capabilityErrorMessage(tRef.current, caught);
          setActionError({ message, key: Date.now() });
          showToast(message, 'error');
        }
        return false;
      } finally {
        delete pendingRef.current[key];
        if (aliveRef.current) {
          setPending((previous) => {
            if (!previous[key]) return previous;
            const next = Object.assign({}, previous);
            delete next[key];
            return next;
          });
        }
      }
    }, [showToast]);

    return { data, loading, error, refreshing, refreshError, pending, actionError, ensure, retry, refresh, toggle, clearActionError };
  }
  return { useCapabilitiesController };
})();
