const { Icon, SkillsPanelIcon, Spinner } = (() => {
  function Icon(props) {
    const name = props.name;
    const size = props.size || 16;
    const base = {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: props.strokeWidth || 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: false,
    };
    switch (name) {
      case 'plus':
        return h('svg', base, h('path', { d: 'M12 5v14M5 12h14' }));
      case 'upload':
        return h('svg', base, h('path', { d: 'M12 4v11m0 0 4-4m-4 4-4-4' }), h('path', { d: 'M5 17v2.2c0 .4.4.8.8.8h12.4c.4 0 .8-.4.8-.8V17' }));
      case 'download':
        return h('svg', base, h('path', { d: 'M12 16V5m0 0 4 4m-4-4L8 9' }), h('path', { d: 'M5 17v2.2c0 .4.4.8.8.8h12.4c.4 0 .8-.4.8-.8V17' }));
      case 'refresh':
        return h('svg', base, h('path', { d: 'M20 11a8 8 0 0 0-14.8-3.6L4 9' }), h('path', { d: 'M4 4v5h5' }), h('path', { d: 'M4 13a8 8 0 0 0 14.8 3.6L20 15' }), h('path', { d: 'M20 20v-5h-5' }));
      case 'search':
        return h('svg', base, h('circle', { cx: 10.5, cy: 10.5, r: 6.2 }), h('path', { d: 'm15.2 15.2 4.3 4.3' }));
      case 'close':
        return h('svg', base, h('path', { d: 'm6 6 12 12M18 6 6 18' }));
      case 'trash':
        return h('svg', base, h('path', { d: 'M4.5 7h15M9 7V4.8h6V7M7 7l.8 12h8.4L17 7' }), h('path', { d: 'M10 11v4.5M14 11v4.5' }));
      case 'check':
        return h('svg', base, h('path', { d: 'm5 12.5 4.4 4.4L19 7.2' }));
      case 'alert':
        return h('svg', base, h('path', { d: 'M12 4.3 3.4 19.4h17.2L12 4.3Z' }), h('path', { d: 'M12 9.5v4.8M12 17.1v.2' }));
      case 'info':
        return h('svg', base, h('circle', { cx: 12, cy: 12, r: 8.5 }), h('path', { d: 'M12 11v5.2M12 7.9v.2' }));
      case 'file':
        return h('svg', base, h('path', { d: 'M7 3.8h6.2l4 4V20.2H7V3.8Z' }), h('path', { d: 'M13.2 3.8v4.2h4M9.5 12h5M9.5 15.2h5' }));
      case 'folder':
        return h('svg', base, h('path', { d: 'M3.8 7.2a1.5 1.5 0 0 1 1.5-1.5h4l2 2.2h7.4a1.5 1.5 0 0 1 1.5 1.5v8.4a1.5 1.5 0 0 1-1.5 1.5H5.3a1.5 1.5 0 0 1-1.5-1.5V7.2Z' }));
      case 'copy':
        return h('svg', base, h('rect', { x: 8.5, y: 8.5, width: 10.5, height: 11, rx: 2 }), h('path', { d: 'M15.5 8.5V6.7a2 2 0 0 0-2-2H6.7a2 2 0 0 0-2 2v7.2a2 2 0 0 0 2 2h1.8' }));
      case 'lock':
        return h('svg', base, h('rect', { x: 5.5, y: 10.5, width: 13, height: 9.2, rx: 2 }), h('path', { d: 'M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7' }));
      case 'chevron':
        return h('svg', base, h('path', { d: 'm9 5.5 6.5 6.5L9 18.5' }));
      case 'spark':
        return h('svg', Object.assign({}, base, { fill: 'currentColor', stroke: 'none' }), h('path', { d: 'M12 2.8c.9 4.6 3.2 7.1 8 8.2-4.8 1-7.1 3.5-8 8.2-.9-4.7-3.2-7.2-8-8.2 4.8-1.1 7.1-3.6 8-8.2Z' }));
      case 'sliders':
        return h('svg', base, h('path', { d: 'M4 7h10M18 7h2M4 17h2M10 17h10' }), h('circle', { cx: 16, cy: 7, r: 2 }), h('circle', { cx: 8, cy: 17, r: 2 }));
      case 'external':
        return h('svg', base, h('path', { d: 'M13.5 5H19v5.5M19 5l-8.3 8.3' }), h('path', { d: 'M11 6H6.2c-.7 0-1.2.5-1.2 1.2v10.6c0 .7.5 1.2 1.2 1.2h10.6c.7 0 1.2-.5 1.2-1.2V13' }));
      default:
        return h('svg', base, h('circle', { cx: 12, cy: 12, r: 8.5 }));
    }
  }

  function SkillsPanelIcon(props) {
    const size = props && props.size ? props.size : 18;
    const active = props && props.active;
    return h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: active ? 1.95 : 1.65,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      },
      h('rect', { x: 4.8, y: 4.2, width: 12.2, height: 15.8, rx: 2.5 }),
      h('path', { d: 'M9 4.2h6.3A2.5 2.5 0 0 1 17.8 6.7V16' }),
      h('path', { d: 'M11.4 8.1c.35 1.55 1.05 2.3 2.65 2.7-1.6.4-2.3 1.15-2.65 2.7-.35-1.55-1.05-2.3-2.65-2.7 1.6-.4 2.3-1.15 2.65-2.7Z', fill: 'currentColor', stroke: 'none' }),
      h('path', { d: 'M8.7 16.8h4.9' }),
    );
  }

  function Spinner(props) {
    return h('span', { className: 'skc-spinner', style: props && props.size ? { width: props.size, height: props.size } : undefined, 'aria-hidden': true });
  }
  return { Icon, SkillsPanelIcon, Spinner };
})();
