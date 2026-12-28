const { ReadOnlyDetail } = (() => {
  function ReadOnlyDetail(props) {
    const t = props.t;
    const detail = props.detail;
    const sourceText = sourceLabel(t, detail);
    const files = Array.isArray(detail.files) ? detail.files : [];
    return h(
      'div',
      { className: 'skc-detailBody' },
      h(
        'div',
        { className: 'skc-detailHead' },
        h(
          'div',
          { className: 'skc-detailTitleGroup' },
          h('h2', { className: 'skc-detailName' }, detail.name),
          h(
            'div',
            { className: 'skc-detailBadges' },
            h(Badge, { tone: 'accent' }, sourceText),
            h(Badge, { tone: 'quiet' }, t('badge.readonly')),
            detail.shadowedBy ? h(Badge, { tone: 'warn' }, t('badge.shadowed')) : null,
            detail.duplicateInLibrary ? h(Badge, { tone: 'warn' }, t('badge.duplicate')) : null,
          ),
        ),
        h(
          'div',
          { className: 'skc-detailActions' },
          h(
            Button,
            { variant: 'secondary', onClick: props.onExport, disabled: Boolean(props.exporting) },
            props.exporting ? h(Spinner, { size: 13 }) : h(Icon, { name: 'download', size: 14 }),
            t('action.export'),
          ),
          h(
            Button,
            { variant: 'primary', onClick: props.onClone, disabled: Boolean(props.cloning) },
            props.cloning ? h(Spinner, { size: 13 }) : h(Icon, { name: 'copy', size: 14 }),
            t('action.copyToLibrary'),
          ),
        ),
      ),
      detail.path
        ? h(
            'div',
            { className: 'skc-path' },
            h('span', { className: 'skc-pathIcon' }, h(Icon, { name: 'file', size: 13 })),
            h('span', { className: 'skc-mono' }, detail.path),
          )
        : null,
      h(Notice, { tone: 'info' }, tr(t, 'readonly.banner', { source: sourceText })),
      detail.shadowedBy
        ? h(Notice, { tone: 'warn' }, tr(t, 'shadowed.banner', { source: sourceLabel(t, detail.shadowedBy) }))
        : null,
      detail.duplicateInLibrary ? h(Notice, { tone: 'warn' }, t('duplicate.banner')) : null,
      detail.description ? h('p', { className: 'skc-detailText' }, detail.description) : null,
      detail.whenToUse
        ? h(
            'div',
            null,
            h('p', { className: 'skc-sectionLabel' }, t('readonly.whenToUse')),
            h('p', { className: 'skc-detailText' }, detail.whenToUse),
          )
        : null,
      h(
        'div',
        null,
        h('p', { className: 'skc-sectionLabel' }, t('readonly.instructions')),
        h('pre', { className: 'skc-prose' }, detail.body ? detail.body : t('readonly.noBody')),
      ),
      files.length > 0
        ? h(
            'div',
            null,
            h('p', { className: 'skc-sectionLabel' }, tr(t, 'readonly.files', { count: files.length })),
            h(
              'ul',
              { className: 'skc-files' },
              files.map((file) => h(
                'li',
                { key: file.path, className: 'skc-fileChip' },
                h(Icon, { name: 'file', size: 11 }),
                h('span', { className: 'skc-fileChipText' }, file.path),
                h('span', { className: 'skc-fileChipSize' }, formatBytes(file.size)),
              )),
            ),
          )
        : null,
      detail.kind === 'virtual'
        ? h(Notice, { tone: 'info' }, t('readonly.virtualHint'))
        : null,
    );
  }
  return { ReadOnlyDetail };
})();
