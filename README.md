# Skills 控制台（@local/dsh-skills-console）

在 DSH 侧边栏添加一个 **技能库 / Skills** 入口，打开后是本地技能与跨引擎能力的控制台：管理本地 skills，统一查看 DSH 和十个外部引擎的技能与 MCP，按引擎开启或关闭并避免重复。数据只在本机读写，不访问网络，也不需要任何运行时依赖。

适配的 DSH 版本：`^0.4.0-rc.1`（目标基线 DSH 0.4.0-rc.1，接受当前 `0.4.0-rc.1` 与正式 `0.4.0`；本仓库测试在 Node.js 22 通过）。当前版本 `0.2.3`。DSH `0.3.0-rc.5` 基线请继续使用已发布的 `0.2.2`；此前误发的 `0.4.0-alpha.2` 仅保留为历史版本，不适用于 rc.1 或正式 `0.4.0`。

## 功能

| 能力 | 说明 |
| --- | --- |
| 侧边栏入口 | 注册全局面板 `技能库`（英文界面为 `Skills`），只作为侧边栏全局面板项出现；点击打开主区域控制台。不会在界面左下角额外显示入口。与 DSH 主题、明暗模式和中文/英文界面一致。Workbench 启用时侧边栏入口仍保持显示，工作台首页的 **技能库** 卡片也可打开同一面板。 |
| 浏览与筛选 | 列出本地技能库、工作区技能、用户 `.agents` 目录、内置技能和注册表额外来源；可按“全部 / 技能库 / 其他来源 / 需修复”筛选，支持按名称、描述、来源搜索。 |
| 保存与编辑 | 新建或编辑本地技能；表单模式编辑 name、description、whenToUse、指令正文和两个调用开关；源文件模式直接编辑完整 `SKILL.md`。支持 `Ctrl/⌘ + S` 保存、未保存提示和放弃确认。未保存的草稿会按技能自动备份在浏览器 `localStorage`，重新打开对应技能（或再次点击“新建技能”）时可恢复；保存、重置或确认放弃更改时清除。 |
| 管理 | 修改技能名（对应目录/文件会跟随规则处理）、删除整个技能目录（含资源）、查看是否被同名高优先级技能覆盖、定位技能文件路径。 |
| 导入 | 支持带 YAML frontmatter 的 `.md` / `.markdown`（包括 `SKILL.md`）和单技能 `.zip`。ZIP 会保留 `scripts/`、`references/`、`assets/` 等资源；同名时可选跳过、覆盖或自动重命名。 |
| 导出 | 将任何有效技能导出为 ZIP，内部为一个 `<skill-name>/` 根目录，包含 `SKILL.md` 及资源文件。 |
| 只读来源 | 工作区、用户目录、内置包等来源只读可预览、可导出。点击 **复制到技能库** 会立即完整克隆为一个本地技能（自动使用 `<name>-copy` 或递增后缀），保留资源文件、未知 frontmatter 与正文，然后可直接编辑。 |
| 异常可见 | 技能库中缺少 `SKILL.md`、frontmatter 无效或调用开关非法的条目仍会列出并标记“需修复”，可在源文件中修正或删除；外部来源的坏条目会被跳过。 |
| 统一能力（跨引擎） | 同时盘点 DSH、Claude Code、Codex、Pi、Antigravity、Grok Build、OpenCode、Kimi Code、ZCode、Oh My Pi、MiniMax Code 的技能与 MCP：同名同内容合并绑定，同名异内容/异指纹标冲突；按引擎给出 `supported / controllable / baseline / enabled`，开关写入稀疏 `policy.json` 并由 harness 读取 `catalog.json`。MCP 的 env、headers、URL 参数与密钥不写入、不输出。 |
| 按引擎生效 | 控制台顶部切换「技能库 / 统一能力」。统一能力里可按技能或 MCP、名称、11 个引擎以及「全部 / 仅冲突 / 已改」快速筛选；选「全部引擎（只读）」看只读矩阵，选具体引擎后列表只显示该引擎有可切换项的组，并只给 `supported && controllable` 单元格显示开关。首次读取保留各引擎当前有效集合为 baseline；改回 baseline 会删除对应覆盖记录。 |

## 使用

1. 在 DSH 侧边栏点击 **技能库**（英文：**Skills**）。
2. 首次打开时，左侧列表加载技能库与其他来源；右侧默认选中第一个可用技能。
3. 点击右上角 **新建技能** 或 **导入**，或从列表选择技能。
4. 编辑本地技能后点击 **保存**。技能写入 `$DSH_HOME/skills/<name>/SKILL.md`，DSH 的文件系统技能提供者会在监视到变化后的下一次技能目录读取中发现它（通常无需重启）。
5. 要统一管理技能和 MCP，切到页首的 **统一能力**。首次打开会扫描 DSH 与十个外部引擎，生成能力目录；选择「技能」或「MCP」，再选一个引擎，在右侧变体卡中切换。没有开关的格子是只读/不支持，不表示已生效。
6. 其余操作：
   - **导出 ZIP**：位于本地技能或有预览的只读技能详情右上角；无效条目不能导出。
   - **删除**：仅本地技能可删；弹出确认框并说明删除路径，确认后删除整个技能目录或扁平文件，不可撤销。
   - **复制到技能库**：只读技能详情右上角；立即写入一个新的本地技能目录，自动命名为 `<name>-copy`（如果已存在则尝试 `<name>-copy-2` 等）。`scripts/`、`references/`、`assets/` 等资源与未知 frontmatter 原样保留，只有 `name` 字段按新名称更新；完成后面板自动选中新技能供继续编辑。
   - **源文件** 标签：直接编辑完整 `SKILL.md`。保存前服务端重新校验 name、description 与调用开关。

### 安装到当前 DSH

插件已作为本地目录 bundle 安装到 desktop profile 时，刷新页面即可在侧边栏看到 **技能库**。在其他环境安装：

- 在 DSH 的 **插件（Plugins）** 页面选择 **添加插件**，填入本目录的绝对路径 `D:\05_Code\dsh-skills`（或当前仓库所在路径）。
- 也可以交给 DSH 的 `plugin_manager` 安装本地 bundle。不要手工改 profile 的 `package.json` 或 `cordis.patch.yml`。

停用或卸载插件不会删除 `$DSH_HOME/skills` 中已经保存的技能。

### Workbench 受管发布

本仓库以 `skills-v<version>` 为 tag、`local-dsh-skills-console-<version>.tgz` 为 Release 资产；当前版本 `0.2.3` 对应 tag `skills-v0.2.3`、资产 `local-dsh-skills-console-0.2.3.tgz`，面向 DSH `^0.4.0-rc.1`。`0.2.2` 保留为 DSH `0.3.0-rc.5` 基线版本（tag `skills-v0.2.2`、资产 `local-dsh-skills-console-0.2.2.tgz`）。Workbench 的受管目录条目是 `skills`，面板 id 为 `skills-console`；启用 Workbench 时首页卡片与侧边栏入口都打开同一面板。

## 技能格式

DSH 的文件系统技能提供者发现两种形式：

- 目录 bundle：`<skills-root>/<folder>/SKILL.md`，可带任意资源文件。
- 扁平文件：`<skills-root>/<name>.md`。

`SKILL.md` 开头必须是 YAML frontmatter：

```markdown
---
name: code-review
description: Review a change for correctness, edge cases, and missing tests.
whenToUse: Before opening a pull request.
disable-model-invocation: false
user-invocable: true
---

## Steps

1. Read the diff and list behavior changes.
2. Check tests for each changed branch.
3. Report findings by severity with file references.
```

- `name`：必填，只能是小写字母、数字和连字符（`^[a-z0-9]+(?:-[a-z0-9]+)*$`），不能是 Windows 保留设备名（`con`、`prn`、`aux`、`nul`、`com1`–`com9`、`lpt1`–`lpt9`）。
- `description`：必填，非空。
- `whenToUse`：可选。
- `disable-model-invocation: true`：允许模型调用开关关闭时写入；关闭后模型目录不显示该技能。
- `user-invocable: false`：允许用户调用开关关闭时写入；关闭后 `/` 菜单不显示该技能。
- 未知顶层 frontmatter 字段（例如 `metadata`）在表单保存已有技能时按原块保留；源文件保存原样保留全文（规范化为 LF 并在末尾补换行）。
- 技能是否生效还取决于 DSH 的来源优先级：项目 `.dsh/skills` > 项目 `.agents/skills` > 自定义目录 > 用户 `$DSH_HOME/skills` > 用户 `.agents/skills` > 内置。控制台会在本地技能被更高优先级同名技能覆盖时显示“被覆盖”。

### 技能库位置

默认写入 `$DSH_HOME/skills`（`DSH_HOME` 未设置时为 `~/.dsh/skills`）。只读来源包括：

- 每个已注册 Workspace 对应项目根的 `.dsh/skills` 与 `.agents/skills`（项目根为最近的含 `.git` 的祖先目录，与 `dsh-skill-filesystem` 一致）。
- `$DSH_AGENTS_HOME/skills`（默认 `~/.agents/skills`）。
- `$DSH_BUNDLED_SKILL_DIR`（若设置）。
- `ctx.skills.snapshot()` 返回、但不在上述目录中的注册表/运行时技能（仅只读预览和导出）。

可选 Host 配置项（由 `cordis.patch.yml` 的 config 传入）：`libraryDir`、`dshHome`、`agentsHome`、`bundledSkillDir`、`storageDir`、`engineRoots`、`dshProfileDir`。不配置时使用上面的环境默认值。

## 统一能力后端（技能 / MCP）

- 接口：`GET /skills-console/api/capabilities` 返回分组视图（每个变体的 `engines` 含 11 个引擎的 `{ supported, controllable, baseline, enabled, overridden, reason? }`）；`POST /skills-console/api/capabilities/toggle` 提交 `{ kind, variantId, engine, enabled }`。两者与其他接口共用 owner-only、同源与 JSON 校验。
- 存储：默认 `<DSH_HOME>/storages/dsh-skills-console/`，可用 Host 配置 `storageDir` 覆盖。`policy.json` 只保存与 baseline 不同的格子（回到 baseline 即删除）；`catalog.json` 是供 harness 读取的扁平变体快照（每次读取与 toggle 后落盘）。写入通过 Promise 队列串行，临时文件 + 原子重命名。
- 引擎根：Host 配置 `engineRoots` 可按引擎覆盖（目录字符串；`null`/`false` 停用该引擎）。默认自动发现 `CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`PI_CODING_AGENT_DIR`、`KIMI_CODE_HOME`、`GROK_HOME`、`DSH_PROFILE_DIR/pi-agent`、`~/.minimax`、`~/.gemini/antigravity-cli`（或 `~/.cc-switch/settings.json` 的 `agyConfigDir`）、`~/.config/opencode`、`~/.omp/agent`、`~/.zcode`。
- DSH 来源：技能来自当前 `SkillConsoleService.getState()`（文件型按其 `SKILL.md` 计算哈希，虚拟技能无 `path`、`virtual: true`）；DSH MCP 行优先取宿主 `configEditor`/`loader` 的 entries，取不到时回退解析 `<DSH_PROFILE_DIR>/cordis.patch.yml`，失败则为空且不影响其他引擎。
- 字段、哈希、合并、基线、可切换规则与 `reason` 代码见 [docs/CAPABILITIES.md](docs/CAPABILITIES.md)；HTTP 字段与错误码见 [docs/API.md](docs/API.md)。

### 统一能力的生效范围

- **DSH 原生**：插件用 `ctx.on('agent/pre-step', …, { prepend: true })` 过滤技能目录与斜杠技能注入，并用 `ctx.tools.guard` 拦截被关闭的 `skill` 调用和 `mcp__<server>__*` 工具。DSH 自身技能与经 DSH 桥接的 MCP 开关在下一步生效。
- **外部引擎的 DSH 能力**：harness 读取 `catalog.json`，按引擎裁剪 `dsh` 回环 MCP 工具、移除未过滤技能目录，并把启用的技能以统一段落注入 instructions。适用于全部外部引擎，新会话生效。
- **Claude Code / Codex / Pi**：harness 适配器读取同一策略，分别隔离原生技能与 MCP（Claude：`--disable-slash-commands` + `--strict-mcp-config`；Codex：`-c skills.include_instructions=false` + 逐项禁用原生 MCP；Pi：`--skill <path>` 白名单与临时扩展注册选中的 MCP）。修改后需新开引擎会话。
- **ACP 七引擎**：其原生发现无法可靠隔离，原生技能 / 原生 MCP 显示为只读（`controllable: false`, `reason: "native-discovery"`）；它们仍可通过统一 instructions 获得启用的通用技能，并通过 DSH 桥接获得/关闭 DSH MCP。
- **隐私**：能力目录只落盘名称、传输、单向指纹、来源路径、描述与开关状态；原生 MCP 的 env、headers、完整参数和 URL 查询串不会进入 API 响应、`policy.json` 或 `catalog.json`。适配器在内存中按需读取原生配置，生成的临时 MCP 配置以 0600 权限写入并在会话关闭时删除。

## 导入与导出规则

- **Markdown 导入**：`.md` / `.markdown` 文件需带有效 frontmatter；导入后统一保存为 `<libraryDir>/<final-name>/SKILL.md`，可带正文。
- **ZIP 导入**：每个 ZIP 仅支持一个技能。`SKILL.md` 可在压缩包根目录，或在唯一一个外层文件夹内；该技能根下的全部资源都会导入。普通扁平 `.md` 技能请直接按 Markdown 导入。
- **大小与安全限制**：上传文件最大 10 MiB；ZIP 最多 200 个条目、解压后总计 30 MiB、单文件 10 MiB。拒绝加密条目、符号链接、路径穿越（`..`）、绝对路径、盘符/ADS 冒号、控制字符、Windows 保留名、非法文件名字符（`< > " | ? *`）、尾随点/空格和重复路径；只支持 stored / deflate，不支持 ZIP64。压缩数据用有界解压并校验 CRC32，防止 zip bomb。
- **同名处理**：同名判定同时看 frontmatter `name` 和目标目录 `<libraryDir>/<name>`。
  - 跳过：不改动已有技能，返回 `skipped`。
  - 覆盖：删除技能库中同名技能后写入；若目标目录被一个不相关的、非同名的条目占用，返回冲突，不会误删。
  - 自动重命名：依次尝试 `<name>-2`、`<name>-3`…，并同步改写 frontmatter `name`，其余未知字段与正文保留。
- **导出 ZIP**：根目录为 `<name>/`，UTF-8 文件名，deflate 压缩；跳过符号链接以及 `.DS_Store`、`Thumbs.db`、`__MACOSX` 等垃圾文件。有效技能才能导出；最多 400 个文件、总计 50 MiB。

接口与数据形状见 [docs/API.md](docs/API.md)；验证记录与本机未做的实点检查见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## 权限与隐私

- UI 只通过同源 `/skills-console/api` 访问 Host，不向任何外部地址发请求，不加载远程脚本/字体/CDN。
- 路由要求 DSH 已认证的 live Peer，并额外要求 `peer.principal.kind === 'owner'`；仅本地 owner 可用。POST 还要求 `application/json` 并拒绝跨源 `Origin` / `Sec-Fetch-Site`。
- 客户端从不传任意文件路径给读写接口。读/导出用不透明的技能 ID，并在服务端重新校验（库内只接受单段直接子项；外部文件必须出现在最新发现结果中；注册表技能必须能通过注册表重新取到）。
- 所有写操作在进程内串行执行；`SKILL.md` 用同目录临时文件 + 原子重命名写入。删除仅能作用于技能库直接子项，并且只删该技能自己的目录/文件。
- 插件不读取凭据、会话内容或无关目录；只扫描展示用技能目录与当前工作区路径。所有操作结果、错误提示在界面内显示。
- 统一能力只输出名称、传输、单向指纹（SHA-256 前 16 位）、标签、来源路径与开关状态；MCP 的 `env`、headers、URL 用户名/查询串/片段与完整参数不进入任何响应或落盘文件。外部引擎配置只读，本包不写回。

## 已知边界

- 只有 `$DSH_HOME/skills` 是编辑目标；其他来源只读。不会修改项目仓库里的技能。
- 每个 ZIP 只导入一个技能；ZIP64、加密 ZIP、符号链接不支持。
- 结构化保存只会改写受管字段，未知 frontmatter 块原样保留；但源文件中的 YAML 注释排版可能在结构化保存时移动/重新生成受管字段，源文件模式可保留原文。
- 后端导出会跳过符号链接；因此带有符号链接资源的技能导出后不会包含链接目标。
- 控制台依赖 DSH 的 HTTP Web 服务路由。若将插件用于非 HTTP 的静态壳环境，API 不可达，界面会给出连接失败提示。
- 未保存草稿保存在本机浏览器的 `localStorage`（键前缀 `dsh.skillsConsole.draft.v1:`）。外部修改或导入覆盖了同一技能后，旧草稿会因基线时间不匹配而被忽略，不会套用到新内容上。切换 DSH 全局面板会卸载控制台页面；返回后重新选中对应技能或新建入口时会自动恢复未保存草稿。
- ACP 七引擎（Antigravity、Grok Build、OpenCode、Kimi Code、ZCode、Oh My Pi、MiniMax Code）的原生技能/原生 MCP 由各引擎自己发现，适配器无法可靠隔离，因此对应格子为 `supported: true, controllable: false, reason: "native-discovery"`；控制台只展示并记录策略。真正的过滤/注入由 harness 与引擎适配器读取 `catalog.json` 执行。
- 外部引擎的已打开会话在打开时快照技能与原生 MCP 配置；关闭某项或启用跨引擎技能后需要新会话才生效。DSH 技能过滤、DSH MCP 桥接过滤在下一步/下次桥接请求生效。
- Pi 的 `builtin:mcp` 会自动发现 DSH Pi agent 目录中的 `mcp.json`；当前该目录没有此文件。若以后放入，文件内的未勾选 MCP 不受本策略阻止，应只写入需要启用的条目。
- 外部引擎的 TOML/YAML/JSONC 解析覆盖常见的 `mcp_servers` / `mcpServers` / `mcp` 结构；非标准配置或加密/二进制配置会被跳过（该引擎为空），不影响其他引擎。DSH MCP 行在宿主 entries 与 profile patch 都不可用时为空。

## 仓库附带技能：awesome-design-md

`skills/awesome-design-md/` 是从 [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md)（快照 commit `f263c872e7ca1d41581cfee762df0017ce9018cc`）转换出的规范 DSH skill：

- [SKILL.md](skills/awesome-design-md/SKILL.md)：精简入口与工作流（快速路由 → 阅读对应 DESIGN.md → 提取设计 brief → 实现 → 验证）
- [references/quick-reference.md](skills/awesome-design-md/references/quick-reference.md)：常用 brief 的快速路径——19 张经过校验的核心 token 卡、意图路由与设计 brief 模板
- `references/index.md`：全部 134 个设计系统的可检索目录（含上游未列入 README 的 `slack`）；不在快速参考里的品牌从这里查找
- `references/designs/<slug>.md`：134 份上游 DESIGN.md（仅统一 LF 换行，内容不变）
- `LICENSE`、`THIRD_PARTY_NOTICES.md`、`references/SOURCES.md`：MIT 主许可、50 份 `DESIGN.md Pro` 的逐文件许可标记与来源记录

技能评价与整理记录：

- [docs/SKILLS-REVIEW.md](docs/SKILLS-REVIEW.md)：控制台显示的 10 个技能的分层评价、运行时 `grill-me`→`grilling` 合并说明、`computer-use` 保留理由与控制台元数据修正。
- [docs/SKILL-REVIEW.md](docs/SKILL-REVIEW.md)：`awesome-design-md` 整理前后的指标、问题与取舍。

该技能目录是仓库资产，不是插件运行时代码，也不在 `package.json` 的 `files` 列表中。重新生成：

```powershell
node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md-checkout>
```

## 远程仓库与持续推送

- GitHub（公开）：<https://github.com/XiaoleC05/dsh-skills>；默认分支 `main`。本地 `origin` 已配置并跟踪 `origin/main`。
- 工作约定：每次本地开发更新完成后，先运行测试与语法检查，再提交并推送到 `origin/main`，确保远程仓库与本地一致。
- `.gitignore` 已排除 `node_modules/`、`.env*`、日志、临时文件、备份文件与测试临时目录；提交前检查 `git status`，避免把密钥或无关数据带入提交。

```powershell
npm test
node --check client.js
git add -A
git commit -m "feat(scope): summary"
git push
```

## 开发与测试

Host 使用原生 ESM。前端源码在 `client-src/`，界面文案在 `locale/` 的 `messages` 字段。修改这些文件后运行 `npm run build:client`，由零依赖的 Node.js 脚本生成 DSH 加载的单文件 `client.js`，并与源码一起提交。安装已发布的包无需执行构建。

```powershell
# 更新前端发布文件（修改前端源码或文案后）
npm run build:client

# 全部测试（包含发布文件与源码一致性检查）
npm test

# 也可以分开运行
node --test test/backend.test.js
node --test test/capabilities.test.js
node --test test/clone.test.js
node --test test/client-registration.test.js
node --test test/awesome-design-md.test.js

# 客户端语法检查
node --check client.js

# 清单与 JSON 语法检查
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"
```

目录结构：

```text
.
├─ client.js              # DSH Web 加载的单文件产物
├─ client-src/            # 注册、状态控制器、视图、共用控件、图标与样式
├─ index.js               # Host half：注册 /skills-console/api 路由
├─ src/
│  ├─ frontmatter.js      # SKILL.md frontmatter 解析、校验、序列化
│  ├─ zip.js              # 零依赖 ZIP 读写与安全校验
│  ├─ service.js          # 技能库发现、CRUD、导入导出、冲突与原子写
│  ├─ capability-sources.js # 跨引擎技能 / MCP 发现、TOML/YAML/JSONC 子集解析、哈希与指纹
│  ├─ capabilities.js     # 统一能力解析、稀疏 policy、catalog.json 与 toggle
│  └─ http.js             # owner-only HTTP 接口
├─ test/backend.test.js   # node:test 后端测试（21 项）
├─ test/capabilities.test.js # 统一能力扫描、策略、并发、容错、HTTP 与插件接线测试（12 项）
├─ test/clone.test.js     # 克隆（含资源保留）服务与 HTTP 测试（3 项）
├─ test/client-registration.test.js # 客户端 slot 注册与清单检查（2 项）
├─ test/awesome-design-md.test.js # awesome-design-md 技能校验与导入/导出测试（2 项）
├─ scripts/build-client.mjs # 从前端源码、CSS 和双语文案生成 client.js
├─ scripts/build-awesome-design-md-skill.mjs # 上游仓库 → DSH skill 的可复现转换脚本
├─ skills/awesome-design-md/ # 转换出的 DSH skill（精简入口 + 19 卡快速参考 + 134 份设计分析 + 许可）
├─ cordis.patch.yml       # bundle 插入的 Host/Client 行
├─ locale/{zh,en}.json    # 插件显示元数据与界面文案
├─ icon.svg               # 原创图标
└─ docs/API.md            # HTTP 接口契约
```

## 概览

这个插件把“保存 / 导入 / 导出 / 管理 skills”集中到一个侧边栏可见的控制台里，沿用 DSH 自己的文件系统技能约定，不创建第二套存储或索引。保存后的文件就是 DSH 读取的文件；停用插件不会影响已有技能。
