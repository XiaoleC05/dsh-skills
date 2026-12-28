const { SkillsConsolePage } = (() => {
  function SkillsConsolePage(props) {
    const t = typeof props.t === 'function' ? props.t : ((key) => key);
    const library = useLibraryController(t, showToast);
    const [view, setView] = useState('library');
    const [capabilitiesOpened, setCapabilitiesOpened] = useState(false);
    const pageRef = useRef(null);
    const capabilityListRef = useRef(null);
    const viewScrollRef = useRef({ library: 0, capabilities: 0, list: 0 });
    const capabilityState = useCapabilitiesController(t, showToast);
    const ensureCapabilities = capabilityState.ensure;
    const switchView = useCallback((next) => {
      if (next !== 'library' && next !== 'capabilities') return;
      if (next === view) return;
      if (pageRef.current) viewScrollRef.current[view] = pageRef.current.scrollTop || 0;
      if (view === 'capabilities' && capabilityListRef.current) viewScrollRef.current.list = capabilityListRef.current.scrollTop || 0;
      if (next === 'capabilities') {
        setCapabilitiesOpened(true);
        ensureCapabilities();
      }
      setView(next);
    }, [ensureCapabilities, view]);

    useEffect(() => {
      const page = pageRef.current;
      if (page) {
        const target = viewScrollRef.current[view] || 0;
        if (page.scrollTop !== target) page.scrollTop = target;
      }
      const list = view === 'capabilities' ? capabilityListRef.current : null;
      if (list) {
        const listTarget = viewScrollRef.current.list || 0;
        if (list.scrollTop !== listTarget) list.scrollTop = listTarget;
      }
    }, [view, capabilitiesOpened]);

    const { header, content } = renderLibrary(t, library, view);
    const modalNode = renderLibraryDialog(t, library);

    const viewTabs = h(
      'div',
      { className: 'skc-viewNav' },
      h(
        'div',
        { className: 'skc-tabs skc-viewTabs', role: 'group', 'aria-label': t('view.label') },
        h(
          'button',
          {
            type: 'button',
            className: 'skc-tab',
            'aria-pressed': view === 'library' ? 'true' : 'false',
            'data-skc-view-tab': 'library',
            onClick: () => switchView('library'),
          },
          h(Icon, { name: 'file', size: 14 }),
          h('span', null, t('view.library')),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'skc-tab',
            'aria-pressed': view === 'capabilities' ? 'true' : 'false',
            'data-skc-view-tab': 'capabilities',
            onClick: () => switchView('capabilities'),
          },
          h(Icon, { name: 'sliders', size: 14 }),
          h('span', null, t('view.capabilities')),
        ),
      ),
    );

    return h(
      'section',
      { ref: pageRef, className: 'skc-page', 'aria-labelledby': view === 'capabilities' ? 'skc-cap-title' : 'skc-title' },
      h('style', { 'data-skc-style': 'true' }, CSS_TEXT),
      h(
        'div',
        { className: 'skc-shell' },
        viewTabs,
        // The library stays mounted while hidden so unsaved editor state and
        // draft backups survive view switches; only its save shortcut pauses.
        h('div', { className: 'skc-view', hidden: view !== 'library', 'data-skc-view': 'library' }, header, content),
        // Capabilities mount on first use and then stay alive the same way,
        // keeping filters, selection, and scroll while the view is hidden.
        capabilitiesOpened
          ? h('div', { className: 'skc-view', hidden: view !== 'capabilities', 'data-skc-view': 'capabilities' }, h(CapabilitiesPanel, { t, controller: capabilityState, listRef: capabilityListRef }))
          : null,
      ),
      modalNode,
    );
  }
  return { SkillsConsolePage };
})();
