window.__ModuleLoader__.load({
  id: '@local/dsh-skills-console',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useMemo, useCallback } = React;

    const NS = 'skillsConsole';
    const PANEL_ID = 'skills-console';
    const API_BASE = '/skills-console/api';
    const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
    const EMPTY_SKILLS = [];

    // Keep zh and en key sets identical. Keys are the single source of UI copy.
    const zh = {
      'panel.label': '技能库',
      'page.title': 'Skills 控制台',
      'page.subtitle': '保存、导入、导出和管理本地技能；保存后 DSH 会在下次刷新技能目录时发现它。',
      'action.new': '新建技能',
      'action.import': '导入',
      'action.refresh': '刷新',
      'action.retry': '重试',
      'action.export': '导出 ZIP',
      'action.delete': '删除',
      'action.save': '保存',
      'action.saving': '保存中…',
      'action.reset': '重置',
      'action.cancel': '取消',
      'action.close': '关闭',
      'action.done': '完成',
      'action.copyToLibrary': '复制到技能库',
      'action.clearSearch': '清除搜索',
      'action.clearFilters': '清除筛选',
      'action.startImport': '开始导入',
      'action.chooseFiles': '选择文件',
      'action.removeFile': '移除 {name}',
      'action.openSkill': '打开技能 {name}',
      'common.listSeparator': '；',
      'filter.all': '全部',
      'filter.library': '技能库',
      'filter.external': '其他来源',
      'filter.invalid': '需修复',
      'search.placeholder': '搜索名称、描述或来源…',
      'search.label': '搜索技能',
      'list.summary': '显示 {shown} / {total}',
      'list.label': '技能列表',
      'list.loading': '正在加载技能…',
      'empty.noSkills.title': '技能库还是空的',
      'empty.noSkills.body': '新建一个本地技能，或导入已有的 SKILL.md / ZIP。保存后，DSH 会在下次刷新技能目录时发现它。',
      'empty.noMatches.title': '没有匹配的技能',
      'empty.noMatches.body': '换个关键词或切换筛选条件。',
      'welcome.title': '选择一个技能，或新建一个',
      'welcome.body': '在左侧查看技能库和只读来源。本地技能可以直接编辑、导出或删除；其他来源可以查看、导出或复制到技能库。',
      'welcome.formatTitle': '技能格式',
      'welcome.formatBody': '使用小写字母、数字和连字符命名。本地技能保存在 $DSH_HOME/skills/<name>/SKILL.md；技能目录里的 scripts、references 等资源会随 ZIP 一起导入和导出。',
      'welcome.location': '本地技能库：{path}',
      'badge.readonly': '只读',
      'badge.invalid': '需修复',
      'badge.shadowed': '被覆盖',
      'badge.duplicate': '重名',
      'badge.unsaved': '未保存',
      'source.library': '技能库',
      'source.workspace': '工作区',
      'source.user': '用户目录',
      'source.userAgents': '用户 .agents',
      'source.bundled': '内置',
      'source.custom': '自定义目录',
      'source.runtime': '运行时',
      'source.other': '其他来源',
      'source.unknown': '未知来源',
      'detail.loading': '正在读取技能内容…',
      'detail.errorTitle': '无法读取这个技能',
      'editor.newTitle': '新建技能',
      'editor.copyTitle': '复制为本地技能',
      'editor.from': '基于 {name}',
      'editor.tabForm': '编辑',
      'editor.tabRaw': '源文件',
      'editor.copiedHint': '这是来自只读来源的副本。保存后会写入本地技能库。',
      'editor.rawHint': '完整的 SKILL.md（含 frontmatter）。保存前会校验 name、description 和调用开关。',
      'editor.formPending': '表单里有未保存的更改；现在保存会使用表单内容。编辑这里后，保存将改用源文件内容。',
      'editor.rawPending': '源文件里有未保存的更改；现在保存会使用源文件内容。编辑这里后，保存将改用表单内容。',
      'editor.bothPending': '两个标签页都有未保存的更改；保存当前页会覆盖另一页的草稿，重置会全部丢弃。',
      'editor.draftRestored': '已恢复上次未保存的草稿。保存或重置后会清除这份草稿备份。',
      'editor.backupFailed': '浏览器本地草稿备份不可用（存储被禁用或空间不足）。离开当前面板前请先保存，否则未保存的修改可能丢失。',
      'editor.formHelp': '支持 Markdown。保存时会自动生成 frontmatter；已有技能中的其他 frontmatter 字段会保留。',
      'field.name.label': '名称',
      'field.name.required': '必填',
      'field.name.placeholder': '例如 code-review',
      'field.name.help': '只能使用小写字母、数字和连字符（-），不能有空格或大写字母。',
      'field.description.label': '描述',
      'field.description.placeholder': '说明这个技能做什么，以及什么时候应该使用它。',
      'field.description.help': '模型和用户会通过这段描述判断是否要调用技能。',
      'field.whenToUse.label': '适用时机',
      'field.whenToUse.optional': '可选',
      'field.whenToUse.placeholder': '例如：准备提交 PR 之前',
      'field.body.label': '指令内容',
      'field.body.placeholder': '写下模型加载这个技能后要遵循的步骤、约束和参考文件。',
      'field.raw.label': 'SKILL.md 源文件',
      'field.invocation.label': '调用方式',
      'field.path.label': '保存位置',
      'field.path.emptyName': '{dir}/<name>/SKILL.md',
      'switch.model.label': '允许模型调用',
      'switch.model.desc': '关闭后写入 disable-model-invocation: true，模型目录不会列出这个技能。',
      'switch.user.label': '允许用户调用',
      'switch.user.desc': '关闭后写入 user-invocable: false，/ 菜单不会列出这个技能。',
      'shortcut.save': 'Ctrl/⌘ + S 保存',
      'toast.saved': '已保存 {name}',
      'toast.deleted': '已删除 {name}',
      'toast.exported': '已导出 {file}',
      'toast.refreshed': '列表已刷新',
      'toast.cloned': '已复制为本地技能 {name}',
      'confirm.delete.title': '删除这个技能？',
      'confirm.delete.body': '将永久删除“{name}”及其目录中的所有资源文件（{path}）。此操作无法撤销。',
      'confirm.delete.confirm': '删除技能',
      'confirm.delete.deleting': '正在删除…',
      'discard.title': '放弃未保存的更改？',
      'discard.body': '当前编辑器里有未保存的修改。继续后这些修改会丢失。',
      'discard.confirm': '放弃更改',
      'discard.keep': '继续编辑',
      'readonly.banner': '只读来源：{source}。可以导出，或完整复制到技能库（含资源文件与 frontmatter）后再编辑。',
      'readonly.noBody': '（没有指令正文）',
      'readonly.whenToUse': '适用时机',
      'readonly.instructions': '指令内容',
      'readonly.files': '包含文件（{count}）',
      'readonly.virtualHint': '此技能由运行时或注册表提供，没有本地技能目录；导出时会生成 SKILL.md。',
      'shadowed.banner': '同名技能由更高优先级的来源提供（{source}）。在对应工作区里，这个技能不会生效。',
      'duplicate.banner': '技能库里有多个同名技能。DSH 只会采用其中一个，建议改名或删除重复项。',
      'invalid.banner': '这个技能文件未通过校验：{details}。修正并保存后才会被 DSH 加载。',
      'import.title': '导入技能',
      'import.desc': '导入带 frontmatter 的 Markdown（.md / .markdown）或单技能 ZIP。ZIP 可以包含 scripts、references、assets 等资源。',
      'import.dropTitle': '把文件拖到这里，或点击选择',
      'import.dropHint': '支持 .md、.markdown、.zip · 单个文件最大 {size}',
      'import.dropActive': '松开鼠标即可添加文件',
      'import.filesLabel': '待导入文件（{count}）',
      'import.policy.label': '遇到同名技能时',
      'import.policy.skip': '跳过',
      'import.policy.skipDesc': '保留技能库中已有的版本。',
      'import.policy.overwrite': '覆盖',
      'import.policy.overwriteDesc': '删除技能库中同名技能，再写入导入内容。',
      'import.policy.rename': '自动重命名',
      'import.policy.renameDesc': '以 -2、-3… 结尾保存新技能，保留原技能。',
      'import.err.type': '不支持的文件类型：{name}。请选择 .md、.markdown 或 .zip。',
      'import.err.size': '文件过大：{name} 超过 {size}。',
      'import.err.empty': '请先选择至少一个文件。',
      'import.working': '正在导入 {current} / {total}…',
      'import.resultsTitle': '导入结果',
      'import.status.imported': '已导入',
      'import.status.overwritten': '已覆盖',
      'import.status.renamed': '已重命名导入为 {name}',
      'import.status.skipped': '已跳过：同名技能或目录已存在',
      'import.status.failed': '失败',
      'import.doneSummary': '完成：写入 {written} 个，跳过或失败 {other} 个。',
      'import.completed': '导入完成',
      'view.label': '控制台视图',
      'view.library': '技能库',
      'view.capabilities': '统一能力',
      'cap.title': '统一能力',
      'cap.subtitle': '管理技能与 MCP 在各引擎中的启用状态。改动只保存开关策略，不会修改来源文件、凭据或环境变量。',
      'cap.baseline': '基线说明：首次读取会保留每个引擎当前生效的集合作为基线。只有你改动的开关会被保存；把开关恢复为基线值后，改动记录会自动清除。',
      'cap.refresh': '刷新能力',
      'cap.kind.label': '能力类型',
      'cap.kind.skill': '技能',
      'cap.kind.mcp': 'MCP',
      'cap.search.placeholder': '搜索名称、描述、路径或绑定…',
      'cap.search.label': '搜索能力',
      'cap.engine.label': '引擎视图',
      'cap.engine.all': '全部引擎（只读）',
      'cap.engine.modeAll': '全部引擎（只读）· 选择具体引擎后可切换',
      'cap.engine.modeOne': '当前引擎：{engine} · 可切换开关',
      'cap.engine.hintAll': '只读矩阵：点击引擎名称可切到该引擎的开关视图。',
      'cap.engine.hintOne': '仅显示 {engine} 的开关。切到“全部引擎（只读）”可查看只读矩阵。',
      'cap.engine.header': '引擎',
      'cap.engine.headerState': '状态',
      'cap.engine.open': '切到 {engine} 视图',
      'cap.list.label': '能力列表',
      'cap.list.summary': '显示 {shown} / {total}',
      'cap.list.meta': '已开启 {enabled} 个引擎绑定',
      'cap.list.metaEngine': '本引擎：{controllable} 可切换 · {enabled} 已启用',
      'cap.list.metaEngineReadonly': '本引擎：只读 · {enabled} 已启用',
      'cap.list.loading': '正在加载能力目录…',
      'cap.quick.label': '快速筛选',
      'cap.quick.all': '全部 ({count})',
      'cap.quick.conflict': '仅冲突 ({count})',
      'cap.quick.changed': '已改 ({count})',
      'cap.badge.conflict': '冲突',
      'cap.badge.variants': '变体 {count}',
      'cap.badge.duplicates': '同名 {count} 处',
      'cap.badge.baseline': '基线',
      'cap.badge.overridden': '已改',
      'cap.badge.overriddenCount': '已改 {count} 处',
      'cap.badge.readonly': '只读',
      'cap.variant.title': '变体 {index}',
      'cap.variant.hash': '内容哈希',
      'cap.variant.fingerprint': '指纹',
      'cap.variant.description': '描述',
      'cap.variant.noDescription': '（没有描述）',
      'cap.variant.mcpNote': 'MCP 变体不含描述，用传输方式和指纹区分。',
      'cap.variant.bindings': '绑定',
      'cap.variant.noBindings': '没有引擎绑定记录。',
      'cap.variant.enginesTitle': '引擎状态',
      'cap.notice.conflict': '同名冲突：这些变体的内容不同，各自独立控制。请确认每个引擎要使用哪一个变体。',
      'cap.notice.merged': '合并显示：同名绑定共 {duplicates} 处，其中内容相同的已合并为 {variants} 个变体展示。',
      'cap.state.on': '已开启',
      'cap.state.off': '已关闭',
      'cap.state.unsupported': '不支持',
      'cap.state.unknown': '状态未知',
      'cap.state.pending': '保存中…',
      'cap.switch.label': '{name} 在 {engine} 上的开关',
      'cap.reason.label': '原因：{reason}',
      'cap.reason.unsupported': '该引擎不支持此能力，无法开启。',
      'cap.reason.readonly': '该能力由引擎或来源固定管理，此处不可切换。',
      'cap.reason.nativeDiscovery': '该引擎会自行发现这个原生项，当前版本无法从控制台开启或关闭它。',
      'cap.reason.unknown': '没有这个引擎的状态信息。',
      'cap.welcome.title': '选择一个能力查看各引擎状态',
      'cap.welcome.body': '左侧按名称列出技能或 MCP。选择后可以查看每个变体的绑定、基线、当前状态与改动；在具体引擎视图中切换开关，或从只读矩阵点进某个引擎。',
      'cap.empty.skills.title': '还没有可管理的技能',
      'cap.empty.skills.body': '当前目录里没有发现技能。刷新后再试。',
      'cap.empty.mcp.title': '还没有可管理的 MCP 服务',
      'cap.empty.mcp.body': '当前目录里没有发现 MCP 服务。刷新后再试。',
      'cap.empty.engine.title': '“{engine}”下没有可用的{kind}',
      'cap.empty.engine.body': '当前目录里的{kind}都不受 {engine} 支持。切回“全部引擎（只读）”可查看只读矩阵。',
      'cap.empty.engine.action': '查看全部引擎',
      'cap.empty.noMatches.title': '没有匹配的能力',
      'cap.empty.noMatches.body': '当前类型与引擎范围内，没有符合搜索或快速筛选条件的项。清除条件后再试。',
      'cap.error.title': '无法加载能力目录',
      'cap.error.notFound': '这个能力已不存在，可能已被其他窗口更新。请刷新后重试。',
      'cap.error.notControllable': '这个开关不可控或不受支持，不能在这里修改。',
      'cap.actionError': '切换失败，已保留原状态：{message}',
      'cap.toast.toggled': '已更新「{name}」在 {engine} 上的状态：{status}',
      'cap.toast.refreshed': '能力目录已刷新',
      'cap.origin.dsh': 'DeepSeek Harness',
      'cap.origin.external': '外部',
      'cap.origin.native': '原生',
      'cap.origin.builtin': '内置',
      'cap.origin.registry': '注册表',
      'cap.origin.workspace': '工作区',
      'cap.origin.user': '用户',
      'error.network': '无法连接本地 DSH 服务。请确认 DSH 仍在运行，然后重试。',
      'error.forbidden': '当前会话没有权限执行此操作。',
      'error.not_found': '技能已不存在，可能已被其他窗口删除。',
      'error.conflict': '技能库里已经有同名技能或同名目录。请换一个名称，或使用导入的“覆盖 / 自动重命名”选项。',
      'error.read_only': '只读来源的技能不能直接修改或删除，请先复制到技能库。',
      'error.too_large': '文件或技能包过大，超出支持的限制。',
      'error.unsupported_file': '不支持这个文件类型。请选择 .md、.markdown 或 .zip。',
      'error.invalid_archive': '这个 ZIP 无法导入：技能包结构或内容不符合要求。',
      'error.invalid_skill': '技能内容未通过校验，请检查名称、描述和 frontmatter。',
      'error.invalid_request': '请求内容不完整，请重试。',
      'error.method_not_allowed': '请求方式不正确。',
      'error.library_unreadable': '无法读取本地技能库目录，请检查权限。',
      'error.internal_error': '本地服务处理失败，请稍后重试。',
      'error.bad_response': '本地服务返回了无法识别的内容。',
      'error.unknown': '操作失败：{message}',
      'error.fixFields': '请修正：{details}',
      'error.field.invalid_name': '名称只能包含小写字母、数字和连字符，且不能以连字符开头或结尾。',
      'error.field.reserved_name': '这个名称是系统保留名，请换一个。',
      'error.field.missing_name': '请填写名称。',
      'error.field.missing_description': '请填写描述。',
      'error.field.conflict': '技能库中已有同名技能或同名目录。',
      'error.field.invalid_invocation': '调用开关的值无效，请填写 true 或 false。',
      'error.field.missing_frontmatter': '文件开头需要 --- 包围的 frontmatter。',
      'error.field.missing_skill_file': '目录中缺少 SKILL.md。请在源文件里补全内容并保存，或删除这个目录。',
      'error.field.symlink_not_allowed': '技能库中的符号链接不能在这里编辑；可以将其移出技能库，或删除该链接。',
      'error.field.unclosed_frontmatter': 'frontmatter 缺少结束的 ---。',
      'error.field.duplicate_key': 'frontmatter 中有重复字段。',
      'error.field.invalid_frontmatter': 'frontmatter 无法解析。',
      'error.field.too_large': '文件内容过大。',
      'error.field.invalid_raw': 'SKILL.md 未通过校验。',
      'error.field.invalid_archive': 'ZIP 结构或内容不符合要求。',
      'error.field.unknown': '此项无效。',
    };

    const en = {
      'panel.label': 'Skills',
      'page.title': 'Skills console',
      'page.subtitle': 'Save, import, export, and manage local skills. Saved skills are picked up by DSH on its next catalog refresh.',
      'action.new': 'New skill',
      'action.import': 'Import',
      'action.refresh': 'Refresh',
      'action.retry': 'Retry',
      'action.export': 'Export ZIP',
      'action.delete': 'Delete',
      'action.save': 'Save',
      'action.saving': 'Saving…',
      'action.reset': 'Reset',
      'action.cancel': 'Cancel',
      'action.close': 'Close',
      'action.done': 'Done',
      'action.copyToLibrary': 'Copy to library',
      'action.clearSearch': 'Clear search',
      'action.clearFilters': 'Clear filters',
      'action.startImport': 'Start import',
      'action.chooseFiles': 'Choose files',
      'action.removeFile': 'Remove {name}',
      'action.openSkill': 'Open skill {name}',
      'common.listSeparator': '; ',
      'filter.all': 'All',
      'filter.library': 'Library',
      'filter.external': 'Other sources',
      'filter.invalid': 'Needs repair',
      'search.placeholder': 'Search name, description, or source…',
      'search.label': 'Search skills',
      'list.summary': 'Showing {shown} of {total}',
      'list.label': 'Skills list',
      'list.loading': 'Loading skills…',
      'empty.noSkills.title': 'Your skill library is empty',
      'empty.noSkills.body': 'Create a local skill or import an existing SKILL.md / ZIP. DSH discovers it on the next catalog refresh.',
      'empty.noMatches.title': 'No matching skills',
      'empty.noMatches.body': 'Try another keyword or switch the filter.',
      'welcome.title': 'Pick a skill or create one',
      'welcome.body': 'Browse the library and read-only sources on the left. Library skills can be edited, exported, or deleted. Other sources can be viewed, exported, or copied into the library.',
      'welcome.formatTitle': 'Skill format',
      'welcome.formatBody': 'Use lowercase letters, digits, and hyphens. A local skill lives at $DSH_HOME/skills/<name>/SKILL.md; resources such as scripts and references travel with its ZIP.',
      'welcome.location': 'Local library: {path}',
      'badge.readonly': 'Read-only',
      'badge.invalid': 'Needs repair',
      'badge.shadowed': 'Shadowed',
      'badge.duplicate': 'Duplicate',
      'badge.unsaved': 'Unsaved',
      'source.library': 'Library',
      'source.workspace': 'Workspace',
      'source.user': 'User',
      'source.userAgents': 'User .agents',
      'source.bundled': 'Bundled',
      'source.custom': 'Custom folder',
      'source.runtime': 'Runtime',
      'source.other': 'Other source',
      'source.unknown': 'Unknown source',
      'detail.loading': 'Loading skill…',
      'detail.errorTitle': 'Could not load this skill',
      'editor.newTitle': 'New skill',
      'editor.copyTitle': 'Copy to library',
      'editor.from': 'Based on {name}',
      'editor.tabForm': 'Edit',
      'editor.tabRaw': 'Source',
      'editor.copiedHint': 'This is a copy from a read-only source. Saving writes it to your local library.',
      'editor.rawHint': 'The complete SKILL.md, including frontmatter. Saving validates name, description, and invocation switches.',
      'editor.formPending': 'The form has unsaved changes; Save now uses the form. Editing here makes the source take over on Save.',
      'editor.rawPending': 'The source has unsaved changes; Save now uses the source. Editing here makes the form take over on Save.',
      'editor.bothPending': 'Both tabs have unsaved changes. Saving this tab overwrites the other draft; Reset discards both.',
      'editor.draftRestored': 'Restored your last unsaved draft. Saving or resetting clears this backup.',
      'editor.backupFailed': 'Local draft backup is unavailable (storage disabled or full). Save before leaving this panel or unsaved edits may be lost.',
      'editor.formHelp': 'Markdown is supported. Frontmatter is generated on save; other frontmatter fields on an existing skill are preserved.',
      'field.name.label': 'Name',
      'field.name.required': 'Required',
      'field.name.placeholder': 'e.g. code-review',
      'field.name.help': 'Lowercase letters, digits, and hyphens only. No spaces or uppercase letters.',
      'field.description.label': 'Description',
      'field.description.placeholder': 'What the skill does and when it should be used.',
      'field.description.help': 'Models and users use this text to decide whether to invoke the skill.',
      'field.whenToUse.label': 'When to use',
      'field.whenToUse.optional': 'Optional',
      'field.whenToUse.placeholder': 'e.g. Before opening a pull request',
      'field.body.label': 'Instructions',
      'field.body.placeholder': 'Write the steps, constraints, and referenced files the model should follow after loading this skill.',
      'field.raw.label': 'SKILL.md source',
      'field.invocation.label': 'Invocation',
      'field.path.label': 'Saved to',
      'field.path.emptyName': '{dir}/<name>/SKILL.md',
      'switch.model.label': 'Model-invocable',
      'switch.model.desc': 'Off writes disable-model-invocation: true; the model catalog omits this skill.',
      'switch.user.label': 'User-invocable',
      'switch.user.desc': 'Off writes user-invocable: false; the / menu omits this skill.',
      'shortcut.save': 'Ctrl/⌘ + S to save',
      'toast.saved': 'Saved {name}',
      'toast.deleted': 'Deleted {name}',
      'toast.exported': 'Exported {file}',
      'toast.refreshed': 'List refreshed',
      'toast.cloned': 'Copied to the library as {name}',
      'confirm.delete.title': 'Delete this skill?',
      'confirm.delete.body': 'This permanently removes “{name}” and every resource file in its folder ({path}). This cannot be undone.',
      'confirm.delete.confirm': 'Delete skill',
      'confirm.delete.deleting': 'Deleting…',
      'discard.title': 'Discard unsaved changes?',
      'discard.body': 'The editor has unsaved changes. They will be lost if you continue.',
      'discard.confirm': 'Discard changes',
      'discard.keep': 'Keep editing',
      'readonly.banner': 'Read-only source: {source}. Export it, or copy the complete skill (resources and frontmatter included) to the library to edit.',
      'readonly.noBody': '(No instructions)',
      'readonly.whenToUse': 'When to use',
      'readonly.instructions': 'Instructions',
      'readonly.files': 'Files ({count})',
      'readonly.virtualHint': 'This skill comes from a runtime or registry and has no local folder; exporting synthesizes SKILL.md.',
      'shadowed.banner': 'A same-named skill from a higher-priority source ({source}) takes precedence. This copy will not be used there.',
      'duplicate.banner': 'Several library skills share this name. DSH uses only one; rename or remove the duplicates.',
      'invalid.banner': 'This skill file failed validation: {details}. DSH loads it only after it is fixed and saved.',
      'import.title': 'Import skills',
      'import.desc': 'Import Markdown with frontmatter (.md / .markdown) or a single-skill ZIP. A ZIP may contain scripts, references, assets, and other resources.',
      'import.dropTitle': 'Drop files here, or click to choose',
      'import.dropHint': 'Supports .md, .markdown, .zip · up to {size} per file',
      'import.dropActive': 'Release to add files',
      'import.filesLabel': 'Files to import ({count})',
      'import.policy.label': 'When a skill with the same name exists',
      'import.policy.skip': 'Skip',
      'import.policy.skipDesc': 'Keep the existing library version.',
      'import.policy.overwrite': 'Overwrite',
      'import.policy.overwriteDesc': 'Remove the same-named library skill, then write the import.',
      'import.policy.rename': 'Auto-rename',
      'import.policy.renameDesc': 'Save the new skill with a -2, -3… suffix and keep the original.',
      'import.err.type': 'Unsupported file type: {name}. Choose .md, .markdown, or .zip.',
      'import.err.size': 'File too large: {name} exceeds {size}.',
      'import.err.empty': 'Choose at least one file first.',
      'import.working': 'Importing {current} of {total}…',
      'import.resultsTitle': 'Import results',
      'import.status.imported': 'Imported',
      'import.status.overwritten': 'Overwritten',
      'import.status.renamed': 'Imported as {name}',
      'import.status.skipped': 'Skipped: same name or folder already exists',
      'import.status.failed': 'Failed',
      'import.doneSummary': 'Done: {written} written, {other} skipped or failed.',
      'import.completed': 'Import complete',
      'view.label': 'Console views',
      'view.library': 'Skills',
      'view.capabilities': 'Unified capabilities',
      'cap.title': 'Unified capabilities',
      'cap.subtitle': 'Manage which skills and MCP servers are enabled in each engine. Changes only store toggle policy; source files, credentials, and environment variables are never modified.',
      'cap.baseline': 'Baseline: the first read keeps each engine’s currently effective set as its baseline. Only switches you change are stored; returning a switch to its baseline value clears the override.',
      'cap.refresh': 'Refresh capabilities',
      'cap.kind.label': 'Capability kind',
      'cap.kind.skill': 'Skills',
      'cap.kind.mcp': 'MCP',
      'cap.search.placeholder': 'Search name, description, path, or binding…',
      'cap.search.label': 'Search capabilities',
      'cap.engine.label': 'Engine view',
      'cap.engine.all': 'All engines (read-only)',
      'cap.engine.modeAll': 'All engines (read-only) · Choose a specific engine to toggle',
      'cap.engine.modeOne': 'Current engine: {engine} · switches can be toggled',
      'cap.engine.hintAll': 'Read-only matrix: select an engine name to switch to its toggle view.',
      'cap.engine.hintOne': 'Showing switches for {engine} only. Choose “All engines (read-only)” for the read-only matrix.',
      'cap.engine.header': 'Engine',
      'cap.engine.headerState': 'Status',
      'cap.engine.open': 'Switch to the {engine} view',
      'cap.list.label': 'Capability list',
      'cap.list.summary': 'Showing {shown} of {total}',
      'cap.list.meta': '{enabled} engine bindings enabled',
      'cap.list.metaEngine': 'This engine: {controllable} switchable · {enabled} enabled',
      'cap.list.metaEngineReadonly': 'This engine: read-only · {enabled} enabled',
      'cap.list.loading': 'Loading capability catalog…',
      'cap.quick.label': 'Quick filters',
      'cap.quick.all': 'All ({count})',
      'cap.quick.conflict': 'Conflicts only ({count})',
      'cap.quick.changed': 'Changed ({count})',
      'cap.badge.conflict': 'Conflict',
      'cap.badge.variants': 'Variants {count}',
      'cap.badge.duplicates': '{count} same-name entries',
      'cap.badge.baseline': 'Baseline',
      'cap.badge.overridden': 'Changed',
      'cap.badge.overriddenCount': '{count} changed',
      'cap.badge.readonly': 'Read-only',
      'cap.variant.title': 'Variant {index}',
      'cap.variant.hash': 'Content hash',
      'cap.variant.fingerprint': 'Fingerprint',
      'cap.variant.description': 'Description',
      'cap.variant.noDescription': '(No description)',
      'cap.variant.mcpNote': 'MCP variants have no description; transport and fingerprint identify them.',
      'cap.variant.bindings': 'Bindings',
      'cap.variant.noBindings': 'No engine bindings recorded.',
      'cap.variant.enginesTitle': 'Engine status',
      'cap.notice.conflict': 'Same-name conflict: these variants differ in content and are controlled independently. Make sure each engine uses the variant you expect.',
      'cap.notice.merged': 'Merged display: {duplicates} same-name bindings were found; identical ones are merged into {variants} variants.',
      'cap.state.on': 'Enabled',
      'cap.state.off': 'Disabled',
      'cap.state.unsupported': 'Unsupported',
      'cap.state.unknown': 'Unknown',
      'cap.state.pending': 'Saving…',
      'cap.switch.label': 'Switch for {name} on {engine}',
      'cap.reason.label': 'Reason: {reason}',
      'cap.reason.unsupported': 'This engine does not support this capability, so it cannot be enabled.',
      'cap.reason.readonly': 'This capability is fixed by the engine or its source and cannot be toggled here.',
      'cap.reason.nativeDiscovery': 'This engine discovers this native item by itself; this version cannot turn it on or off from the console.',
      'cap.reason.unknown': 'No status is available for this engine.',
      'cap.welcome.title': 'Pick a capability to inspect engine status',
      'cap.welcome.body': 'The left list groups skills or MCP servers by name. Select one to see each variant’s bindings, baseline, current state, and changes; toggle in a specific engine view or jump to an engine from the read-only matrix.',
      'cap.empty.skills.title': 'No skills to manage yet',
      'cap.empty.skills.body': 'No skills were found in the current catalog. Refresh to check again.',
      'cap.empty.mcp.title': 'No MCP servers to manage yet',
      'cap.empty.mcp.body': 'No MCP servers were found in the current catalog. Refresh to check again.',
      'cap.empty.engine.title': 'No {kind} available for {engine}',
      'cap.empty.engine.body': 'No {kind} in the current catalog is available to {engine}. Switch back to “All engines (read-only)” for the read-only matrix.',
      'cap.empty.engine.action': 'View all engines',
      'cap.empty.noMatches.title': 'No matching capabilities',
      'cap.empty.noMatches.body': 'Nothing in this kind and engine matches the search or quick filter. Clear the filters to see everything.',
      'cap.error.title': 'Could not load capabilities',
      'cap.error.notFound': 'This capability no longer exists; it may have changed in another window. Refresh and try again.',
      'cap.error.notControllable': 'This switch is read-only or unsupported and cannot be changed here.',
      'cap.actionError': 'Toggle failed; the previous state was kept: {message}',
      'cap.toast.toggled': 'Updated “{name}” on {engine}: {status}',
      'cap.toast.refreshed': 'Capabilities refreshed',
      'cap.origin.dsh': 'DeepSeek Harness',
      'cap.origin.external': 'External',
      'cap.origin.native': 'Native',
      'cap.origin.builtin': 'Built-in',
      'cap.origin.registry': 'Registry',
      'cap.origin.workspace': 'Workspace',
      'cap.origin.user': 'User',
      'error.network': 'Could not reach the local DSH service. Make sure DSH is still running, then retry.',
      'error.forbidden': 'This session does not have permission for that action.',
      'error.not_found': 'The skill no longer exists; it may have been deleted in another window.',
      'error.conflict': 'A skill or folder with this name already exists in the library. Pick another name, or use the Overwrite / Auto-rename import option.',
      'error.read_only': 'Read-only skills cannot be changed or deleted. Copy the skill to the library first.',
      'error.too_large': 'The file or skill bundle exceeds the supported size limit.',
      'error.unsupported_file': 'This file type is not supported. Choose .md, .markdown, or .zip.',
      'error.invalid_archive': 'This ZIP cannot be imported: the skill bundle structure or contents are not valid.',
      'error.invalid_skill': 'The skill failed validation. Check its name, description, and frontmatter.',
      'error.invalid_request': 'The request was incomplete. Try again.',
      'error.method_not_allowed': 'That request method is not supported.',
      'error.library_unreadable': 'Could not read the local skill library folder. Check its permissions.',
      'error.internal_error': 'The local service could not complete that action. Try again.',
      'error.bad_response': 'The local service returned a response that could not be understood.',
      'error.unknown': 'Something went wrong: {message}',
      'error.fixFields': 'Fix: {details}',
      'error.field.invalid_name': 'Use lowercase letters, digits, and hyphens only; do not start or end with a hyphen.',
      'error.field.reserved_name': 'That name is reserved by the system. Pick another.',
      'error.field.missing_name': 'Enter a name.',
      'error.field.missing_description': 'Enter a description.',
      'error.field.conflict': 'A skill or folder with this name already exists in the library.',
      'error.field.invalid_invocation': 'An invocation switch is invalid. Use true or false.',
      'error.field.missing_frontmatter': 'The file must begin with frontmatter enclosed by ---.',
      'error.field.missing_skill_file': 'The folder has no SKILL.md. Add the full content in Source mode and save, or delete the folder.',
      'error.field.symlink_not_allowed': 'Symbolic links in the library cannot be edited here. Move the link out of the library or delete it.',
      'error.field.unclosed_frontmatter': 'The frontmatter is missing its closing ---.',
      'error.field.duplicate_key': 'The frontmatter contains a duplicate field.',
      'error.field.invalid_frontmatter': 'The frontmatter could not be parsed.',
      'error.field.too_large': 'The file content is too large.',
      'error.field.invalid_raw': 'SKILL.md failed validation.',
      'error.field.invalid_archive': 'The ZIP structure or contents are not valid.',
      'error.field.unknown': 'This field is invalid.',
    };

    const ERROR_KEYS = {
      network: 'error.network',
      forbidden: 'error.forbidden',
      not_found: 'error.not_found',
      conflict: 'error.conflict',
      read_only: 'error.read_only',
      too_large: 'error.too_large',
      unsupported_file: 'error.unsupported_file',
      invalid_archive: 'error.invalid_archive',
      invalid_skill: 'error.invalid_skill',
      invalid_request: 'error.invalid_request',
      method_not_allowed: 'error.method_not_allowed',
      library_unreadable: 'error.library_unreadable',
      internal_error: 'error.internal_error',
      bad_response: 'error.bad_response',
    };

    const FIELD_ERROR_KEYS = {
      invalid_name: 'error.field.invalid_name',
      reserved_name: 'error.field.reserved_name',
      missing_name: 'error.field.missing_name',
      missing_description: 'error.field.missing_description',
      conflict: 'error.field.conflict',
      reserved: 'error.field.conflict',
      invalid_invocation: 'error.field.invalid_invocation',
      missing_frontmatter: 'error.field.missing_frontmatter',
      missing_skill_file: 'error.field.missing_skill_file',
      symlink_not_allowed: 'error.field.symlink_not_allowed',
      unclosed_frontmatter: 'error.field.unclosed_frontmatter',
      duplicate_key: 'error.field.duplicate_key',
      invalid_frontmatter: 'error.field.invalid_frontmatter',
      too_large: 'error.field.too_large',
      invalid_raw: 'error.field.invalid_raw',
      invalid_archive: 'error.field.invalid_archive',
    };

    function tr(t, key, vars) {
      let value = t(key);
      if (vars) {
        for (const name of Object.keys(vars)) {
          value = value.split('{' + name + '}').join(String(vars[name]));
        }
      }
      return value;
    }

    function fieldErrorText(t, code) {
      return t(FIELD_ERROR_KEYS[code] || 'error.field.unknown');
    }

    function errorMessage(t, error) {
      if (!error) return t('error.internal_error');
      if (error.code === 'invalid_skill' && error.fieldErrors) {
        const details = Object.keys(error.fieldErrors).map((field) => fieldErrorText(t, error.fieldErrors[field]));
        if (details.length > 0) return tr(t, 'error.fixFields', { details: details.join(t('common.listSeparator')) });
      }
      const key = ERROR_KEYS[error.code];
      if (key) return t(key);
      return tr(t, 'error.unknown', { message: error.message || String(error) });
    }

    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
      return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    }

    function makeError(code, message, extra) {
      const error = new Error(message || code);
      error.code = code;
      if (extra) Object.assign(error, extra);
      return error;
    }

    async function apiJson(path, options) {
      const opts = Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {});
      const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
      if (opts.body !== undefined && headers['Content-Type'] === undefined) headers['Content-Type'] = 'application/json';
      opts.headers = headers;
      let response;
      try {
        response = await fetch(API_BASE + path, opts);
      } catch (cause) {
        throw makeError('network', cause && cause.message ? cause.message : 'network error');
      }
      const type = response.headers.get('content-type') || '';
      if (!type.includes('application/json')) {
        throw makeError(response.status === 401 || response.status === 403 ? 'forbidden' : 'bad_response', 'HTTP ' + response.status);
      }
      let payload;
      try {
        payload = await response.json();
      } catch (_cause) {
        throw makeError('bad_response', 'Invalid JSON response');
      }
      if (!response.ok || !payload || payload.ok === false) {
        const info = payload && payload.error ? payload.error : {};
        throw makeError(info.code || 'internal_error', info.message || ('HTTP ' + response.status), {
          fieldErrors: info.fieldErrors,
          details: info.details,
          status: response.status,
        });
      }
      return payload;
    }

    function normalizeLf(text) {
      return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    }

    function formToRaw(form) {
      const lines = ['---', 'name: ' + JSON.stringify(String(form.name || '').trim()), 'description: ' + JSON.stringify(String(form.description || '').trim())];
      const whenToUse = String(form.whenToUse || '').trim();
      if (whenToUse) lines.push('whenToUse: ' + JSON.stringify(whenToUse));
      if (form.modelInvocable === false) lines.push('disable-model-invocation: true');
      if (form.userInvocable === false) lines.push('user-invocable: false');
      lines.push('---', '');
      const body = normalizeLf(form.body || '').replace(/\s+$/, '');
      return lines.join('\n') + '\n' + body + '\n';
    }

    function uniqueCopyName(baseName, skills) {
      const taken = new Set(skills.filter((item) => item.editable).map((item) => item.name));
      let candidate = baseName + '-copy';
      let counter = 2;
      while (taken.has(candidate)) {
        candidate = baseName + '-copy-' + counter;
        counter += 1;
      }
      return candidate;
    }

    function sourceLabel(t, skill) {
      if (!skill) return t('source.unknown');
      const source = skill.source ? String(skill.source) : '';
      if (skill.editable || source === 'library') return t('source.library');
      if (source === 'project-dsh' || source === 'project-agents' || source === 'workspace' || skill.origin === 'workspace') {
        if (skill.workspace && skill.workspace.title) return skill.workspace.title;
        return t('source.workspace');
      }
      if (source === 'user-agents') return t('source.userAgents');
      if (source === 'user-dsh' || source === 'user' || skill.origin === 'user') return t('source.user');
      if (source === 'bundled' || skill.origin === 'bundled') return t('source.bundled');
      if (source === 'custom') return t('source.custom');
      if (source === 'runtime') return t('source.runtime');
      if (source === 'builtin') return t('source.bundled');
      return source || t('source.other');
    }

    function classNames() {
      const out = [];
      for (let i = 0; i < arguments.length; i += 1) {
        const value = arguments[i];
        if (value) out.push(value);
      }
      return out.join(' ');
    }

    // ---------- Icons ----------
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

    // ---------- Small primitives ----------
    function Button(props) {
      const variant = props.variant || 'secondary';
      const size = props.size === 'sm' ? 'sm' : 'md';
      const rest = Object.assign({}, props);
      delete rest.variant;
      delete rest.size;
      delete rest.className;
      delete rest.children;
      return h(
        'button',
        Object.assign({ type: 'button', className: classNames('skc-btn', 'skc-btn--' + variant, size === 'sm' && 'skc-btn--sm', props.className) }, rest),
        props.children,
      );
    }

    function IconButton(props) {
      const rest = Object.assign({}, props);
      delete rest.icon;
      delete rest.label;
      delete rest.variant;
      delete rest.className;
      delete rest.children;
      return h(
        'button',
        Object.assign({ type: 'button', className: classNames('skc-iconbtn', props.variant && 'skc-iconbtn--' + props.variant, props.className), 'aria-label': props.label, title: props.label }, rest),
        props.children || h(Icon, { name: props.icon, size: 16 }),
      );
    }

    function Badge(props) {
      return h('span', { className: classNames('skc-badge', props.tone && 'skc-badge--' + props.tone, props.className), title: props.title }, props.children);
    }

    function Notice(props) {
      const tone = props.tone || 'info';
      const icon = tone === 'error' ? 'alert' : tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'info';
      return h(
        'div',
        { className: classNames('skc-notice', 'skc-notice--' + tone), role: tone === 'error' ? 'alert' : undefined },
        h('span', { className: 'skc-noticeIcon' }, h(Icon, { name: icon, size: 15 })),
        h('div', { className: 'skc-noticeBody' }, props.children),
      );
    }

    let skcModalReturnFocus = null;

    function Modal(props) {
      const titleId = 'skc-modal-title';
      const dialogRef = useRef(null);
      const closeRef = useRef(props.onClose);
      const busyRef = useRef(Boolean(props.busy));
      closeRef.current = props.onClose;
      busyRef.current = Boolean(props.busy);
      useEffect(() => {
        // Capture the trigger before the page marks its content inert, which can
        // move focus to body before this passive effect runs.
        const captured = skcModalReturnFocus;
        const previous = captured && captured.isConnected ? captured : document.activeElement;
        skcModalReturnFocus = null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const root = dialogRef.current;
        const focusable = () => {
          if (!root) return [];
          return Array.from(root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null || el === document.activeElement);
        };
        if (root) {
          const initial = root.querySelector('[data-autofocus]') || focusable()[0] || root;
          if (initial && typeof initial.focus === 'function') initial.focus();
        }
        const onKey = (event) => {
          if (event.key === 'Escape') {
            if (!busyRef.current) {
              event.preventDefault();
              event.stopPropagation();
              closeRef.current && closeRef.current();
            }
            return;
          }
          if (event.key === 'Tab') {
            const list = focusable();
            if (list.length === 0) {
              event.preventDefault();
              return;
            }
            const index = list.indexOf(document.activeElement);
            const inside = Boolean(root && root.contains(document.activeElement));
            if (!inside || index === -1) {
              event.preventDefault();
              (event.shiftKey ? list[list.length - 1] : list[0]).focus();
            } else if (event.shiftKey) {
              if (index <= 0) {
                event.preventDefault();
                list[list.length - 1].focus();
              }
            } else if (index === list.length - 1) {
              event.preventDefault();
              list[0].focus();
            }
          }
        };
        document.addEventListener('keydown', onKey, true);
        return () => {
          document.removeEventListener('keydown', onKey, true);
          document.body.style.overflow = previousOverflow;
          if (previous && previous.isConnected && typeof previous.focus === 'function') {
            try { previous.focus(); } catch (_error) { /* focus restoration is best-effort */ }
          }
        };
      }, []);
      const maskClick = () => {
        if (!busyRef.current) closeRef.current && closeRef.current();
      };
      return h(
        'div',
        { className: 'skc-modalRoot', 'data-skills-modal': 'true' },
        h('div', { className: 'skc-modalMask', onClick: maskClick, 'aria-hidden': true }),
        h(
          'div',
          { className: classNames('skc-modal', props.wide && 'skc-modal--wide'), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabIndex: -1, ref: dialogRef },
          h(
            'div',
            { className: 'skc-modalHead' },
            h(
              'div',
              { className: 'skc-modalHeadText' },
              h('h2', { className: 'skc-modalTitle', id: titleId }, props.title),
              props.description ? h('p', { className: 'skc-modalDesc' }, props.description) : null,
            ),
            h(IconButton, { icon: 'close', label: props.closeLabel, onClick: maskClick, disabled: Boolean(props.busy), variant: 'ghost' }),
          ),
          h('div', { className: 'skc-modalContent' }, props.children),
          props.footer ? h('div', { className: 'skc-modalFoot' }, props.footer) : null,
        ),
      );
    }

    // ---------- Styles ----------
    const CSS_TEXT = `
.skc-page, .skc-page *, .skc-page *::before, .skc-page *::after { box-sizing: border-box; }
.skc-page { height: 100%; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 20px; }
.skc-srOnly { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.skc-shell { width: 100%; max-width: 1180px; margin: 0 auto; padding: calc(var(--dsh-frame-top-clearance, 0px) + 26px) clamp(20px, 4vw, 44px) 52px; }
.skc-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.skc-headText { min-width: 0; flex: 1 1 360px; }
.skc-title { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.01em; color: var(--dsw-alias-label-primary); }
.skc-subtitle { margin: 5px 0 0; max-width: 680px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.skc-headActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 0 0 auto; }
.skc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 13px; border: 1px solid transparent; border-radius: var(--dsw-radius-md, 10px); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 500; line-height: 18px; white-space: nowrap; cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, opacity 120ms ease; }
.skc-btn--sm { height: 28px; padding: 0 10px; border-radius: var(--dsw-radius-sm, 7px); font-size: 12px; }
.skc-btn:focus-visible, .skc-iconbtn:focus-visible, .skc-tab:focus-visible, .skc-itemBtn:focus-visible, .skc-switch:focus-visible, .skc-clearSearch:focus-visible, .skc-fileRemove:focus-visible, .skc-inlineLink:focus-visible, .skc-drop:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
.skc-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.skc-btn--primary { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary)); color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-layer-1)); }
.skc-btn--secondary { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l3); color: var(--dsw-alias-label-primary); }
.skc-btn--ghost { color: var(--dsw-alias-label-secondary); }
.skc-btn--danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, transparent); background: transparent; }
.skc-btn--dangerSolid { background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary-foreground); }
@media (hover: hover) {
  .skc-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary)); }
  .skc-btn--secondary:hover:not(:disabled), .skc-btn--ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-module-platform)); }
  .skc-btn--danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent)); }
  .skc-btn--dangerSolid:hover:not(:disabled) { filter: brightness(0.94); }
}
.skc-iconbtn { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; padding: 0; border: 1px solid transparent; border-radius: var(--dsw-radius-sm, 8px); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; transition: background-color 120ms ease, color 120ms ease; }
.skc-iconbtn--ghost { border-color: transparent; }
.skc-iconbtn:disabled { opacity: 0.42; cursor: not-allowed; }
@media (hover: hover) { .skc-iconbtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-module-platform)); color: var(--dsw-alias-label-primary); } }
.skc-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 22px 0 14px; }
.skc-tabs { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-1)); }
.skc-tab { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border: 0; border-radius: var(--dsw-radius-sm, 7px); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 500; white-space: nowrap; cursor: pointer; transition: background-color 120ms ease, color 120ms ease; }
.skc-tab[aria-pressed="true"] { background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); box-shadow: 0 0 0 0.5px var(--dsw-alias-border-l2); }
@media (hover: hover) { .skc-tab:hover { color: var(--dsw-alias-label-primary); } .skc-tab[aria-pressed="true"]:hover { background: var(--dsw-alias-bg-base); } }
.skc-tabCount { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 10%, transparent); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 500; line-height: 16px; }
.skc-tab[aria-pressed="true"] .skc-tabCount { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 12%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-tab--danger .skc-tabCount { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--dsw-alias-state-error-primary); }
.skc-search { position: relative; flex: 1 1 230px; max-width: 310px; min-width: 180px; }
.skc-searchIcon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); display: inline-flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.skc-searchInput { width: 100%; height: 36px; padding: 0 32px 0 32px; border: 1px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; outline: none; transition: border-color 120ms ease, box-shadow 120ms ease; }
.skc-searchInput::placeholder, .skc-input::placeholder, .skc-textarea::placeholder { color: var(--dsw-alias-label-tertiary); opacity: 0.9; }
.skc-searchInput:focus, .skc-input:focus, .skc-textarea:focus { border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 14%, transparent); }
.skc-clearSearch { position: absolute; right: 5px; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm, 6px); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
@media (hover: hover) { .skc-clearSearch:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
.skc-grid { display: grid; grid-template-columns: minmax(276px, 330px) minmax(0, 1fr); gap: 16px; align-items: start; }
.skc-listPanel { display: flex; flex-direction: column; min-height: 420px; max-height: calc(100vh - 190px); overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-panel, 14px); background: var(--dsw-alias-bg-layer-1); position: sticky; top: calc(var(--dsh-frame-top-clearance, 0px) + 12px); }
.skc-listHead { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex: none; padding: 12px 14px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.skc-list { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-height: 0; margin: 0; padding: 6px; overflow-y: auto; list-style: none; }
.skc-list > li { flex: none; }
.skc-itemBtn { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 10px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; transition: background-color 110ms ease, border-color 110ms ease; }
.skc-itemBtn[aria-current="true"] { background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); border-color: var(--dsw-alias-border-l2); }
@media (hover: hover) { .skc-itemBtn:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-module-platform)); } .skc-itemBtn[aria-current="true"]:hover { background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); } }
.skc-itemIcon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 32px; height: 32px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); }
.skc-itemIcon--library { border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 12%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-itemIcon--invalid { border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); }
.skc-itemMain { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 auto; }
.skc-itemTop { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.skc-itemName { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 19px; }
.skc-itemDesc { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.skc-itemDesc--empty { color: var(--dsw-alias-label-tertiary); font-style: italic; }
.skc-itemMeta { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; }
.skc-itemMetaText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skc-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
.skc-badge { display: inline-flex; align-items: center; max-width: 150px; padding: 1px 7px; border-radius: 999px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); font-size: 11px; font-weight: 500; line-height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skc-badge--accent { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 12%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-badge--success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color: var(--dsw-alias-state-success-primary); }
.skc-badge--warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.skc-badge--danger { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); color: var(--dsw-alias-state-error-primary); }
.skc-badge--quiet { background: transparent; color: var(--dsw-alias-label-tertiary); padding-left: 2px; padding-right: 2px; }
.skc-listEmpty { padding: 34px 20px; text-align: center; color: var(--dsw-alias-label-secondary); }
.skc-listEmptyIcon { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; margin-bottom: 10px; border-radius: 12px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-tertiary); }
.skc-listEmptyTitle { margin: 0 0 4px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; }
.skc-listEmptyBody { margin: 0; font-size: 12px; line-height: 18px; }
.skc-skeletonList { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.skc-skeleton { border-radius: 8px; background: var(--dsw-alias-bg-skeleton, var(--dsw-alias-bg-module-platform)); animation: skcPulse 1.4s ease-in-out infinite; }
.skc-skeleton--row { height: 62px; border-radius: 10px; }
.skc-skeleton--title { width: 42%; height: 22px; }
.skc-skeleton--line { width: 100%; height: 12px; }
.skc-skeleton--short { width: 65%; }
.skc-skeleton--block { width: 100%; height: 150px; border-radius: 10px; }
.skc-skeletonPanel { display: flex; flex-direction: column; gap: 14px; padding: 24px; }
@keyframes skcPulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
@keyframes skcSpin { to { transform: rotate(360deg); } }
@keyframes skcToastIn { from { opacity: 0; transform: translate(-50%, 8px); } to { opacity: 1; transform: translate(-50%, 0); } }
.skc-spinner { display: inline-block; width: 14px; height: 14px; flex: none; border: 2px solid color-mix(in srgb, currentColor 28%, transparent); border-top-color: currentColor; border-radius: 50%; animation: skcSpin 700ms linear infinite; }
.skc-detailPanel { display: flex; flex-direction: column; min-width: 0; min-height: 480px; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-panel, 14px); background: var(--dsw-alias-bg-layer-1); }
.skc-detailBody { display: flex; flex-direction: column; gap: 16px; padding: 22px 24px 24px; min-width: 0; }
.skc-detailHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 16px; flex-wrap: wrap; }
.skc-detailTitleGroup { min-width: 0; flex: 1 1 220px; }
.skc-detailName { margin: 0; color: var(--dsw-alias-label-primary); font-size: 18px; font-weight: 600; line-height: 26px; overflow-wrap: anywhere; }
.skc-detailBadges { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 6px; }
.skc-detailActions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; flex: 0 0 auto; }
.skc-path { display: flex; align-items: flex-start; gap: 6px; min-width: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.skc-pathIcon { flex: none; margin-top: 2px; }
.skc-mono { font-family: var(--dsh-code-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; word-break: break-word; }
.skc-detailText { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 21px; overflow-wrap: anywhere; }
.skc-notice { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 19px; overflow-wrap: anywhere; }
.skc-noticeIcon { display: inline-flex; flex: none; margin-top: 2px; color: var(--dsw-alias-label-tertiary); }
.skc-noticeBody { min-width: 0; flex: 1 1 auto; }
.skc-notice--warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, transparent); }
.skc-notice--warn .skc-noticeIcon { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.skc-notice--error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); color: var(--dsw-alias-label-primary); }
.skc-notice--error .skc-noticeIcon { color: var(--dsw-alias-state-error-primary); }
.skc-notice--success { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 25%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, transparent); }
.skc-notice--success .skc-noticeIcon { color: var(--dsw-alias-state-success-primary); }
.skc-inlineLink { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.skc-form { display: flex; flex-direction: column; gap: 15px; min-width: 0; }
.skc-field { display: flex; flex-direction: column; min-width: 0; }
.skc-fieldHead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.skc-label { color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 18px; }
.skc-labelAux { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; font-weight: 400; }
.skc-input, .skc-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; outline: none; transition: border-color 120ms ease, box-shadow 120ms ease; }
.skc-input { height: 36px; padding: 0 11px; }
.skc-textarea { display: block; padding: 9px 11px; resize: vertical; }
.skc-textarea--body { min-height: 290px; font-family: var(--dsh-code-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12.5px; line-height: 1.65; }
.skc-textarea--raw { min-height: 440px; font-family: var(--dsh-code-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12.5px; line-height: 1.65; white-space: pre; overflow: auto; tab-size: 2; }
.skc-input[aria-invalid="true"], .skc-textarea[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary); }
.skc-help { margin: 5px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.skc-fieldError { display: flex; align-items: flex-start; gap: 5px; margin: 5px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }
.skc-switches { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.skc-switchCard { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); cursor: pointer; }
.skc-switchText { min-width: 0; }
.skc-switchTitle { display: block; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 18px; }
.skc-switchDesc { display: block; margin-top: 3px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.skc-switch { position: relative; flex: none; width: 36px; height: 20px; margin-top: 1px; padding: 2px; border: 0; border-radius: 999px; background: var(--dsw-alias-border-l3); cursor: pointer; transition: background-color 120ms ease; }
.skc-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); }
.skc-switchThumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-switch-thumb, var(--dsw-alias-bg-layer-1)); transition: transform 120ms ease, background-color 120ms ease; }
.skc-switch[aria-checked="true"] .skc-switchThumb { background: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-layer-1)); transform: translateX(16px); }
@media (prefers-reduced-motion: reduce) { .skc-switch, .skc-switchThumb, .skc-btn, .skc-itemBtn { transition: none; } }
.skc-editorFoot { display: flex; align-items: center; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap; margin-top: 2px; padding-top: 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.skc-editorFootInfo { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; min-width: 0; }
.skc-editorFootActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.skc-tabs--editor { align-self: flex-start; }
.skc-tabs--editor .skc-tab { height: 28px; }
.skc-readonlyBody { display: flex; flex-direction: column; gap: 16px; }
.skc-prose { margin: 0; padding: 14px 15px; max-height: 470px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: var(--dsh-code-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 12.5px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; }
.skc-prose--plain { font-family: inherit; font-size: 13px; line-height: 21px; white-space: pre-wrap; }
.skc-sectionLabel { margin: 0 0 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; line-height: 18px; }
.skc-files { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.skc-fileChip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 3px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 17px; }
.skc-fileChipText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skc-fileChipSize { flex: none; color: var(--dsw-alias-label-tertiary); }
.skc-welcome { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; min-height: 480px; padding: 40px 26px; text-align: center; }
.skc-welcomeArt { display: inline-flex; align-items: center; justify-content: center; width: 60px; height: 60px; margin-bottom: 4px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 18px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 11%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-welcomeTitle { margin: 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; line-height: 24px; }
.skc-welcomeBody { margin: 0; max-width: 450px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 21px; }
.skc-welcomeActions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 8px; }
.skc-welcomeFormat { width: 100%; max-width: 530px; margin-top: 16px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); text-align: left; }
.skc-welcomeFormatTitle { margin: 0 0 3px; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; }
.skc-welcomeFormatBody { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 19px; overflow-wrap: anywhere; }
.skc-welcomeLocation { margin-top: 11px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 17px; overflow-wrap: anywhere; }
.skc-loadError { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 48px 24px; text-align: center; }
.skc-loadErrorIcon { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 14px; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--dsw-alias-state-error-primary); }
.skc-loadErrorTitle { margin: 0; font-size: 15px; font-weight: 600; }
.skc-loadErrorBody { margin: 0; max-width: 460px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.skc-toast { position: fixed; left: 50%; bottom: 26px; z-index: 1200; display: flex; align-items: center; gap: 8px; max-width: min(560px, calc(100vw - 32px)); padding: 10px 14px; border-radius: 10px; background: var(--dsw-alias-toast-bg); color: var(--dsw-alias-toast-label); box-shadow: var(--dsw-elevation-prominent, none); font-size: 13px; line-height: 19px; animation: skcToastIn 160ms ease-out; }
.skc-toastIcon { display: inline-flex; flex: none; }
.skc-toast--error .skc-toastIcon { color: var(--dsw-alias-state-error-secondary, var(--dsw-alias-toast-label)); }
.skc-modalRoot { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 20px; }
.skc-modalMask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1, color-mix(in srgb, var(--dsw-alias-label-primary) 26%, transparent)); }
.skc-modal { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 15px; width: min(430px, 100%); max-height: 100%; overflow: auto; padding: 20px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-panel, 14px); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); box-shadow: var(--dsw-elevation-prominent, none); }
.skc-modal--wide { width: min(570px, 100%); }
.skc-modal:focus { outline: none; }
.skc-modalHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.skc-modalHeadText { min-width: 0; }
.skc-modalTitle { margin: 0; color: var(--dsw-alias-label-primary); font-size: 16px; font-weight: 600; line-height: 24px; }
.skc-modalDesc { margin: 5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.skc-modalContent { display: flex; flex-direction: column; gap: 13px; min-width: 0; }
.skc-modalFoot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.skc-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 22px 16px; border: 1px dashed var(--dsw-alias-border-l4); border-radius: 12px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); text-align: center; cursor: pointer; transition: border-color 120ms ease, background-color 120ms ease; }
.skc-drop--active { border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 7%, var(--dsw-alias-bg-base)); }
.skc-dropIcon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; margin-bottom: 2px; border-radius: 10px; background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-secondary); }
.skc-dropTitle { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 500; line-height: 19px; }
.skc-dropHint { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.skc-importSectionTitle { margin: 3px 0 0; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 18px; }
.skc-fileList { display: flex; flex-direction: column; gap: 5px; margin: 0; padding: 0; list-style: none; }
.skc-fileRow { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.skc-fileIcon { flex: none; color: var(--dsw-alias-label-tertiary); }
.skc-fileName { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-size: 12px; }
.skc-fileSize { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.skc-fileRemove { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm, 6px); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
@media (hover: hover) { .skc-fileRemove:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); } }
.skc-policy { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.skc-policyCard { display: flex; align-items: flex-start; gap: 7px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); cursor: pointer; }
.skc-policyCard--active { border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 6%, var(--dsw-alias-bg-base)); }
.skc-policyRadio { flex: none; width: 14px; height: 14px; margin: 2px 0 0; accent-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-policyText { min-width: 0; }
.skc-policyTitle { display: block; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 17px; }
.skc-policyDesc { display: block; margin-top: 2px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow-wrap: anywhere; }
.skc-results { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.skc-resultRow { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.skc-resultIcon { display: inline-flex; flex: none; margin-top: 2px; }
.skc-resultIcon--ok { color: var(--dsw-alias-state-success-primary); }
.skc-resultIcon--warn { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.skc-resultIcon--error { color: var(--dsw-alias-state-error-primary); }
.skc-resultMain { flex: 1 1 auto; min-width: 0; }
.skc-resultName { display: block; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 18px; }
.skc-resultText { display: block; margin-top: 1px; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.skc-actionsRow { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.skc-loadingPage { display: grid; grid-template-columns: minmax(276px, 330px) minmax(0, 1fr); gap: 16px; margin-top: 22px; }
.skc-srStatus { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 900px) {
  .skc-grid, .skc-loadingPage { grid-template-columns: minmax(0, 1fr); }
  .skc-listPanel { position: static; max-height: 300px; min-height: 180px; }
  .skc-welcome { min-height: 300px; }
  .skc-detailPanel { min-height: 320px; }
}
@media (max-width: 640px) {
  .skc-shell { padding-top: calc(var(--dsh-frame-top-clearance, 0px) + 20px); padding-left: 16px; padding-right: 16px; }
  .skc-switches, .skc-policy { grid-template-columns: minmax(0, 1fr); }
  .skc-detailBody { padding: 18px 16px 20px; }
  .skc-search { max-width: none; flex-basis: 100%; }
  .skc-tabs { width: 100%; justify-content: flex-start; }
  .skc-tab { padding-left: 8px; padding-right: 8px; }
  .skc-modalRoot { padding-left: 12px; padding-right: 12px; }
  .skc-modal { padding: 16px; }
  .skc-textarea--raw { min-height: 360px; }
  .skc-textarea--body { min-height: 230px; }
}
@media (pointer: coarse) {
  .skc-searchInput, .skc-input, .skc-textarea { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .skc-skeleton, .skc-spinner, .skc-toast { animation: none; }
}
.skc-viewNav { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
.skc-view[hidden] { display: none; }
.skc-capBody { display: flex; flex-direction: column; gap: 12px; min-width: 0; margin-top: 16px; }
.skc-capBody .skc-toolbar { margin: 0; }
.skc-capBody .skc-loadingPage { margin-top: 0; }
.skc-capFilters { display: flex; flex: 1 1 360px; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px 10px; min-width: 0; }
.skc-capFilters .skc-search { flex: 1 1 190px; max-width: 280px; }
.skc-enginePick { display: inline-flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; max-width: 100%; }
.skc-enginePickLabel { flex: none; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; white-space: nowrap; }
.skc-select { height: 36px; min-width: 120px; max-width: 220px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; outline: none; cursor: pointer; transition: border-color 120ms ease, box-shadow 120ms ease; }
.skc-select:focus-visible { border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 14%, transparent); }
.skc-select:disabled { opacity: 0.5; cursor: not-allowed; }
.skc-itemIcon--cap { border-color: transparent; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 11%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-capMuted { color: var(--dsw-alias-label-tertiary); font-style: italic; }
.skc-capNotices { display: flex; flex-direction: column; gap: 8px; }
.skc-capVariants { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.skc-variant { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 14px 15px 15px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-base); }
.skc-variantHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.skc-variantTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.skc-variantTitle { margin: 0; color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 600; line-height: 21px; }
.skc-variantHash { color: var(--dsw-alias-label-tertiary); }
.skc-variantHead .skc-detailBadges { margin-top: 0; justify-content: flex-end; }
.skc-capSection { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.skc-capSection > .skc-sectionLabel { margin: 0; }
.skc-bindingList { display: flex; flex-direction: column; gap: 5px; margin: 0; padding: 0; list-style: none; }
.skc-bindingItem { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; min-width: 0; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.skc-bindingPath { flex: 1 1 180px; min-width: 0; color: var(--dsw-alias-label-secondary); }
.skc-capHint { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.skc-capMatrixWrap { max-width: 100%; overflow-x: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.skc-capMatrix { width: 100%; min-width: 320px; border-collapse: collapse; }
.skc-capMatrix th { padding: 7px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-tertiary); font-size: 11px; font-weight: 500; line-height: 16px; text-align: left; white-space: nowrap; }
.skc-capMatrix td { padding: 8px 10px; border-top: 1px solid var(--dsw-alias-border-l1); vertical-align: top; text-align: left; }
.skc-capMatrix tbody tr:first-child td { border-top: 0; }
.skc-engineLink { display: inline-flex; align-items: center; gap: 3px; max-width: 100%; padding: 2px 4px 2px 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); font: inherit; font-size: 12px; font-weight: 500; line-height: 18px; text-align: left; cursor: pointer; }
.skc-engineLink > span { min-width: 0; overflow-wrap: anywhere; }
.skc-engineLink:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset: 2px; }
@media (hover: hover) { .skc-engineLink:hover { text-decoration: underline; text-underline-offset: 2px; } }
.skc-matrixState { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 5px; }
.skc-cellNote { margin: 3px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 17px; overflow-wrap: anywhere; }
.skc-cellReason { color: var(--dsw-alias-label-secondary); }
.skc-engineRow { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.skc-engineMain { flex: 1 1 220px; min-width: 0; }
.skc-engineTitleRow { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px; min-width: 0; }
.skc-engineName { color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; line-height: 19px; overflow-wrap: anywhere; }
.skc-engineControl { display: inline-flex; align-items: center; gap: 7px; flex: none; min-height: 24px; }
.skc-switch:disabled { opacity: 0.5; cursor: not-allowed; }
.skc-capSubbar { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; min-width: 0; }
.skc-quickTabs { background: transparent; }
.skc-engineModeNote { display: inline-flex; align-items: center; gap: 5px; margin: 0; padding: 3px 9px; border-radius: 999px; font-size: 12px; line-height: 18px; font-weight: 500; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 10%, transparent); color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.skc-engineModeNote[data-skc-engine-mode="readonly"] { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); }
.skc-detailName:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); outline-offset: 2px; border-radius: 4px; }
.skc-engineRow[aria-busy="true"] { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 35%, var(--dsw-alias-border-l2)); }
@media (max-width: 640px) {
  .skc-capFilters { flex-basis: 100%; justify-content: flex-start; }
  .skc-capFilters .skc-search { flex-basis: 100%; max-width: none; }
  .skc-enginePick { flex: 1 1 100%; }
  .skc-select { flex: 1 1 auto; width: 100%; max-width: none; min-width: 0; }
  .skc-variantHead .skc-detailBadges { justify-content: flex-start; }
  .skc-engineControl { margin-left: auto; }
}
@media (pointer: coarse) {
  .skc-select { font-size: 16px; }
}
`;

    // ---------- Confirmation dialog ----------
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
          description: props.description || null,
          onClose: props.onClose,
          closeLabel: t('action.close'),
          busy,
          footer,
        },
        props.error ? h(Notice, { tone: 'error' }, errorMessage(t, props.error)) : null,
        h('p', { className: 'skc-detailText' }, props.children),
      );
    }

    // ---------- Import dialog ----------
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
      const [fileError, setFileError] = useState(null);
      const [busy, setBusy] = useState(false);
      const [progress, setProgress] = useState(null);
      const [results, setResults] = useState(null);
      const [dragOver, setDragOver] = useState(false);
      const inputRef = useRef(null);
      const seqRef = useRef(0);
      const mountedRef = useRef(true);
      useEffect(() => () => { mountedRef.current = false; }, []);
      useEffect(() => {
        if (!results) return;
        const target = document.querySelector('[data-skills-modal="true"] [data-autofocus]');
        if (target && typeof target.focus === 'function') target.focus();
      }, [results]);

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
        setFiles((previous) => previous.filter((item) => item.key !== key));
        setFileError(null);
      };

      const runImport = async () => {
        if (busy) return;
        if (files.length === 0) {
          setFileError(t('import.err.empty'));
          return;
        }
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
                body: JSON.stringify({ fileName: entry.file.name, dataBase64, mode: policy }),
              });
              const result = data.result || {};
              collected.push(Object.assign({ key: entry.key, fileName: entry.file.name }, result));
              if (result.status !== 'skipped' && result.id) writes.push(result);
            } catch (error) {
              collected.push({ key: entry.key, fileName: entry.file.name, status: 'failed', message: errorMessage(t, error) });
            }
          }
        } finally {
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
        ? [h(Button, { key: 'done', variant: 'primary', onClick: props.onClose, 'data-autofocus': true }, t('action.done'))]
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
            h(
              'div',
              {
                key: 'drop',
                className: classNames('skc-drop', dragOver && 'skc-drop--active'),
                role: 'button',
                tabIndex: busy ? -1 : 0,
                'aria-label': t('action.chooseFiles'),
                'aria-disabled': busy ? 'true' : undefined,
                'data-autofocus': true,
                onClick: (event) => {
                  if (busy || event.target === inputRef.current) return;
                  inputRef.current && inputRef.current.click();
                },
                onKeyDown: (event) => {
                  if (busy) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    inputRef.current && inputRef.current.click();
                  }
                },
                onDragOver: (event) => { event.preventDefault(); if (!busy) setDragOver(true); },
                onDragLeave: () => { setDragOver(false); },
                onDrop: (event) => { event.preventDefault(); setDragOver(false); if (!busy) addFiles(event.dataTransfer && event.dataTransfer.files); },
              },
              h('span', { className: 'skc-dropIcon' }, h(Icon, { name: 'upload', size: 17 })),
              h('span', { className: 'skc-dropTitle' }, dragOver ? t('import.dropActive') : t('import.dropTitle')),
              h('span', { className: 'skc-dropHint' }, tr(t, 'import.dropHint', { size: formatBytes(MAX_IMPORT_BYTES) })),
              h('input', {
                ref: inputRef,
                className: 'skc-srOnly',
                type: 'file',
                accept: '.md,.markdown,.zip',
                multiple: true,
                tabIndex: -1,
                disabled: busy,
                onChange: (event) => { addFiles(event.target.files); event.target.value = ''; },
              }),
            ),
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
                      h('span', { className: 'skc-fileName', title: item.file.name }, item.file.name),
                      h('span', { className: 'skc-fileSize' }, formatBytes(item.file.size)),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'skc-fileRemove',
                          'aria-label': tr(t, 'action.removeFile', { name: item.file.name }),
                          title: tr(t, 'action.removeFile', { name: item.file.name }),
                          disabled: busy,
                          onClick: () => removeFile(item.key),
                        },
                        h(Icon, { name: 'close', size: 13 }),
                      ),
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
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '7px' } },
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

    // ---------- Read-only skill view ----------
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
              { className: 'skc-path', title: detail.path },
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
                  { key: file.path, className: 'skc-fileChip', title: file.path },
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

    // ---------- Skill editor (new, copy, or library skill) ----------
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
          if (JSON.stringify(restoredForm) === JSON.stringify(initialForm) && restoredRaw === initialRaw) return null;
          return { form: restoredForm, raw: restoredRaw, mode: restoredMode };
        } catch (_error) {
          return null;
        }
      }, []);
      const [form, setForm] = useState(storedDraft ? storedDraft.form : initialForm);
      const [raw, setRaw] = useState(storedDraft ? storedDraft.raw : initialRaw);
      const [mode, setMode] = useState(storedDraft ? storedDraft.mode : initialMode);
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
      const anyDirty = formDirty || rawDirty;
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
          window.localStorage.setItem(draftStorageKey, JSON.stringify({ form, raw, mode, baseUpdatedAt, savedAt: Date.now() }));
          setBackupFailed((previous) => previous ? false : previous);
        } catch (_error) {
          // Storage may be unavailable or full; editing and explicit saves still work.
          setBackupFailed(Boolean(anyDirty));
        }
      }, [draftStorageKey, anyDirty, form, raw, mode, baseUpdatedAt]);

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
      if (detail && detail.editable) {
        if (detail.kind === 'flat') {
          previewPath = detail.path && form.name.trim() === detail.name ? detail.path : joinPath(props.libraryDir || '', (form.name.trim() || '<name>') + '.md');
        } else {
          previewPath = detail.path || joinPath(props.libraryDir || '', (form.name.trim() || '<name>') + '/SKILL.md');
        }
      } else {
        previewPath = joinPath(props.libraryDir || '', (form.name.trim() || '<name>') + '/SKILL.md');
      }

      const heading = detail ? detail.name : (props.sourceName ? t('editor.copyTitle') : (form.name.trim() || t('editor.newTitle')));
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
              h(Badge, { tone: 'accent' }, t('source.library')),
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
              { variant: 'danger', onClick: props.onDelete, disabled: saving },
              h(Icon, { name: 'trash', size: 14 }),
              t('action.delete'),
            ) : null,
          ),
        ),
        h(
          'div',
          { className: 'skc-path', title: previewPath },
          h('span', { className: 'skc-pathIcon' }, h(Icon, { name: 'folder', size: 13 })),
          h('span', null, t('field.path.label')),
          h('span', { className: 'skc-mono' }, previewPath),
        ),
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

    // ---------- Capability catalog helpers ----------
    const CAP_REASON_KEYS = {
      unsupported: 'cap.reason.unsupported',
      not_controllable: 'cap.reason.readonly',
      'native-discovery': 'cap.reason.nativeDiscovery',
    };

    const CAP_ORIGIN_KEYS = {
      dsh: 'cap.origin.dsh',
      external: 'cap.origin.external',
      native: 'cap.origin.native',
      builtin: 'cap.origin.builtin',
      bundled: 'cap.origin.builtin',
      registry: 'cap.origin.registry',
      workspace: 'cap.origin.workspace',
      project: 'cap.origin.workspace',
      user: 'cap.origin.user',
    };

    const EMPTY_PENDING = {};

    function capabilityCellKey(kind, variantId, engine) {
      return [kind === 'mcp' ? 'mcp' : 'skill', String(variantId == null ? '' : variantId), String(engine == null ? '' : engine)].join('|');
    }

    function capabilityDomId(value) {
      return String(value == null ? '' : value).replace(/[^A-Za-z0-9_-]+/g, '-');
    }

    // Only these four keys ever leave the client for the toggle route.
    function buildToggleRequest(kind, variantId, engine, enabled) {
      return {
        kind: kind === 'mcp' ? 'mcp' : 'skill',
        variantId: String(variantId == null ? '' : variantId),
        engine: String(engine == null ? '' : engine),
        enabled: Boolean(enabled),
      };
    }

    function capabilityCellTogglable(cell) {
      return Boolean(cell && cell.supported === true && cell.controllable === true);
    }

    function capabilityCellOverridden(cell) {
      if (!cell) return false;
      if (typeof cell.overridden === 'boolean') return cell.overridden;
      return typeof cell.baseline === 'boolean' && typeof cell.enabled === 'boolean' && cell.baseline !== cell.enabled;
    }

    function capabilityCellReason(t, cell) {
      if (!cell) return t('cap.reason.unknown');
      if (capabilityCellTogglable(cell)) return '';
      const code = typeof cell.reason === 'string' ? cell.reason : '';
      if (code && CAP_REASON_KEYS[code]) return t(CAP_REASON_KEYS[code]);
      if (code) return code;
      return cell.supported === true ? t('cap.reason.readonly') : t('cap.reason.unsupported');
    }

    function capabilityCellState(t, cell) {
      if (!cell) return t('cap.state.unknown');
      if (cell.supported !== true) return t('cap.state.unsupported');
      return cell.enabled === true ? t('cap.state.on') : t('cap.state.off');
    }

    function capabilityOriginLabel(t, origin) {
      const value = origin == null ? '' : String(origin);
      const key = value && CAP_ORIGIN_KEYS[value.toLowerCase()];
      return key ? t(key) : value;
    }

    function capabilityErrorMessage(t, error) {
      if (error && error.code === 'not_found') return t('cap.error.notFound');
      if (error && error.code === 'not_controllable') return t('cap.error.notControllable');
      return errorMessage(t, error);
    }

    function capabilityEngines(data) {
      const list = data && Array.isArray(data.engines) ? data.engines : [];
      return list.filter((engine) => engine && typeof engine.id === 'string' && engine.id.length > 0).map((engine) => Object.assign({}, engine, {
        id: engine.id,
        name: typeof engine.name === 'string' && engine.name ? engine.name : engine.id,
        kind: typeof engine.kind === 'string' ? engine.kind : '',
      }));
    }

    function normalizeCapabilitiesPayload(payload) {
      const source = payload && typeof payload === 'object' ? payload : {};
      return Object.assign({}, source, {
        engines: capabilityEngines(source),
        skills: Array.isArray(source.skills) ? source.skills : [],
        mcp: Array.isArray(source.mcp) ? source.mcp : [],
        summary: source.summary && typeof source.summary === 'object' && !Array.isArray(source.summary) ? source.summary : {},
      });
    }

    // A toggle response replaces the whole catalog. Anything without the three
    // catalog arrays is rejected so the previous state stays on screen.
    function applyCapabilitiesToggle(previous, payload) {
      const caps = payload && payload.capabilities;
      if (!caps || typeof caps !== 'object' || !Array.isArray(caps.engines) || !Array.isArray(caps.skills) || !Array.isArray(caps.mcp)) return previous;
      return normalizeCapabilitiesPayload(Object.assign({}, previous || {}, caps));
    }

    function capabilitySearchText(group) {
      if (!group || typeof group !== 'object') return '';
      const parts = [];
      const push = (value) => { if (typeof value === 'string' && value) parts.push(value); };
      push(group.name);
      push(group.description);
      push(group.id);
      const variants = Array.isArray(group.variants) ? group.variants : [];
      for (const variant of variants) {
        if (!variant) continue;
        push(variant.name);
        push(variant.description);
        push(variant.hash);
        push(variant.fingerprint);
        push(variant.transport);
        push(variant.origin);
        push(variant.path);
        const bindings = Array.isArray(variant.bindings) ? variant.bindings : [];
        for (const binding of bindings) {
          if (!binding) continue;
          push(binding.label);
          push(binding.path);
          push(binding.engine);
        }
      }
      return parts.join(' ').toLowerCase();
    }

    function filterCapabilityGroups(groups, query) {
      const list = Array.isArray(groups) ? groups : [];
      const needle = String(query == null ? '' : query).trim().toLowerCase();
      if (!needle) return list;
      return list.filter((group) => capabilitySearchText(group).includes(needle));
    }

    function capabilityVariantStats(variant) {
      const engines = variant && variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
      let total = 0;
      let enabled = 0;
      let overridden = 0;
      for (const id of Object.keys(engines)) {
        total += 1;
        const cell = engines[id];
        if (cell && cell.enabled === true) enabled += 1;
        if (capabilityCellOverridden(cell)) overridden += 1;
      }
      return { total, enabled, overridden };
    }

    function capabilityGroupStats(group) {
      const variants = group && Array.isArray(group.variants) ? group.variants : [];
      let total = 0;
      let enabled = 0;
      let overridden = 0;
      let controllable = 0;
      for (const variant of variants) {
        const engines = variant && variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
        for (const id of Object.keys(engines)) {
          total += 1;
          const cell = engines[id];
          if (cell && cell.enabled === true) enabled += 1;
          if (capabilityCellOverridden(cell)) overridden += 1;
          if (capabilityCellTogglable(cell)) controllable += 1;
        }
      }
      return { variants: variants.length, total, enabled, overridden, controllable };
    }

    function capabilityCellForEngine(variant, engineId) {
      if (!variant || !engineId || !variant.engines || typeof variant.engines !== 'object') return null;
      return variant.engines[engineId] || null;
    }

    // Per-engine group totals: only supported variants count toward enabled/controllable.
    function capabilityGroupEngineStats(group, engineId) {
      const variants = group && Array.isArray(group.variants) ? group.variants : [];
      let supported = 0;
      let controllable = 0;
      let enabled = 0;
      let overridden = 0;
      for (const variant of variants) {
        const cell = capabilityCellForEngine(variant, engineId);
        if (!cell || cell.supported !== true) continue;
        supported += 1;
        if (cell.controllable === true) controllable += 1;
        if (cell.enabled === true) enabled += 1;
        if (capabilityCellOverridden(cell)) overridden += 1;
      }
      return { supported, controllable, enabled, overridden, readonly: supported > 0 && controllable === 0 };
    }

    function capabilityGroupsForEngine(groups, engineId) {
      const list = Array.isArray(groups) ? groups : [];
      if (!engineId || engineId === 'all') return list;
      return list.filter((group) => capabilityGroupEngineStats(group, engineId).supported > 0);
    }

    function capabilityGroupOverriddenForEngine(group, engineId) {
      if (!engineId || engineId === 'all') return capabilityGroupStats(group).overridden;
      return capabilityGroupEngineStats(group, engineId).overridden;
    }

    function capabilityQuickCounts(groups, engineId) {
      const list = capabilityGroupsForEngine(groups, engineId);
      let conflict = 0;
      let changed = 0;
      for (const group of list) {
        if (!group) continue;
        if (group.conflict === true) conflict += 1;
        if (capabilityGroupOverriddenForEngine(group, engineId) > 0) changed += 1;
      }
      return { all: list.length, conflict, changed };
    }

    function filterCapabilityGroupsByQuick(groups, quick, engineId) {
      const list = capabilityGroupsForEngine(groups, engineId);
      if (quick === 'conflict') return list.filter((group) => group && group.conflict === true);
      if (quick === 'changed') return list.filter((group) => capabilityGroupOverriddenForEngine(group, engineId) > 0);
      return list;
    }

    // Engine switches can unmount the control that had focus; land on the first
    // operable switch, or on the detail heading when nothing is switchable.
    function focusCapabilityDetail(root) {
      if (!root || typeof root.querySelector !== 'function') return false;
      let target = null;
      try {
        target = root.querySelector('[data-skc-toggle]:not([disabled])') || root.querySelector('[data-skc-detail-title]');
      } catch (_error) {
        target = null;
      }
      if (!target || typeof target.focus !== 'function') return false;
      try {
        target.focus({ preventScroll: true });
      } catch (_error) {
        try { target.focus(); } catch (_ignored) { return false; }
      }
      return true;
    }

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
            if (isRefresh) showToast(tRef.current('cap.toast.refreshed'), 'success');
          }
        } catch (caught) {
          if (isRefresh && dataRef.current) {
            if (aliveRef.current) showToast(capabilityErrorMessage(tRef.current, caught), 'error');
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

      return { data, loading, error, refreshing, pending, actionError, ensure, retry, refresh, toggle, clearActionError };
    }

    // One variant card: description, bindings, then either the read-only
    // all-engine matrix or the switch for the chosen engine.
    function CapabilityVariantCard(props) {
      const t = props.t;
      const kind = props.kind === 'mcp' ? 'mcp' : 'skill';
      const isMcp = kind === 'mcp';
      const group = props.group || {};
      const variant = props.variant || {};
      const index = typeof props.index === 'number' ? props.index : 0;
      const engines = Array.isArray(props.engines) ? props.engines : [];
      const chosen = props.engine || null;
      const pending = props.pending || EMPTY_PENDING;
      const variantEngines = variant.engines && typeof variant.engines === 'object' ? variant.engines : {};
      const variantId = variant.id || (isMcp ? variant.fingerprint : variant.hash) || ('variant-' + index);
      const fallbackEngines = Object.keys(variantEngines).map((id) => ({ id, name: id }));
      const cells = engines.length > 0 ? engines : fallbackEngines;
      const stats = capabilityVariantStats(variant);
      const fingerprint = (isMcp ? variant.fingerprint : variant.hash) || '';
      const title = variant.name || group.name || variantId;

      const headBadges = [];
      if (variant.origin) headBadges.push(h(Badge, { key: 'origin' }, capabilityOriginLabel(t, variant.origin)));
      if (isMcp && variant.transport) headBadges.push(h(Badge, { key: 'transport', tone: 'accent' }, String(variant.transport)));
      // With a concrete engine chosen, report that engine's cell only.
      let headSupported = true;
      let headOverridden = stats.overridden;
      if (chosen) {
        const chosenCell = variantEngines[chosen.id];
        headSupported = Boolean(chosenCell && chosenCell.supported === true);
        headOverridden = capabilityCellOverridden(chosenCell) ? 1 : 0;
      }
      if (!chosen || headSupported) {
        if (headOverridden > 0) headBadges.push(h(Badge, { key: 'changed', tone: 'warn' }, chosen ? t('cap.badge.overridden') : tr(t, 'cap.badge.overriddenCount', { count: headOverridden })));
        else headBadges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));
      }

      const description = isMcp
        ? t('cap.variant.mcpNote')
        : (variant.description || group.description || '');
      const descriptionNode = h(
        'div',
        { className: 'skc-capSection' },
        h('p', { className: 'skc-sectionLabel' }, t('cap.variant.description')),
        h('p', { className: classNames('skc-detailText', !isMcp && !description && 'skc-capMuted') }, description || t('cap.variant.noDescription')),
      );

      const bindings = Array.isArray(variant.bindings) ? variant.bindings.filter(Boolean) : [];
      let bindingsNode;
      if (bindings.length > 0) {
        bindingsNode = h(
          'ul',
          { className: 'skc-bindingList' },
          bindings.map((binding, i) => {
            const engineInfo = engines.find((item) => item.id === binding.engine);
            const label = binding.label || (engineInfo && engineInfo.name) || binding.engine || '—';
            return h(
              'li',
              { key: (binding.engine || 'binding') + ':' + i, className: 'skc-bindingItem' },
              h(Badge, null, label),
              binding.path ? h('span', { className: 'skc-mono skc-bindingPath' }, binding.path) : null,
            );
          }),
        );
      } else if (variant.path) {
        bindingsNode = h('span', { className: 'skc-mono' }, variant.path);
      } else {
        bindingsNode = h('p', { className: 'skc-detailText skc-capMuted' }, t('cap.variant.noBindings'));
      }
      const bindingSection = h(
        'div',
        { className: 'skc-capSection' },
        h('p', { className: 'skc-sectionLabel' }, t('cap.variant.bindings')),
        bindingsNode,
      );

      let engineNode;
      if (!chosen) {
        engineNode = h(
          React.Fragment,
          null,
          h('p', { className: 'skc-capHint' }, t('cap.engine.hintAll')),
          h(
            'div',
            { className: 'skc-capMatrixWrap' },
            h(
              'table',
              { className: 'skc-capMatrix' },
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, t('cap.engine.header')),
                h('th', { scope: 'col' }, t('cap.engine.headerState')),
              )),
              h(
                'tbody',
                null,
                cells.map((engineInfo) => {
                  const cell = variantEngines[engineInfo.id];
                  const supported = Boolean(cell && cell.supported === true);
                  const readonly = supported && cell.controllable !== true;
                  const overridden = capabilityCellOverridden(cell);
                  const reason = capabilityCellTogglable(cell) ? '' : capabilityCellReason(t, cell);
                  const stateTone = supported ? (cell.enabled === true ? 'success' : 'neutral') : 'neutral';
                  return h(
                    'tr',
                    { key: engineInfo.id, 'data-skc-engine': engineInfo.id, 'data-skc-matrix-row': 'true' },
                    h(
                      'td',
                      null,
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'skc-engineLink',
                          'data-skc-engine-link': engineInfo.id,
                          'aria-label': tr(t, 'cap.engine.open', { engine: engineInfo.name || engineInfo.id }),
                          onClick: () => props.onPickEngine(engineInfo.id),
                        },
                        h(Icon, { name: 'chevron', size: 12 }),
                        h('span', null, engineInfo.name || engineInfo.id),
                      ),
                    ),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'skc-matrixState' },
                        h(Badge, { tone: stateTone }, capabilityCellState(t, cell)),
                        readonly ? h(Badge, { tone: 'quiet' }, t('cap.badge.readonly')) : null,
                        supported ? (overridden ? h(Badge, { tone: 'warn' }, t('cap.badge.overridden')) : h(Badge, { tone: 'quiet' }, t('cap.badge.baseline'))) : null,
                      ),
                      reason ? h('p', { className: 'skc-cellNote' }, tr(t, 'cap.reason.label', { reason })) : null,
                    ),
                  );
                }),
              ),
            ),
          ),
        );
      } else {
        const engineInfo = chosen;
        const engineTitle = engineInfo.name || engineInfo.id;
        const cell = variantEngines[engineInfo.id];
        const key = capabilityCellKey(kind, variantId, engineInfo.id);
        const isPending = Boolean(pending[key]);
        const supported = Boolean(cell && cell.supported === true);
        const togglable = capabilityCellTogglable(cell);
        const enabledNow = Boolean(cell && cell.enabled === true);
        const overridden = capabilityCellOverridden(cell);
        const readonly = supported && cell.controllable !== true;
        const reason = togglable ? '' : capabilityCellReason(t, cell);
        const reasonId = 'skc-cap-reason-' + capabilityDomId(variantId) + '-' + capabilityDomId(engineInfo.id);
        const stateTone = supported ? (enabledNow ? 'success' : 'neutral') : 'neutral';
        const toggleProps = {
          type: 'button',
          role: 'switch',
          className: 'skc-switch',
          'data-skc-toggle': key,
          'aria-checked': enabledNow ? 'true' : 'false',
          'aria-label': tr(t, 'cap.switch.label', { name: title, engine: engineTitle }),
          disabled: !togglable || isPending,
          onClick: () => {
            if (!togglable || isPending) return;
            props.onToggle(kind, variantId, engineInfo.id, !enabledNow, group.name || variant.name || variantId, engineTitle);
          },
        };
        if (reason) toggleProps['aria-describedby'] = reasonId;
        engineNode = h(
          React.Fragment,
          null,
          h('p', { className: 'skc-capHint' }, tr(t, 'cap.engine.hintOne', { engine: engineTitle })),
          h(
            'div',
            { className: 'skc-engineRow', 'data-skc-engine': engineInfo.id, 'data-skc-toggle-row': 'true', 'aria-busy': isPending ? 'true' : undefined },
            h(
              'div',
              { className: 'skc-engineMain' },
              h(
                'div',
                { className: 'skc-engineTitleRow' },
                h('span', { className: 'skc-engineName' }, engineTitle),
                h(Badge, { tone: stateTone }, capabilityCellState(t, cell)),
                readonly ? h(Badge, { tone: 'quiet' }, t('cap.badge.readonly')) : null,
                supported ? (overridden ? h(Badge, { tone: 'warn' }, t('cap.badge.overridden')) : h(Badge, { tone: 'quiet' }, t('cap.badge.baseline'))) : null,
              ),
              reason
                ? h('p', { className: 'skc-cellNote skc-cellReason', id: reasonId }, tr(t, 'cap.reason.label', { reason }))
                : (isPending ? h('p', { className: 'skc-cellNote' }, t('cap.state.pending')) : null),
            ),
            h(
              'div',
              { className: 'skc-engineControl' },
              isPending ? h(Spinner, { size: 14 }) : null,
              h('button', toggleProps, h('span', { className: 'skc-switchThumb' })),
            ),
          ),
        );
      }

      const engineSection = h(
        'div',
        { className: 'skc-capSection' },
        h('p', { className: 'skc-sectionLabel' }, t('cap.variant.enginesTitle')),
        engineNode,
      );

      return h(
        'article',
        { className: 'skc-variant', 'data-skc-variant': variantId },
        h(
          'div',
          { className: 'skc-variantHead' },
          h(
            'div',
            { className: 'skc-variantTitleWrap' },
            h('h3', { className: 'skc-variantTitle' }, tr(t, 'cap.variant.title', { index: index + 1 })),
            h(
              'span',
              { className: 'skc-mono skc-variantHash' },
              (isMcp ? t('cap.variant.fingerprint') : t('cap.variant.hash')) + ' · ' + (fingerprint || '—'),
            ),
          ),
          h('div', { className: 'skc-detailBadges' }, headBadges),
        ),
        descriptionNode,
        bindingSection,
        engineSection,
      );
    }

    function CapabilitiesPanel(props) {
      const t = props.t;
      const ctrl = props.controller || {};
      const data = ctrl.data || null;
      const [kind, setKind] = useState('skill');
      const [query, setQuery] = useState('');
      const [selectedId, setSelectedId] = useState(null);
      const [engineChoice, setEngineChoice] = useState('all');
      const [quick, setQuick] = useState('all');
      const engines = useMemo(() => capabilityEngines(data), [data]);
      const rawGroups = data ? (kind === 'mcp' ? data.mcp : data.skills) : EMPTY_SKILLS;
      const groups = Array.isArray(rawGroups) ? rawGroups : EMPTY_SKILLS;
      const activeEngineId = engineChoice !== 'all' && engines.some((item) => item.id === engineChoice) ? engineChoice : 'all';
      const activeEngine = activeEngineId === 'all' ? null : (engines.find((item) => item.id === activeEngineId) || null);
      const scopeGroups = useMemo(() => capabilityGroupsForEngine(groups, activeEngineId), [groups, activeEngineId]);
      const searched = useMemo(() => filterCapabilityGroups(scopeGroups, query), [scopeGroups, query]);
      const filtered = useMemo(() => filterCapabilityGroupsByQuick(searched, quick, activeEngineId), [searched, quick, activeEngineId]);
      const quickCounts = useMemo(() => capabilityQuickCounts(scopeGroups, activeEngineId), [scopeGroups, activeEngineId]);
      const kindCounts = useMemo(() => ({
        skill: capabilityGroupsForEngine(data && data.skills, activeEngineId).length,
        mcp: capabilityGroupsForEngine(data && data.mcp, activeEngineId).length,
      }), [data, activeEngineId]);
      const selectedGroup = useMemo(() => {
        if (filtered.length === 0) return null;
        const found = filtered.find((item) => item && item.id === selectedId);
        return found || filtered[0] || null;
      }, [filtered, selectedId]);

      const detailRef = useRef(null);
      const previousEngineRef = useRef(activeEngineId);
      useEffect(() => {
        if (previousEngineRef.current === activeEngineId) return;
        previousEngineRef.current = activeEngineId;
        focusCapabilityDetail(detailRef.current);
      }, [activeEngineId]);

      const clearActionError = () => { if (typeof ctrl.clearActionError === 'function') ctrl.clearActionError(); };
      const pickKind = (next) => {
        if (next === kind) return;
        setKind(next);
        setSelectedId(null);
        clearActionError();
      };
      const pickGroup = (id) => { setSelectedId(id); clearActionError(); };
      const pickEngine = (id) => { setEngineChoice(id); clearActionError(); };
      const pickQuick = (next) => { setQuick(next); clearActionError(); };
      const clearFilters = () => { setQuery(''); setQuick('all'); clearActionError(); };
      const handleRefresh = () => {
        if (ctrl.refreshing) return;
        if (data) { if (typeof ctrl.refresh === 'function') ctrl.refresh(); }
        else if (typeof ctrl.retry === 'function') ctrl.retry();
      };

      const header = h(
        'div',
        { className: 'skc-head' },
        h(
          'div',
          { className: 'skc-headText' },
          h('h1', { className: 'skc-title', id: 'skc-cap-title' }, t('cap.title')),
          h('p', { className: 'skc-subtitle' }, t('cap.subtitle')),
        ),
        h(
          'div',
          { className: 'skc-headActions' },
          h(
            Button,
            {
              variant: 'secondary',
              onClick: handleRefresh,
              disabled: Boolean(ctrl.refreshing) || (Boolean(ctrl.loading) && !data),
              'data-skc-cap-refresh': 'true',
            },
            ctrl.refreshing ? h(Spinner, { size: 14 }) : h(Icon, { name: 'refresh', size: 14 }),
            t('cap.refresh'),
          ),
        ),
      );

      let body;
      if (!data) {
        if (ctrl.error) {
          body = h(
            'div',
            { className: 'skc-detailPanel' },
            h(
              'div',
              { className: 'skc-loadError', role: 'alert' },
              h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
              h('h2', { className: 'skc-loadErrorTitle' }, t('cap.error.title')),
              h('p', { className: 'skc-loadErrorBody' }, capabilityErrorMessage(t, ctrl.error)),
              h(Button, { variant: 'primary', onClick: () => { if (typeof ctrl.retry === 'function') ctrl.retry(); } }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
            ),
          );
        } else {
          body = h(
            'div',
            { className: 'skc-loadingPage', 'aria-busy': 'true', 'aria-label': t('cap.list.loading') },
            h('div', { className: 'skc-listPanel' }, h('div', { className: 'skc-skeletonList' },
              h('div', { className: 'skc-skeleton skc-skeleton--row' }),
              h('div', { className: 'skc-skeleton skc-skeleton--row' }),
              h('div', { className: 'skc-skeleton skc-skeleton--row' }),
            )),
            h('div', { className: 'skc-detailPanel' }, h('div', { className: 'skc-skeletonPanel' },
              h('div', { className: 'skc-skeleton skc-skeleton--title' }),
              h('div', { className: 'skc-skeleton skc-skeleton--line' }),
              h('div', { className: 'skc-skeleton skc-skeleton--line skc-skeleton--short' }),
              h('div', { className: 'skc-skeleton skc-skeleton--block' }),
            )),
          );
        }
      } else {
        const engineDisplayName = activeEngine ? activeEngine.name : activeEngineId;
        const kindDisplayName = t('cap.kind.' + kind);
        const kindTabs = [
          { id: 'skill', label: t('cap.kind.skill'), count: kindCounts.skill },
          { id: 'mcp', label: t('cap.kind.mcp'), count: kindCounts.mcp },
        ];
        const toolbar = h(
          'div',
          { className: 'skc-toolbar skc-capToolbar' },
          h(
            'div',
            { className: 'skc-tabs', role: 'group', 'aria-label': t('cap.kind.label') },
            kindTabs.map((tab) => h(
              'button',
              {
                key: tab.id,
                type: 'button',
                className: 'skc-tab',
                'aria-pressed': kind === tab.id ? 'true' : 'false',
                'data-skc-kind': tab.id,
                onClick: () => pickKind(tab.id),
              },
              h('span', null, tab.label),
              h('span', { className: 'skc-tabCount' }, String(tab.count)),
            )),
          ),
          h(
            'div',
            { className: 'skc-capFilters' },
            h(
              'div',
              { className: 'skc-search' },
              h('span', { className: 'skc-searchIcon' }, h(Icon, { name: 'search', size: 15 })),
              h('input', {
                className: 'skc-searchInput',
                type: 'text',
                inputMode: 'search',
                value: query,
                placeholder: t('cap.search.placeholder'),
                'aria-label': t('cap.search.label'),
                'data-skc-cap-search': 'true',
                autoComplete: 'off',
                spellCheck: false,
                onChange: (event) => setQuery(event.target.value),
                onKeyDown: (event) => { if (event.key === 'Escape') setQuery(''); },
              }),
              query ? h(IconButton, { icon: 'close', label: t('action.clearSearch'), onClick: () => setQuery(''), className: 'skc-clearSearch' }) : null,
            ),
            h(
              'label',
              { className: 'skc-enginePick' },
              h('span', { className: 'skc-enginePickLabel' }, t('cap.engine.label')),
              h(
                'select',
                {
                  className: 'skc-select',
                  value: activeEngineId,
                  'aria-label': t('cap.engine.label'),
                  'data-skc-engine-select': 'true',
                  onChange: (event) => pickEngine(event.target.value),
                },
                h('option', { value: 'all' }, t('cap.engine.all')),
                engines.map((engineInfo) => h('option', { key: engineInfo.id, value: engineInfo.id }, engineInfo.name)),
              ),
            ),
          ),
        );

        const quickChips = [
          { id: 'all', label: tr(t, 'cap.quick.all', { count: quickCounts.all }) },
          { id: 'conflict', label: tr(t, 'cap.quick.conflict', { count: quickCounts.conflict }) },
          { id: 'changed', label: tr(t, 'cap.quick.changed', { count: quickCounts.changed }) },
        ];
        const subbar = h(
          'div',
          { className: 'skc-capSubbar' },
          h(
            'div',
            { className: 'skc-tabs skc-quickTabs', role: 'group', 'aria-label': t('cap.quick.label') },
            quickChips.map((chip) => h(
              'button',
              {
                key: chip.id,
                type: 'button',
                className: 'skc-tab',
                'aria-pressed': quick === chip.id ? 'true' : 'false',
                'data-skc-quick': chip.id,
                onClick: () => pickQuick(chip.id),
              },
              h('span', null, chip.label),
            )),
          ),
          h(
            'p',
            {
              className: 'skc-engineModeNote',
              'data-skc-engine-mode': activeEngineId === 'all' ? 'readonly' : 'editable',
              'data-skc-engine-note': 'true',
            },
            activeEngineId === 'all'
              ? t('cap.engine.modeAll')
              : tr(t, 'cap.engine.modeOne', { engine: engineDisplayName }),
          ),
        );

        let listBody;
        if (groups.length === 0) {
          listBody = h(
            'div',
            { className: 'skc-listEmpty', 'data-skc-empty': 'none' },
            h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: kind === 'mcp' ? 'sliders' : 'spark', size: 18 })),
            h('p', { className: 'skc-listEmptyTitle' }, t(kind === 'mcp' ? 'cap.empty.mcp.title' : 'cap.empty.skills.title')),
            h('p', { className: 'skc-listEmptyBody' }, t(kind === 'mcp' ? 'cap.empty.mcp.body' : 'cap.empty.skills.body')),
          );
        } else if (scopeGroups.length === 0) {
          const engineEmptyVars = { engine: engineDisplayName, kind: kindDisplayName };
          listBody = h(
            'div',
            { className: 'skc-listEmpty', 'data-skc-empty': 'engine' },
            h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: 'lock', size: 18 })),
            h('p', { className: 'skc-listEmptyTitle' }, tr(t, 'cap.empty.engine.title', engineEmptyVars)),
            h('p', { className: 'skc-listEmptyBody' }, tr(t, 'cap.empty.engine.body', engineEmptyVars)),
            h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: () => pickEngine('all') }, t('cap.empty.engine.action'))),
          );
        } else if (filtered.length === 0) {
          listBody = h(
            'div',
            { className: 'skc-listEmpty', 'data-skc-empty': 'noMatches' },
            h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: 'search', size: 18 })),
            h('p', { className: 'skc-listEmptyTitle' }, t('cap.empty.noMatches.title')),
            h('p', { className: 'skc-listEmptyBody' }, t('cap.empty.noMatches.body')),
            query || quick !== 'all'
              ? h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: clearFilters }, t('action.clearFilters')))
              : null,
          );
        } else {
          listBody = h(
            'ul',
            { ref: props.listRef, className: 'skc-list', 'aria-label': t('cap.list.label') },
            filtered.map((group) => {
              const selected = Boolean(selectedGroup && group && selectedGroup.id === group.id);
              const variants = Array.isArray(group.variants) ? group.variants.filter(Boolean) : [];
              const stats = capabilityGroupStats(group);
              const engineStats = activeEngineId === 'all' ? null : capabilityGroupEngineStats(group, activeEngineId);
              const overriddenCount = engineStats ? engineStats.overridden : stats.overridden;
              const duplicates = typeof group.duplicateCount === 'number' ? group.duplicateCount : variants.length;
              let desc = '';
              if (kind === 'mcp') {
                const transports = [];
                for (const variant of variants) {
                  if (variant && variant.transport && transports.indexOf(variant.transport) === -1) transports.push(variant.transport);
                }
                desc = transports.join(' / ');
              } else {
                desc = group.description || (variants[0] && variants[0].description) || '';
              }
              const badges = [];
              if (group.conflict === true) badges.push(h(Badge, { key: 'conflict', tone: 'danger' }, t('cap.badge.conflict')));
              if (variants.length > 1) badges.push(h(Badge, { key: 'variants' }, tr(t, 'cap.badge.variants', { count: variants.length })));
              if (duplicates > 1) badges.push(h(Badge, { key: 'duplicates', tone: 'quiet' }, tr(t, 'cap.badge.duplicates', { count: duplicates })));
              if (overriddenCount > 0) badges.push(h(Badge, { key: 'changed', tone: 'warn' }, tr(t, 'cap.badge.overriddenCount', { count: overriddenCount })));
              else badges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));
              const metaText = engineStats
                ? (engineStats.controllable > 0
                  ? tr(t, 'cap.list.metaEngine', { controllable: engineStats.controllable, enabled: engineStats.enabled })
                  : tr(t, 'cap.list.metaEngineReadonly', { enabled: engineStats.enabled }))
                : tr(t, 'cap.list.meta', { enabled: stats.enabled });
              return h(
                'li',
                { key: group.id || group.name },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'skc-itemBtn',
                    'aria-current': selected ? 'true' : undefined,
                    'data-skc-group': group.id || '',
                    onClick: () => pickGroup(group.id || group.name),
                  },
                  h('span', { className: 'skc-itemIcon skc-itemIcon--cap' }, h(Icon, { name: kind === 'mcp' ? 'sliders' : 'spark', size: 16 })),
                  h(
                    'span',
                    { className: 'skc-itemMain' },
                    h('span', { className: 'skc-itemTop' }, h('span', { className: 'skc-itemName' }, group.name || t('source.unknown')), badges),
                    h('span', { className: classNames('skc-itemDesc', !desc && 'skc-itemDesc--empty') }, desc || '—'),
                    h('span', { className: 'skc-itemMeta' }, h('span', { className: 'skc-dot' }), h('span', { className: 'skc-itemMetaText' }, metaText)),
                  ),
                ),
              );
            }),
          );
        }

        const listPanel = h(
          'aside',
          { className: 'skc-listPanel', 'aria-label': t('cap.list.label') },
          h('div', { className: 'skc-listHead' }, h('span', null, tr(t, 'cap.list.summary', { shown: filtered.length, total: scopeGroups.length }))),
          listBody,
        );

        let detailPanel;
        if (!selectedGroup) {
          detailPanel = h(
            'section',
            { ref: detailRef, className: 'skc-detailPanel', 'aria-label': t('cap.title') },
            h(
              'div',
              { className: 'skc-welcome' },
              h('span', { className: 'skc-welcomeArt' }, h(Icon, { name: 'sliders', size: 32 })),
              h('h2', { className: 'skc-welcomeTitle', tabIndex: -1, 'data-skc-detail-title': 'true' }, t('cap.welcome.title')),
              h('p', { className: 'skc-welcomeBody' }, t('cap.welcome.body')),
            ),
          );
        } else {
          const variantList = Array.isArray(selectedGroup.variants) ? selectedGroup.variants.filter(Boolean) : [];
          const stats = capabilityGroupStats(selectedGroup);
          const headerOverridden = activeEngineId === 'all' ? stats.overridden : capabilityGroupEngineStats(selectedGroup, activeEngineId).overridden;
          const duplicates = typeof selectedGroup.duplicateCount === 'number' ? selectedGroup.duplicateCount : variantList.length;
          const groupBadges = [];
          groupBadges.push(h(Badge, { key: 'kind', tone: 'accent' }, t('cap.kind.' + kind)));
          if (selectedGroup.conflict === true) groupBadges.push(h(Badge, { key: 'conflict', tone: 'danger' }, t('cap.badge.conflict')));
          if (variantList.length > 1) groupBadges.push(h(Badge, { key: 'variants' }, tr(t, 'cap.badge.variants', { count: variantList.length })));
          if (duplicates > 1) groupBadges.push(h(Badge, { key: 'duplicates', tone: 'quiet' }, tr(t, 'cap.badge.duplicates', { count: duplicates })));
          if (headerOverridden > 0) groupBadges.push(h(Badge, { key: 'changed', tone: 'warn' }, tr(t, 'cap.badge.overriddenCount', { count: headerOverridden })));
          else groupBadges.push(h(Badge, { key: 'baseline', tone: 'quiet' }, t('cap.badge.baseline')));

          const notices = [];
          if (selectedGroup.conflict === true) notices.push(h(Notice, { key: 'conflict', tone: 'warn' }, t('cap.notice.conflict')));
          // Only mention merged display when bindings outnumber distinct variants.
          if (variantList.length > 0 && duplicates > variantList.length) notices.push(h(Notice, { key: 'merged' }, tr(t, 'cap.notice.merged', { duplicates, variants: variantList.length })));

          detailPanel = h(
            'section',
            { ref: detailRef, className: 'skc-detailPanel', 'aria-label': selectedGroup.name || t('cap.title'), 'data-skc-group-detail': selectedGroup.id || '' },
            h(
              'div',
              { className: 'skc-detailBody' },
              h(
                'div',
                { className: 'skc-detailHead' },
                h(
                  'div',
                  { className: 'skc-detailTitleGroup' },
                  h('h2', { className: 'skc-detailName', tabIndex: -1, 'data-skc-detail-title': 'true' }, selectedGroup.name || t('source.unknown')),
                  h('div', { className: 'skc-detailBadges' }, groupBadges),
                ),
              ),
              notices.length > 0 ? h('div', { className: 'skc-capNotices' }, notices) : null,
              h(
                'div',
                { className: 'skc-capVariants' },
                variantList.map((variant, index) => h(CapabilityVariantCard, {
                  key: variant.id || ('variant-' + index),
                  t,
                  kind,
                  group: selectedGroup,
                  variant,
                  index,
                  engines,
                  engine: activeEngine,
                  pending: ctrl.pending || EMPTY_PENDING,
                  onPickEngine: pickEngine,
                  onToggle: ctrl.toggle,
                })),
              ),
            ),
          );
        }

        body = h(
          React.Fragment,
          null,
          toolbar,
          subbar,
          ctrl.actionError
            ? h(Notice, { tone: 'error' }, tr(t, 'cap.actionError', { message: (ctrl.actionError && ctrl.actionError.message) || '' }))
            : null,
          h('div', { className: 'skc-grid' }, listPanel, detailPanel),
        );
      }

      return h(
        React.Fragment,
        null,
        header,
        h('div', { className: 'skc-capBody' }, h(Notice, null, t('cap.baseline')), body),
      );
    }

    // ---------- The console page ----------
    function SkillsConsolePage(props) {
      const t = typeof props.t === 'function' ? props.t : ((key) => key);
      const tRef = useRef(t);
      tRef.current = t;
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
      const [toast, setToast] = useState(null);
      const toastTimerRef = useRef(null);
      const [modal, setModal] = useState(null);
      const [exportingId, setExportingId] = useState(null);
      const [cloningId, setCloningId] = useState(null);
      const draftSeqRef = useRef(0);
      const hasStateRef = useRef(false);
      const [view, setView] = useState('library');
      const [capabilitiesOpened, setCapabilitiesOpened] = useState(false);
      const pageRef = useRef(null);
      const capabilityListRef = useRef(null);
      const viewScrollRef = useRef({ library: 0, capabilities: 0, list: 0 });

      const openModal = useCallback((next) => {
        const active = document.activeElement;
        if (active && active !== document.body && typeof active.focus === 'function') skcModalReturnFocus = active;
        setModal(next);
      }, []);

      const discardDraftBackup = useCallback(() => {
        const current = selectionRef.current;
        if (!current) return;
        const key = current.kind === 'skill' ? 'dsh.skillsConsole.draft.v1:skill:' + current.id : 'dsh.skillsConsole.draft.v1:new';
        try { window.localStorage.removeItem(key); } catch (_error) { /* ignore unavailable storage */ }
      }, []);

      const showToast = useCallback((message, tone) => {
        setToast({ message, tone: tone || 'info', key: Date.now() });
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => {
          toastTimerRef.current = null;
          setToast(null);
        }, tone === 'error' ? 5200 : 3400);
      }, []);

      useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      }, []);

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

      const refreshState = useCallback(async (options) => {
        const opts = options || {};
        if (!opts.silent) setRefreshing(true);
        try {
          const data = await apiJson('/state');
          hasStateRef.current = true;
          setState(data);
          setLoadError(null);
          const list = Array.isArray(data.skills) ? data.skills : [];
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
          if (!hasStateRef.current) setLoadError(error);
          else if (!opts.silent) showToast(errorMessage(tRef.current, error), 'error');
          if (opts.selectId) {
            setSel({ kind: 'skill', id: opts.selectId });
            setDetailNonce((value) => value + 1);
          }
          throw error;
        } finally {
          if (!opts.silent) setRefreshing(false);
        }
      }, [setSel, showToast]);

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
        setDetail(null);
        setDetailError(null);
        setDetailLoading(true);
        apiJson('/detail?id=' + encodeURIComponent(selection.id)).then((data) => {
          if (cancelled) return;
          setDetail(data.skill);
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
          // refreshState reports the failure through loadError or a toast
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
        if (!modal || modal.type !== 'delete' || !modal.skill) return;
        const target = modal.skill;
        setModal((current) => current && current.type === 'delete' ? Object.assign({}, current, { busy: true, error: null }) : current);
        try {
          await apiJson('/delete', { method: 'POST', body: JSON.stringify({ id: target.id }) });
          try { window.localStorage.removeItem('dsh.skillsConsole.draft.v1:skill:' + target.id); } catch (_error) { /* ignore unavailable storage */ }
          setModal(null);
          onDirtyChange(false);
          setDetail(null);
          setSel(null);
          showToast(tr(t, 'toast.deleted', { name: target.name }), 'success');
          try { await refreshState({ silent: true }); } catch (_error) { /* the delete itself succeeded */ }
        } catch (error) {
          setModal((current) => current && current.type === 'delete' ? Object.assign({}, current, { busy: false, error }) : current);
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

      const skills = state && Array.isArray(state.skills) ? state.skills : EMPTY_SKILLS;
      const countsSource = state && state.counts ? state.counts : null;
      const libraryCount = countsSource && typeof countsSource.library === 'number' ? countsSource.library : skills.filter((item) => item.editable).length;
      const totalCount = countsSource && typeof countsSource.total === 'number' ? countsSource.total : skills.length;
      const externalCount = countsSource && typeof countsSource.external === 'number' ? countsSource.external : Math.max(0, totalCount - libraryCount);
      const invalidCount = countsSource && typeof countsSource.invalid === 'number' ? countsSource.invalid : skills.filter((item) => item.valid === false).length;
      const queryText = query.trim().toLowerCase();
      const filtered = useMemo(() => {
        return skills.filter((item) => {
          if (filter === 'library' && !item.editable) return false;
          if (filter === 'external' && item.editable) return false;
          if (filter === 'invalid' && item.valid !== false) return false;
          if (queryText) {
            const haystack = [item.name, item.description, item.whenToUse, item.source, sourceLabel(t, item), item.workspace && item.workspace.title, item.workspace && item.workspace.path]
              .filter(Boolean).join(' ').toLowerCase();
            if (!haystack.includes(queryText)) return false;
          }
          return true;
        });
      }, [skills, filter, queryText, t]);

      const tabs = [
        { id: 'all', label: t('filter.all'), count: totalCount },
        { id: 'library', label: t('filter.library'), count: libraryCount },
        { id: 'external', label: t('filter.external'), count: externalCount },
        { id: 'invalid', label: t('filter.invalid'), count: invalidCount, danger: true },
      ];
      const selectedId = selection && selection.kind === 'skill' ? selection.id : null;

      const refreshControl = h(IconButton, {
        icon: refreshing || loading ? undefined : 'refresh',
        label: t('action.refresh'),
        onClick: handleRefresh,
        disabled: loading || refreshing,
      }, refreshing ? h(Spinner, { size: 14 }) : h(Icon, { name: 'refresh', size: 16 }));

      const header = h(
        'div',
        { className: 'skc-head' },
        h(
          'div',
          { className: 'skc-headText' },
          h('h1', { className: 'skc-title', id: 'skc-title' }, t('page.title')),
          h('p', { className: 'skc-subtitle' }, t('page.subtitle')),
        ),
        h(
          'div',
          { className: 'skc-headActions' },
          refreshControl,
          h(Button, { variant: 'secondary', onClick: () => openModal({ type: 'import' }), disabled: loading || !state }, h(Icon, { name: 'upload', size: 14 }), t('action.import')),
          h(Button, { variant: 'primary', onClick: () => guardAction({ type: 'new' }), disabled: loading || !state }, h(Icon, { name: 'plus', size: 15 }), t('action.new')),
        ),
      );

      let content;
      if (loading && !state) {
        content = h(
          'div',
          { className: 'skc-loadingPage', 'aria-busy': 'true', 'aria-label': t('list.loading') },
          h('div', { className: 'skc-listPanel' }, h('div', { className: 'skc-skeletonList' },
            h('div', { className: 'skc-skeleton skc-skeleton--row' }),
            h('div', { className: 'skc-skeleton skc-skeleton--row' }),
            h('div', { className: 'skc-skeleton skc-skeleton--row' }),
            h('div', { className: 'skc-skeleton skc-skeleton--row' }),
          )),
          h('div', { className: 'skc-detailPanel' }, h('div', { className: 'skc-skeletonPanel' },
            h('div', { className: 'skc-skeleton skc-skeleton--title' }),
            h('div', { className: 'skc-skeleton skc-skeleton--line' }),
            h('div', { className: 'skc-skeleton skc-skeleton--line skc-skeleton--short' }),
            h('div', { className: 'skc-skeleton skc-skeleton--block' }),
          )),
        );
      } else if (loadError && !state) {
        content = h(
          'div',
          { className: 'skc-detailPanel', style: { marginTop: '22px' } },
          h(
            'div',
            { className: 'skc-loadError', role: 'alert' },
            h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
            h('h2', { className: 'skc-loadErrorTitle' }, t('detail.errorTitle')),
            h('p', { className: 'skc-loadErrorBody' }, errorMessage(t, loadError)),
            h(Button, { variant: 'primary', onClick: handleRetryLoad }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
          ),
        );
      } else {
        const toolbar = h(
          'div',
          { className: 'skc-toolbar' },
          h(
            'div',
            { className: 'skc-tabs', role: 'group', 'aria-label': t('list.label') },
            tabs.map((tab) => h(
              'button',
              {
                key: tab.id,
                type: 'button',
                className: classNames('skc-tab', tab.danger && 'skc-tab--danger'),
                'aria-pressed': filter === tab.id ? 'true' : 'false',
                onClick: () => setFilter(tab.id),
              },
              h('span', null, tab.label),
              h('span', { className: 'skc-tabCount' }, String(tab.count)),
            )),
          ),
          h(
            'div',
            { className: 'skc-search' },
            h('span', { className: 'skc-searchIcon' }, h(Icon, { name: 'search', size: 15 })),
            h('input', {
              className: 'skc-searchInput',
              type: 'text',
              inputMode: 'search',
              value: query,
              placeholder: t('search.placeholder'),
              'aria-label': t('search.label'),
              autoComplete: 'off',
              spellCheck: false,
              onChange: (event) => setQuery(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Escape') setQuery(''); },
            }),
            query ? h(IconButton, { icon: 'close', label: t('action.clearSearch'), onClick: () => setQuery(''), className: 'skc-clearSearch' }) : null,
          ),
        );

        let listBody;
        if (loading && !state) {
          listBody = h('div', { className: 'skc-skeletonList' }, h('div', { className: 'skc-skeleton skc-skeleton--row' }));
        } else if (filtered.length === 0) {
          const noSkills = skills.length === 0;
          listBody = h(
            'div',
            { className: 'skc-listEmpty' },
            h('span', { className: 'skc-listEmptyIcon' }, h(Icon, { name: noSkills ? 'spark' : 'search', size: 18 })),
            h('p', { className: 'skc-listEmptyTitle' }, noSkills ? t('empty.noSkills.title') : t('empty.noMatches.title')),
            h('p', { className: 'skc-listEmptyBody' }, noSkills ? t('empty.noSkills.body') : t('empty.noMatches.body')),
            !noSkills && (query || filter !== 'all')
              ? h('div', { style: { marginTop: '10px' } }, h('button', { type: 'button', className: 'skc-inlineLink', onClick: () => { setQuery(''); setFilter('all'); } }, t('action.clearFilters')))
              : null,
          );
        } else {
          listBody = h(
            'ul',
            { className: 'skc-list', 'aria-label': t('list.label') },
            filtered.map((item) => {
              const selected = selectedId === item.id;
              const sourceText = sourceLabel(t, item);
              const invalid = item.valid === false;
              const iconName = invalid ? 'alert' : item.editable ? 'file' : 'lock';
              // Registry skills have no local directory; their workspace is only the lookup context.
              const metaText = item.path || sourceText;
              const badges = [
                h(Badge, { key: 'source', tone: item.editable ? 'accent' : 'neutral', title: sourceText }, sourceText),
                invalid ? h(Badge, { key: 'invalid', tone: 'danger' }, t('badge.invalid')) : null,
                item.shadowedBy ? h(Badge, { key: 'shadowed', tone: 'warn', title: tr(t, 'shadowed.banner', { source: sourceLabel(t, item.shadowedBy) }) }, t('badge.shadowed')) : null,
                item.duplicateInLibrary ? h(Badge, { key: 'duplicate', tone: 'warn' }, t('badge.duplicate')) : null,
                !item.editable ? h(Badge, { key: 'readonly', tone: 'quiet' }, t('badge.readonly')) : null,
              ];
              return h(
                'li',
                { key: item.id },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'skc-itemBtn',
                    'aria-current': selected ? 'true' : undefined,
                    title: item.description || item.name,
                    onClick: () => guardAction({ type: 'select', id: item.id }),
                  },
                  h('span', { className: classNames('skc-itemIcon', item.editable && 'skc-itemIcon--library', invalid && 'skc-itemIcon--invalid') }, h(Icon, { name: iconName, size: 16 })),
                  h(
                    'span',
                    { className: 'skc-itemMain' },
                    h('span', { className: 'skc-itemTop' }, h('span', { className: 'skc-itemName' }, item.name || t('source.unknown')), badges.filter(Boolean)),
                    h('span', { className: classNames('skc-itemDesc', !item.description && 'skc-itemDesc--empty') }, item.description || (invalid ? t('badge.invalid') : '—')),
                    h('span', { className: 'skc-itemMeta' }, h('span', { className: 'skc-dot' }), h('span', { className: 'skc-itemMetaText', title: metaText }, metaText)),
                  ),
                ),
              );
            }),
          );
        }

        const listPanel = h(
          'aside',
          { className: 'skc-listPanel', 'aria-label': t('list.label') },
          h('div', { className: 'skc-listHead' }, h('span', null, tr(t, 'list.summary', { shown: filtered.length, total: skills.length }))),
          listBody,
        );

        let detailNode;
        if (selection && selection.kind === 'draft') {
          detailNode = h(
            'section',
            { className: 'skc-detailPanel', 'aria-label': selection.sourceName ? t('editor.copyTitle') : t('editor.newTitle') },
            h(SkillEditor, {
              key: 'draft:' + selection.token,
              t,
              draftKey: 'new',
              detail: null,
              prefill: selection.prefill,
              sourceName: selection.sourceName,
              libraryDir: state ? state.libraryDir : '',
              shortcutEnabled: view === 'library' && !modal,
              exporting: false,
              onDirtyChange,
              onSaved: handleSaved,
              onCancel: () => guardAction({ type: 'clearSelection' }),
            }),
          );
        } else if (selection && selection.kind === 'skill') {
          if (detailLoading || (!detail && !detailError)) {
            detailNode = h(
              'section',
              { className: 'skc-detailPanel', 'aria-busy': 'true', 'aria-label': t('detail.loading') },
              h('div', { className: 'skc-skeletonPanel' },
                h('div', { className: 'skc-skeleton skc-skeleton--title' }),
                h('div', { className: 'skc-skeleton skc-skeleton--line' }),
                h('div', { className: 'skc-skeleton skc-skeleton--line skc-skeleton--short' }),
                h('div', { className: 'skc-skeleton skc-skeleton--block' }),
              ),
            );
          } else if (detailError) {
            detailNode = h(
              'section',
              { className: 'skc-detailPanel', 'aria-label': t('detail.errorTitle') },
              h(
                'div',
                { className: 'skc-loadError', role: 'alert' },
                h('span', { className: 'skc-loadErrorIcon' }, h(Icon, { name: 'alert', size: 22 })),
                h('h2', { className: 'skc-loadErrorTitle' }, t('detail.errorTitle')),
                h('p', { className: 'skc-loadErrorBody' }, errorMessage(t, detailError)),
                h(Button, { variant: 'primary', onClick: () => setDetailNonce((value) => value + 1) }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
              ),
            );
          } else if (detail) {
            detailNode = detail.editable
              ? h(
                  'section',
                  { className: 'skc-detailPanel', 'aria-label': detail.name },
                  h(SkillEditor, {
                    key: detail.id,
                    t,
                    draftKey: 'skill:' + detail.id,
                    detail,
                    prefill: null,
                    sourceName: null,
                    libraryDir: state ? state.libraryDir : '',
                    shortcutEnabled: view === 'library' && !modal,
                    exporting: exportingId === detail.id,
                    onDirtyChange,
                    onSaved: handleSaved,
                    onExport: () => handleExport(detail),
                    onDelete: () => openModal({ type: 'delete', skill: detail }),
                  }),
                )
              : h(
                  'section',
                  { className: 'skc-detailPanel', 'aria-label': detail.name },
                  h(ReadOnlyDetail, {
                    t,
                    detail,
                    exporting: exportingId === detail.id,
                    cloning: cloningId === detail.id,
                    onClone: () => handleClone(detail),
                    onExport: () => handleExport(detail),
                  }),
                );
          } else {
            detailNode = h(
              'section',
              { className: 'skc-detailPanel' },
              h('div', { className: 'skc-loadError' },
                h(Button, { variant: 'secondary', onClick: () => setDetailNonce((value) => value + 1) }, h(Icon, { name: 'refresh', size: 14 }), t('action.retry')),
              ),
            );
          }
        } else {
          const emptyLibrary = skills.length === 0;
          detailNode = h(
            'section',
            { className: 'skc-detailPanel', 'aria-label': t('page.title') },
            h(
              'div',
              { className: 'skc-welcome' },
              h('span', { className: 'skc-welcomeArt' }, h('svg', { width: 34, height: 34, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true }, h('rect', { x: 8.5, y: 6.2, width: 17, height: 22, rx: 3, fill: 'currentColor', fillOpacity: 0.24, transform: 'rotate(-7 8.5 6.2)' }), h('rect', { x: 11.3, y: 7.6, width: 17.4, height: 22.2, rx: 3.2, fill: 'currentColor', fillOpacity: 0.88 }), h('path', { d: 'M20 12.8C20.7 15.7 22 17.2 25 17.9C22 18.5 20.7 19.9 20 22.8C19.3 19.9 18 18.5 15 17.9C18 17.2 19.3 15.7 20 12.8Z', fill: 'var(--dsw-alias-bg-layer-1)' }), h('path', { d: 'M16.1 25H23.9', stroke: 'var(--dsw-alias-bg-layer-1)', strokeWidth: 1.35, strokeLinecap: 'round' }))),
              h('h2', { className: 'skc-welcomeTitle' }, emptyLibrary ? t('empty.noSkills.title') : t('welcome.title')),
              h('p', { className: 'skc-welcomeBody' }, emptyLibrary ? t('empty.noSkills.body') : t('welcome.body')),
              h(
                'div',
                { className: 'skc-welcomeActions' },
                h(Button, { variant: 'primary', onClick: () => guardAction({ type: 'new' }) }, h(Icon, { name: 'plus', size: 15 }), t('action.new')),
                h(Button, { variant: 'secondary', onClick: () => openModal({ type: 'import' }) }, h(Icon, { name: 'upload', size: 14 }), t('action.import')),
              ),
              h(
                'div',
                { className: 'skc-welcomeFormat' },
                h('p', { className: 'skc-welcomeFormatTitle' }, t('welcome.formatTitle')),
                h('p', { className: 'skc-welcomeFormatBody' }, t('welcome.formatBody')),
              ),
              state && state.libraryDir ? h('p', { className: 'skc-welcomeLocation' }, tr(t, 'welcome.location', { path: state.libraryDir })) : null,
            ),
          );
        }

        content = h(
          React.Fragment,
          null,
          toolbar,
          h('div', { className: 'skc-grid' }, listPanel, detailNode),
        );
      }

      const modalNode = !modal ? null : modal.type === 'discard'
        ? h(
            ConfirmDialog,
            {
              t,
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
            ? h(ImportModal, { t, onClose: () => setModal(null), onWrites: handleImportWrites })
            : null;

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
          { className: 'skc-shell', 'aria-hidden': modalNode ? 'true' : undefined, inert: modalNode ? true : undefined },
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
        toast
          ? h(
              'div',
              { className: classNames('skc-toast', toast.tone === 'error' && 'skc-toast--error'), role: toast.tone === 'error' ? 'alert' : 'status', 'aria-live': toast.tone === 'error' ? 'assertive' : 'polite', 'aria-atomic': 'true' },
              h('span', { className: 'skc-toastIcon' }, h(Icon, { name: toast.tone === 'error' ? 'alert' : toast.tone === 'success' ? 'check' : 'info', size: 15 })),
              h('span', null, toast.message),
            )
          : null,
        modalNode,
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'skills-console: dictionaries');
      const t = ctx.locale.bind(NS);
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, SkillsConsolePage));
      ctx.slots.inject('sidebar.panellist', () => {
        let dispose = null;
        const sync = () => {
          const managed = typeof window !== 'undefined' && window.__DSH_WORKBENCH_ACTIVE__ === true;
          if (managed) {
            if (dispose) { try { dispose(); } catch {} dispose = null; }
          } else if (dispose === null) {
            dispose = ctx.slots.register({
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 5,
              label: () => t('panel.label'),
              locale: NS,
            }, SkillsPanelIcon);
          }
        };
        const onPresence = () => sync();
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('dsh-workbench:presence', onPresence);
        sync();
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('dsh-workbench:presence', onPresence);
          if (dispose) { try { dispose(); } catch {} dispose = null; }
        };
      });
    }

    const plugin = {
      inject: ['slots', 'locale'],
      apply,
    };
    // Test-only pure helpers and presentational components; not plugin API.
    Object.defineProperty(plugin, '__test', {
      enumerable: false,
      value: {
        zh,
        en,
        capabilityCellKey,
        capabilityCellTogglable,
        capabilityCellOverridden,
        capabilityCellReason,
        capabilityCellState,
        capabilityOriginLabel,
        capabilityErrorMessage,
        capabilityEngines,
        normalizeCapabilitiesPayload,
        applyCapabilitiesToggle,
        filterCapabilityGroups,
        capabilityVariantStats,
        capabilityGroupStats,
        capabilityGroupEngineStats,
        capabilityGroupsForEngine,
        capabilityQuickCounts,
        filterCapabilityGroupsByQuick,
        focusCapabilityDetail,
        buildToggleRequest,
        useCapabilitiesController,
        CapabilitiesPanel,
        CapabilityVariantCard,
      },
    });
    return plugin;
  },
});
