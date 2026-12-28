# 变更日志

## 0.3.1 — 2026-12-29

- 修复 v0.3.0 前端运行时回归（#27 / #28）：bundle 内 `ScopeSelect is not defined`，导致「导入」弹窗无法打开、「新建技能」编辑器崩溃。根因是 controls 模块的工厂解构遗漏了该名字；现有单测未覆盖这两条渲染路径。本次补齐解构、经 `__test` 导出并新增两条回归断言。
- 验证：`npm test` 69/69 通过；`node --check client.js` 通过；headless-Edge fixture 探针（`.skc-e2e/probe.mjs after`）全程通过，浏览器控制台无异常。

## 0.3.0 — 2026-12-29

- **移除 MCP 统一能力（#23 / #25）**：统一能力视图只保留跨引擎技能管理。删除 MCP 配置发现与 JSON/JSONC/TOML/YAML 子集解析器、传输指纹、DSH MCP 行收集与 `mcp__` 工具守卫；前端移除「技能/MCP」类型切换。破坏性变化：`GET /capabilities` 不再返回 `mcp` 数组，`POST /capabilities/toggle` 的 `kind` 仅接受 `"skill"`；旧 `policy.json` / `catalog.json` 中的 `mcp` 字段会被忽略并在下次写入时清除。
- **新增全局 / 项目双作用域（#24 / #26）**：新建、导入、克隆时可选写入全局技能库 `$DSH_HOME/skills` 或已注册 Workspace 项目根的 `.dsh/skills`；项目技能按项目隔离管理（可直接编辑、修复、删除），写入前重新校验 `workspacePath` 注册状态，且只写入该项目目录的直接子项。同名技能在两个作用域互不冲突，项目副本按 DSH 优先级规则覆盖全局副本。
- `GET /state` 新增 `workspaces` 列表与 `counts.project`；技能列表新增「项目技能」筛选，项目条目以 Workspace 名称为来源徽标；`POST /save` / `/import` / `/clone` 接受 `scope` 与 `workspacePath` 参数（文档见 docs/API.md）。
- 测试：移除 3 项 MCP 专项测试并更新项目技能只读断言，新增 3 项项目作用域测试（CRUD 与越权拒绝、嵌套 Workspace 共享项目根与无效条目修复、HTTP scope 流程）；全套 69 项通过。`npm run build:client` 产物同步，`node --check client.js` 与 `node --check index.js src/*.js` 通过。

## 0.2.3 — 2026-12-28

- 适配 DSH `0.4.0-rc.1`：`package.json` 的 `engines.dsh` 由 `^0.3.0-rc.5` 改为 `^0.4.0-rc.1`（#15），接受当前 `0.4.0-rc.1` 与正式 `0.4.0`，不再声明兼容 `0.3.x` 预发布；manifest 契约测试同步。需要 DSH `0.3.0-rc.5` 的用户继续使用 `0.2.2`。
- 对照安装内 v0.4.0-alpha.1 / alpha.2 / alpha.3 升级指南与 0.4.0-rc.1 官方源码完成只读审计：Workspace 已通过 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)` 读取主目录并保留 legacy 回退（`index.js`，后端测试已覆盖）；能力目录/策略、`agent/pre-step` 过滤与 `ctx.tools.guard`、`webServer` 路由、`configEditor`/`loader` 的 MCP 行、client `main` / `sidebar.panellist` 槽位与 locale API 在 0.4.0-rc.1 均保持兼容，无需源码改动。
- 验证：在 Node.js 22 运行全套 65 个测试通过（65 pass / 0 fail）；`node --check client.js`、`node --check index.js` 通过；用安装目录内真实的 `@deepseek-ai/dsh-app-boot@0.4.0-rc.1` `evaluatePluginCompatibility` 核对本版 manifest，runtime `0.4.0-rc.1` 与 `0.4.0` 均为 `COMPATIBLE`。未创建 GitHub Release/tag，未修改本机 profile 或 DSH 安装目录。
- 文档与发版元数据：`package.json` 版本升为 `0.2.3`，README 兼容基线与发布说明同步；`docs/VERIFICATION.md` 保留为历史记录。

## 0.2.2 — 2026-12-26

- 本版以 DSH `0.3.0-rc.5` 为适配基线，`engines.dsh` 为 `^0.3.0-rc.5`，包名保持 `@local/dsh-skills-console`、无运行时依赖。此前误发的 `0.4.0-alpha.2` 仅保留为不可变历史制品，不应用于 rc.5，请使用本版 `skills-v0.2.2` / `local-dsh-skills-console-0.2.2.tgz`。
- 保留原待发布的侧边栏修复：启用 Workbench 后侧边栏「技能库」入口保持显示，工作台首页卡片仍打开同一主面板；新增客户端注册回归覆盖 presence 事件不会注销入口。
- 保留面向新工作区 API 的前向兼容读取，并在 rc.5 缺少 `environments` 时回退 legacy `path`/`directory`/`root`；后端测试覆盖新旧两种宿主。
- 全套 65 个测试通过；验证环境为 DSH `0.3.0-rc.5`，不宣称支持 alpha.2。

## 0.4.0-alpha.2 — 2026-12-26（历史版本，已撤回，不适用于 rc.5）

- 修复启用 Workbench 后侧边栏看不到「技能库」的问题：移除插件在 Workbench presence 激活时主动注销 `sidebar.panellist` 注册的逻辑，侧边栏入口保持显示；工作台首页卡片仍指向同一主面板。
- 更新客户端注册回归测试，验证 Workbench 激活与 presence 事件不会注销侧边栏入口。
- 版本对齐 DSH 0.4.0-alpha.2：`package.json` 版本改为 `0.4.0-alpha.2`，`engines.dsh` 收紧为 `^0.4.0-alpha.2`；README 兼容说明与当前版本同步；保留 `@local/dsh-skills-console` 包名与无运行时依赖。
- 适配 Workspace 环境 API：`index.js` 读取工作区时优先用 `workspace.defaultEnvironmentId` 同步调用 `registry.environments.mainDirectory(id)` 取项目根；仅在旧宿主（无 `environments` 或解析失败）回退 `path`/`directory`/`root`。后端集成测试改用 alpha.2 假 Workspace，新增新 API 调用断言与 rc.5 回退场景；manifest 测试同步版本与 engines 期望。
- 本版全套 65 个测试通过。

## 0.2.1 — 2026-12-19

- 修复统一能力视图的单引擎体验：选择具体引擎后列表只保留该引擎有可切换项的组，组统计改为「本引擎：可切换 / 已启用」，类型计数和空态同步收窄；「全部引擎」明确标注为只读，选择具体引擎后才显示开关。
- 修正重复/合并文案：`duplicateCount` 表示同名配置位置数，徽标改为「同名 N 处」；仅当位置数大于变体数时才显示“同内容已合并显示”，同名异内容冲突不再被误称为已合并。
- 新增「全部 / 仅冲突 / 已改」快速筛选，可与搜索与引擎范围叠加；切到技能库再回来保留统一能力的类型、搜索、快速筛选、引擎选择、选中组与滚动位置，且不重复请求目录。
- 切换引擎后焦点移到首个可用开关（无开关时到详情标题）；保存中的行标记 `aria-busy`，toast 增加 `aria-atomic`。
- 全套测试 65 项通过；已安装并发布 `skills-v0.2.1`。

## 0.2.0 — 2026-12-19

- 新增「统一能力」控制台：同时盘点 DSH 与十个外部引擎（Claude Code、Codex、Pi、Antigravity、Grok Build、OpenCode、Kimi Code、ZCode、Oh My Pi、MiniMax Code）的技能和 MCP；按 LF 归一化内容哈希合并跨引擎重复技能，同名异内容/异指纹标冲突，同指纹 MCP 合并绑定。
- 新增 `GET /skills-console/api/capabilities` 与 `POST /skills-console/api/capabilities/toggle`，增加 `src/capabilities.js`、`src/capability-sources.js`、`src/enforcement.js`。策略以稀疏 `policy.json` 保存，原子写 `catalog.json` 供 harness 读取；首次读取保留各引擎当前有效集合为 baseline，切回 baseline 自动删除覆盖；MCP 配置的 env、headers、URL 查询串和密钥不落盘、不返回。
- 控制台新增按类型/搜索/11 引擎筛选、重复与冲突徽标、只读全引擎矩阵和单引擎开关；不可控与不支持的单元格显示原因且不可点。原技能库编辑器在视图切换时保持挂载，不丢草稿。
- 新界面为控件不足的 ACP 原生技能/MCP 明确显示只读；Claude/Codex/Pi 原生项可控。DSH 侧用 prepended `agent/pre-step` 过滤技能目录/调用并重写目录消息，用 `ctx.tools.guard` 拦截被关闭的 `skill` 与 `mcp__<server>__*` 工具。
- DSH 自有技能（含虚拟/内置）在 11 个引擎上全部可切换；Claude/Codex/Pi 的内置技能也可切换；只有无法隔离的 ACP 原生发现项保持只读。
- 测试：新增 capabilities、client-capabilities、enforcement 套件；全套 63 项通过。

## 0.1.1 — 2026-12-18

- 纳入已合并的 #8：只读技能元数据列表显示真实技能路径并回退来源标签，不再把所有注册表技能都显示成当前工作区路径；补充 `docs/SKILLS-REVIEW.md` 与 README 说明。
- 作为 Workbench 受管目录的最新发布资产，包含 0.1.0 的 Workbench 交接（侧栏收起、presence 测试、仓库/许可/变更日志）。

## 0.1.0 — 2026-12-18

- 首个受管发布：Skills 控制台（`技能库`）支持新建、编辑、导入、导出、删除、只读来源克隆与异常技能修复提示。
- 与 Workbench 交接：Workbench 启用时收起独立侧栏入口，由工作台首页卡片与插件管理打开；停用 Workbench 时恢复独立侧栏入口。
- 补充标准仓库元数据、MIT 许可与发布资产 `local-dsh-skills-console-0.1.0.tgz`（tag `skills-v0.1.0`）。
