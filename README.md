# Skills 控制台（@local/dsh-skills-console）

在 DSH 侧边栏添加一个 **技能库 / Skills** 入口：管理本地技能库与项目技能，统一盘点 DSH 和十个外部引擎的技能，按引擎开启或关闭并避免重复。数据只在本机读写，不访问网络，也没有任何运行时依赖。

[![repo-check](https://github.com/XiaoleC05/dsh-skills/actions/workflows/repo-check.yml/badge.svg)](https://github.com/XiaoleC05/dsh-skills/actions/workflows/repo-check.yml)
![状态](https://img.shields.io/badge/status-%E5%8F%AF%E7%94%A8-blue)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

[快速开始](#快速开始) · [核心功能](#核心功能) · [项目结构](#项目结构) · [本地开发与验证](#本地开发与验证) · [文档与反馈](#文档与反馈) · [许可](#许可)

![Skills Console 预览：技能库 + 统一能力](docs/assets/preview-library.png)

---

## 简介

Skills Console 把「保存 / 导入 / 导出 / 管理技能」集中到一个侧边栏可见的控制台里，沿用 DSH 自己的文件系统技能约定，不创建第二套存储或索引：保存后的文件就是 DSH 读取的文件，停用插件不影响已有技能。它同时提供跨引擎「统一能力」视图，盘点 DSH 与十个外部引擎（Claude Code、Codex、Pi、Antigravity、Grok Build、OpenCode、Kimi Code、ZCode、Oh My Pi、MiniMax Code）的技能，并按引擎写入稀疏开关策略供 harness 执行。明确边界：本插件不管理 MCP（0.3.0 起移除），也不修改任何引擎的原生配置文件。

## 核心功能

| 能力 | 说明 |
| --- | --- |
| 侧边栏入口 | 注册全局面板 `技能库`（英文界面为 `Skills`）；点击打开主区域控制台，与 DSH 主题、明暗模式和中文/英文界面一致。Workbench 启用时侧边栏入口保持显示，工作台首页的 **技能库** 卡片也可打开同一面板。 |
| 双作用域 | 新建、导入和克隆时可选写入位置：**全局技能库** `$DSH_HOME/skills`（对所有会话可用）或某个已注册 Workspace 的 **项目技能** 目录 `<项目根>/.dsh/skills`（按项目隔离，只对该项目生效；同名时项目技能优先于全局库）。项目技能可直接编辑、修复和删除，写入前会重新校验 `workspacePath` 注册状态，且只写入该项目目录的直接子项。 |
| 浏览与筛选 | 列出本地技能库、项目技能、用户 `.agents` 目录、内置技能和注册表额外来源；可按“全部 / 技能库 / 项目技能 / 其他来源 / 需修复”筛选，支持按名称、描述、来源搜索。 |
| 保存与编辑 | 新建或编辑技能；表单模式编辑 name、description、whenToUse、指令正文和两个调用开关；源文件模式直接编辑完整 `SKILL.md`。支持 `Ctrl/⌘ + S` 保存、未保存提示和放弃确认；草稿自动备份在浏览器 `localStorage`，可恢复。 |
| 管理 | 修改技能名（对应目录/文件会跟随规则处理）、删除整个技能目录（含资源）、查看是否被同名高优先级技能覆盖、定位技能文件路径。 |
| 导入 | 支持带 YAML frontmatter 的 `.md` / `.markdown`（包括 `SKILL.md`）和单技能 `.zip`。ZIP 会保留 `scripts/`、`references/`、`assets/` 等资源；同名时可选跳过、覆盖或自动重命名。 |
| 导出 | 将任何有效技能导出为 ZIP，内部为一个 `<skill-name>/` 根目录，包含 `SKILL.md` 及资源文件。 |
| 只读来源 | 用户 `.agents` 目录、项目 `.agents/skills`、内置包等来源只读可预览、可导出。点击 **复制到技能库** 会立即完整克隆为一个本地技能（自动 `<name>-copy` 递增命名），保留资源与未知 frontmatter。 |
| 异常可见 | 缺少 `SKILL.md`、frontmatter 无效或调用开关非法的条目仍会列出并标记“需修复”，可在源文件中修正或删除；外部来源的坏条目会被跳过。 |
| 统一能力（跨引擎） | 同时盘点 DSH 与十个外部引擎的技能：同名同内容合并绑定，同名异内容标冲突；按引擎给出 `supported / controllable / baseline / enabled`，开关写入稀疏 `policy.json` 并由 harness 读取 `catalog.json`。 |

![新建技能：保存位置选择](docs/assets/preview-new-skill.png)

## 快速开始

### 前置条件

- DeepSeek Harness `^0.4.0-rc.1`（目标基线 `0.4.0-rc.1`，接受当前 `rc.1` 与正式 `0.4.0`；DSH `0.3.0-rc.5` 请用已发布的 `0.2.2`）。当前版本 `0.3.1`。
- 本地开发需要 Node.js 22；插件本身零依赖，安装无需构建。

### 安装到当前 DSH

插件已作为本地目录 bundle 安装到 desktop profile 时，刷新页面即可在侧边栏看到 **技能库**。在其他环境安装：

- 在 DSH 的 **插件（Plugins）** 页面选择 **添加插件**，填入本仓库的绝对路径（或当前仓库所在路径）。
- 也可以交给 DSH 的 `plugin_manager` 安装本地 bundle。不要手工改 profile 的 `package.json` 或 `cordis.patch.yml`。

停用或卸载插件不会删除 `$DSH_HOME/skills` 中已经保存的技能。

### 使用

1. 在 DSH 侧边栏点击 **技能库**（英文：**Skills**）。左侧列表加载技能库与其他来源，右侧默认选中第一个可用技能。
2. 点击右上角 **新建技能** 或 **导入**（或从列表选择技能）。新建/导入时用「保存位置」选择写入全局技能库或某个项目的 `.dsh/skills`。
3. 编辑技能后点击 **保存**。技能写入所选作用域目录，DSH 的文件系统技能提供者会在下一次技能目录读取中发现它（通常无需重启）。
4. 要统一管理跨引擎技能，切到页首的 **统一能力**：选一个引擎，在右侧变体卡中切换开关。首次读取保留各引擎当前有效集合为 baseline；改回 baseline 会删除覆盖记录。没有开关的格子是只读/不支持，不表示已生效。

![导入：保存位置与同名策略](docs/assets/preview-import.png)

其余操作：

- **导出 ZIP**：位于本地技能或有预览的只读技能详情右上角；无效条目不能导出。
- **删除**：本地/项目技能可删；弹出确认框并说明删除路径，确认后删除整个技能目录或扁平文件，不可撤销。
- **复制到技能库**：只读技能详情右上角；立即写入一个新的本地技能目录（自动 `<name>-copy` 命名），完成后自动选中供继续编辑。
- **源文件** 标签：直接编辑完整 `SKILL.md`。保存前服务端重新校验 name、description 与调用开关。

### Workbench 受管发布

本仓库以 `skills-v<version>` 为 tag、`local-dsh-skills-console-<version>.tgz` 为 Release 资产；当前版本 `0.3.1` 对应 tag `skills-v0.3.1`、资产 `local-dsh-skills-console-0.3.1.tgz`，面向 DSH `^0.4.0-rc.1`。`0.2.2` 保留为 DSH `0.3.0-rc.5` 基线版本。Workbench 的受管目录条目是 `skills`，面板 id 为 `skills-console`。

![统一能力：全部引擎只读矩阵](docs/assets/preview-capabilities.png)

## 技能格式与存储位置

DSH 的文件系统技能提供者发现两种形式：

- 目录 bundle：`<skills-root>/<folder>/SKILL.md`，可带任意资源文件。
- 扁平文件：`<skills-root>/<name>.md`。

`SKILL.md` 开头必须是 YAML frontmatter（`name` 必填，仅小写字母、数字和连字符，不能是 Windows 保留设备名；`description` 必填非空；`whenToUse` 可选；`disable-model-invocation` / `user-invocable` 控制两个调用开关）。未知顶层 frontmatter 字段在表单保存时按原块保留；源文件保存原样保留全文（规范化为 LF 并在末尾补换行）。

技能是否生效还取决于 DSH 的来源优先级：项目 `.dsh/skills` > 项目 `.agents/skills` > 自定义目录 > 用户 `$DSH_HOME/skills` > 用户 `.agents/skills` > 内置。控制台会在本地技能被更高优先级同名技能覆盖时显示“被覆盖”。

写入目标只有两处：全局库 `$DSH_HOME/skills`（`DSH_HOME` 未设置时为 `~/.dsh/skills`）与已注册 Workspace 项目根的 `.dsh/skills`（项目根为最近的含 `.git` 的祖先目录，与 `dsh-skill-filesystem` 一致）。只读来源：项目 `.agents/skills`、`$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`）、`$DSH_BUNDLED_SKILL_DIR`（若设置）以及注册表/运行时技能（仅预览和导出）。

可选 Host 配置项（由 `cordis.patch.yml` 的 config 传入）：`libraryDir`、`dshHome`、`agentsHome`、`bundledSkillDir`、`storageDir`、`engineRoots`、`dshProfileDir`。

## 统一能力（跨引擎技能）

- 接口：`GET /skills-console/api/capabilities` 返回分组视图（每个变体的 `engines` 含 11 个引擎的 `{ supported, controllable, baseline, enabled, overridden, reason? }`）；`POST /skills-console/api/capabilities/toggle` 提交 `{ kind: "skill", variantId, engine, enabled }`。两者与其他接口共用 owner-only、同源与 JSON 校验。
- 存储：默认 `<DSH_HOME>/storages/dsh-skills-console/`。`policy.json` 只保存与 baseline 不同的格子；`catalog.json` 是供 harness 读取的扁平变体快照。写入通过 Promise 队列串行，临时文件 + 原子重命名。
- 引擎根：Host 配置 `engineRoots` 可按引擎覆盖。默认自动发现 `CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`PI_CODING_AGENT_DIR`、`KIMI_CODE_HOME`、`GROK_HOME`、`DSH_PROFILE_DIR/pi-agent`、`~/.minimax`、`~/.gemini/antigravity-cli`（或 `~/.cc-switch/settings.json` 的 `agyConfigDir`）、`~/.config/opencode`、`~/.omp/agent`、`~/.zcode`。
- 生效范围：DSH 原生会话用 prepended `agent/pre-step` 过滤技能目录/调用并用 `ctx.tools.guard` 拦截被关闭的 `skill` 调用；外部引擎由 harness 读取 `catalog.json` 注入统一技能段落（Claude：`--disable-slash-commands`；Codex：`-c skills.include_instructions=false`；Pi：`--skill <path>` 白名单），新会话生效。ACP 七引擎的原生发现无法可靠隔离，对应格子为 `controllable: false, reason: "native-discovery"`。
- 字段、哈希、合并、基线与 `reason` 代码见 [docs/CAPABILITIES.md](docs/CAPABILITIES.md)；HTTP 字段与错误码见 [docs/API.md](docs/API.md)。

![统一能力：按引擎开关](docs/assets/preview-engine.png)

## 导入与导出规则

- **Markdown 导入**：`.md` / `.markdown` 需带有效 frontmatter；导入后统一保存为 `<目标>/<final-name>/SKILL.md`。
- **ZIP 导入**：每个 ZIP 仅支持一个技能，`SKILL.md` 在压缩包根目录或唯一外层文件夹内；该技能根下全部资源都会导入。
- **大小与安全限制**：上传文件最大 10 MiB；ZIP 最多 200 个条目、解压后总计 30 MiB、单文件 10 MiB。拒绝加密条目、符号链接、路径穿越、绝对路径、盘符/ADS 冒号、Windows 保留名、非法文件名字符等；只支持 stored / deflate，压缩数据用有界解压并校验 CRC32。
- **同名处理**（按所选作用域判定）：跳过 / 覆盖（误占路径返回冲突，不会误删）/ 自动重命名 `<name>-2`、`<name>-3`…。
- **导出 ZIP**：根目录为 `<name>/`，UTF-8 文件名，deflate 压缩；跳过符号链接与垃圾文件；最多 400 个文件、总计 50 MiB。

## 权限与隐私

- UI 只通过同源 `/skills-console/api` 访问 Host，不向任何外部地址发请求，不加载远程脚本/字体/CDN。
- 路由要求 DSH 已认证的 live Peer，并额外要求 `peer.principal.kind === 'owner'`；仅本地 owner 可用。POST 还要求 `application/json` 并拒绝跨源。
- 客户端从不传任意文件路径给读写接口：读/导出用不透明技能 ID，服务端重新校验；所有写操作在进程内串行执行，`SKILL.md` 用同目录临时文件 + 原子重命名写入；删除仅能作用于目标作用域的直接子项。
- 插件不读取凭据、会话内容或无关目录；只扫描展示用技能目录与当前工作区路径。外部引擎配置只读，本包不写回。

## 已知边界

- 编辑目标只有全局库与项目 `.dsh/skills` 两处；其他来源只读，不会修改项目仓库里的 `.agents/skills`。
- 每个 ZIP 只导入一个技能；ZIP64、加密 ZIP、符号链接不支持。
- 结构化保存只改写受管字段，未知 frontmatter 块原样保留；YAML 注释排版可能在结构化保存时移动受管字段，源文件模式可保留原文。
- 后端导出会跳过符号链接；带有符号链接资源的技能导出后不会包含链接目标。
- 控制台依赖 DSH 的 HTTP Web 服务路由；非 HTTP 的静态壳环境会给出连接失败提示。
- 未保存草稿保存在本机浏览器 `localStorage`（键前缀 `dsh.skillsConsole.draft.v1:`）；外部修改覆盖同一技能后，旧草稿会因基线时间不匹配被忽略。
- 外部引擎的已打开会话在打开时快照技能目录；关闭某项或启用跨引擎技能后需要新会话才生效。DSH 技能过滤在下一步生效。

## 项目结构

| 路径 | 职责说明 |
| --- | --- |
| `index.js` | Host 入口：注册 `/skills-console/api` 路由、pre-step 过滤与工具守卫 |
| `src/service.js` | 技能库发现、全局/项目双作用域 CRUD、导入导出、冲突与原子写 |
| `src/capability-sources.js` | 跨引擎技能发现、哈希与引擎根解析 |
| `src/capabilities.js` | 统一能力解析、稀疏 policy、catalog.json 与 toggle |
| `src/enforcement.js` | catalog 读取、pre-step 消息过滤与工具守卫判定 |
| `src/http.js` | owner-only HTTP 接口适配 |
| `src/frontmatter.js` / `src/zip.js` | SKILL.md 解析校验、零依赖 ZIP 读写与安全校验 |
| `client-src/` → `client.js` | 前端源码与 DSH Web 加载的单文件产物（由 `npm run build:client` 生成） |
| `locale/{zh,en}.json` | 插件显示元数据与界面文案 |
| `test/` | node:test 自动化测试（含 client.js 与源码一致性检查） |
| `docs/` | API / CAPABILITIES 契约、验证记录与仓库规则集文档 |
| `skills/awesome-design-md/` | 仓库附带技能资产（非插件运行时代码） |
| `.github/workflows/repo-check.yml` | 仓库基线与自动验证门禁 |

## 本地开发与验证

```bash
# 更新前端发布文件（修改前端源码或文案后）
npm run build:client

# 全部测试（包含 client.js 与源码一致性检查）
npm test

# 也可以分开运行
node --test test/backend.test.js
node --test test/capabilities.test.js
node --test test/client-capabilities.test.js

# 语法与同步检查
node --check client.js
node scripts/build-client.mjs --check
```

环境基线为 Node.js 22；仓库零运行时依赖，无需 `npm install`。仓库附带技能的再生成：`node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md-checkout>`。

## 仓库附带技能：awesome-design-md

`skills/awesome-design-md/` 是从 [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md)（快照 commit `f263c872e7ca1d41581cfee762df0017ce9018cc`）转换出的规范 DSH skill：精简入口 + 19 卡快速参考 + 134 份设计系统分析 + 许可文件。技能评价与整理记录见 [docs/SKILLS-REVIEW.md](docs/SKILLS-REVIEW.md) 与 [docs/SKILL-REVIEW.md](docs/SKILL-REVIEW.md)。

![统一能力：深色主题](docs/assets/preview-capabilities-dark.png)

## 文档与反馈

- 当前状态：可用（维护中）。
- 接口契约：[docs/API.md](docs/API.md)；统一能力契约：[docs/CAPABILITIES.md](docs/CAPABILITIES.md)；验证记录：[docs/VERIFICATION.md](docs/VERIFICATION.md)；分支规则集定义：[docs/ruleset-main.json](docs/ruleset-main.json)。
- 问题反馈：请通过 [GitHub Issues](https://github.com/XiaoleC05/dsh-skills/issues) 提交。
- 工作约定：改动经分支 + PR 交付（`repo-check` 为必需状态检查）；CHANGELOG 随版本更新，Release 以 `skills-v<version>` 打 tag。

![技能库：深色主题](docs/assets/preview-library-dark.png)

## 许可

本项目采用 [MIT License](LICENSE) 开源。仓库附带的 `skills/awesome-design-md/` 遵循其自身的许可与第三方声明（见该目录内 `LICENSE`、`THIRD_PARTY_NOTICES.md`）。
