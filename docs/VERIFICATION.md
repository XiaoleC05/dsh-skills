# 验证记录

## 2026-12-29 治理基线与截图

采用 XiaoleC05/project-template 治理基线：新增 `AGENTS.md`（39 行 / 3.5 KiB，含边界、验证命令、证据要求与 CI 排障 SOP）、`.github/pull_request_template.md`、`.github/workflows/repo-check.yml`（治理检查 + Node 22 下 npm test / 语法检查 / build --check）；README 按模板骨架重构并嵌入 7 张 fixture 截图（`docs/assets/preview-*.png`，由 `.skc-e2e/capture-preview.mjs` 在 headless Edge 中对当前 client.js 生成，全程无运行时异常）；`.gitignore` 合并模板条目；`docs/ruleset-main.json` 作为 main 分支规则集定义保留。

- `npm test`：69 / 69 通过；`node scripts/build-client.mjs --check` 通过；README/AGENTS 无 TEMPLATE_TODO 残留。

## 2026-12-29 全局/项目双作用域

基线提交为 `5d678ba`。新增技能作用域：新建/导入/克隆可选写入全局库 `$DSH_HOME/skills` 或已注册 Workspace 项目根的 `.dsh/skills`；项目技能按项目隔离管理（可直接编辑、修复、删除，写入前重新校验 WorkspacePath 注册状态，且只写入该项目目录的直接子项）；`GET /state` 新增 `workspaces` 与 `counts.project`；列表新增「项目技能」筛选。

- `npm test`：69 / 69 通过（新增 3 项：项目作用域 CRUD 与越权拒绝、嵌套 Workspace 共享项目根与修复、HTTP scope 流程）。
- `node --check client.js` 与 `node --check index.js src/*.js`：通过。
- `npm run build:client`：产物同步。
- 项目技能的可编辑化改变了旧断言（backend.test.js / clone.test.js 中 project-dsh 只读 → 可管理），已同步更新。

## 2026-12-29 移除 MCP 统一能力

基线提交为 `26b2550`。本次移除统一能力中的 MCP 部分：MCP 配置发现与解析（JSON/JSONC/TOML/YAML 子集解析器、指纹）、`buildMcpModel` 与 catalog/summary 的 `mcp` 字段、`enforcement.js` 的 `mcp__` 守卫、`index.js` 的 DSH MCP 行接线、前端「技能/MCP」kind 切换、locale 文案与文档。技能统一能力保持不变；`GET /capabilities` 不再返回 `mcp`，toggle 的 `kind` 仅接受 `skill`；旧 `policy.json`/`catalog.json` 中的 `mcp` 字段被忽略并在下次写入时清除。

- `npm test`：66 / 66 通过（移除 3 个 MCP 专项测试后）。
- `node --check client.js` 与 `node --check index.js src/*.js`：通过。
- `npm run build:client`：产物与 client-src/locale 同步，client.js 中无 MCP 残留。

## 2026-12-28 前端重构

基线提交为 `0f28358`。本次范围为 Skills 控制台浏览器侧，保留 Host 路由、JSON 协议、错误码、事件及技能内容。

### 功能盘点与核对

| 功能区域 | 保留的入口和路径 | 本次已检查 |
| --- | --- | --- |
| 技能库 | 入口、四种筛选、搜索清除、选择、只读详情和本地编辑 | 注册和视图测试、浏览器夹具列表与长文本 |
| 编辑 | 新建、表单与源文件、调用开关、保存/重置/取消、草稿恢复及放弃确认 | 视图切换保留编辑器自动化测试、编辑界面浏览器截图。真实写入、快捷键和草稿恢复本轮未实点 |
| 导入 | 文件选择与拖放、移除、跳过/覆盖/自动重命名、逐项结果 | 浏览器夹具验证弹窗、文件加入和移除、禁用和焦点。真实文件选择器、拖放、写入及三种策略本轮未实点 |
| 克隆与导出 | 只读详情复制到技能库、导出 ZIP，本地条目导出 | 后端测试和前端入口核对。真实克隆和浏览器下载本轮未实点 |
| 删除 | 确认、失败保留、成功回退和提示 | 浏览器夹具验证失败、成功、列表更新、退出面板后提示仍在 |
| 统一能力 | 技能/MCP、引擎筛选、冲突/合并提示、快速筛选、只读矩阵、按引擎开关 | 既有控制器及视图测试、浏览器夹具矩阵和切换引擎后修改开关。真实目录和策略写入本轮未实点 |
| 刷新与重试 | 技能库、详情、能力目录 | 测试验证空错误、保留已加载内容和重试，浏览器夹具验证技能库及详情失败 |

### 阶段检查

- 原始版本 `npm test` 66 项通过。结构拆分后 68 项通过，样式阶段 68 项通过，交互阶段 69 项通过。
- 浏览器夹具在 Edge 渲染原始和重构后的发布入口，使用已安装 DSH 版本的 React 与主题 CSS，技能和能力数据来自固定样例。截图覆盖宽面板的浅色和深色、360px 窄面板、长文本、导入/删除弹窗、加载、空和错误。角色和字段未使用实际用户数据。
- 已在夹具中观察键盘焦点、导入禁用、Esc 和外点关闭、提示浮层边界和失败数据保留。抽样检查代表性文字对比度，最低为 5.36∶1。各张原图与测量结果保存在本地忽略目录 `.skc-e2e/evidence/`。
- 指定 DSH Web 地址返回 HTTP 401，桌面窗口正在显示其他会话，本轮缺少已登录真实页面的前后截图、运行中插件重载和端到端覆盖。夹具结果仅用于组件级验证。



环境：Windows，DSH `0.3.0-rc.3`（Desktop profile `desktop`），工作区 `D:\05_Code\dsh-skills`。

## 已执行的自动化检查

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 全量测试 | `npm test` | 29 / 29 通过（backend 21、clone 3、client/manifest 3、awesome-design-md 2） |
| Host 后端单独测试 | `node --test test/backend.test.js` | 21 / 21 通过 |
| 克隆功能测试 | `node --test test/clone.test.js` | 3 / 3 通过（真实资源保留、未知 frontmatter、冲突、HTTP owner/Content-Type） |
| 客户端注册/清单 | `node --test test/client-registration.test.js` | 3 / 3 通过 |
| awesome-design-md 转换/导入 | `node --test test/awesome-design-md.test.js` | 2 / 2 通过（SKILL.md 精简上限、19 张首选卡的 hex/字体逐一对回原文、134 份引用/许可标记、SkillConsoleService ZIP 导入与导出回环） |
| 客户端语法 | `node --check client.js` | 通过 |
| Host 文件语法 | `node --check index.js src/*.js` | 通过 |
| 安装 | `plugin_manager install_bundle`（目标 `D:\05_Code\dsh-skills`） | `application: applied`，`warnings: []`，`stage: enable`，依赖为 `link:D:/05_Code/dsh-skills` |
| Live 注册检查 | `cordis_inspect` + `plugin_manager list_plugins` | `include:skills-console` enabled + fiberPhase active；`main` 的 `skills-console` active；`sidebar.panellist` 的 `skills-console` active；`sidebar.footer.action` 仅剩 `cordis-panel`，已无 `skills-console` |
| 真实库导入 awesome-design-md | 用 `SkillConsoleService.importSkill(..., 'overwrite')` + `createZip` 覆盖导入 `$DSH_HOME/skills` | `status: overwritten`, `id: lib:dir:awesome-design-md`, `filesCount: 140`, ZIP 1,222,901 字节；库扫描 `counts.total: 1 / library: 1 / invalid: 0`；库内 140 文件与 workspace 源目录 SHA-256 全一致，`quick-reference.md` 已更新，`selection-guide.md` 已移除 |
| DSH 实时技能目录 | 导入后新回合系统技能目录 | `awesome-design-md` 出现在可用技能列表，描述正确（DSH 文件系统 watcher 已发现该技能） |
| 运行时技能合并（dsh-session-control） | `npm test` + `npm run check` | **110 / 110 通过**；`syntax ok — 26 files`；`client.js` 已重建；重载 `include:session-control` 后技能目录只剩合并后的 `grilling`（description 含触发语），`grill-me` 消失；发布 `session-control-v0.2.5` |
| 只读技能列表元数据 | `client.js` 改为仅在存在真实路径时显示路径，否则显示来源标签（运行时/内置） | 代码已修改；本会话未能做列表截图复核（DSH 窗口被其他会话占用）；现有测试不覆盖此渲染分支 |
| 打包清单 | `npm pack --dry-run --json --ignore-scripts` | 包含 README、client.js、index.js、src、locale、icon、docs、cordis.patch.yml；无第三方依赖 |
| 侧边栏实际外观（只读截图） | CUA `getScreenshot`（未做任何输入/点击） | 深色主题下，侧边栏顶部导航可见“技能库”；左下角账号上方不再有第二个“技能库”入口（截图含其他会话标题，未存入仓库） |

说明：`list_bundles` 目录（43 项）未单独定位到本插件的展示卡片；locale/icon 文件通过 JSON/SVG/路径测试与 npm pack 清单核对，但插件管理页内的渲染未做视觉核验。

## awesome-design-md 转换与导入（2026-12-18）

- 上游：[VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) @ `f263c872e7ca1d41581cfee762df0017ce9018cc`（2026-12-11）。
- 上游盘点：134 个 `design-md` 目录均有 `DESIGN.md`（README 只列 133 个，缺 `slack`）；124 份为带 YAML frontmatter 的 Format A，10 份为无 frontmatter 的编号 Format B；50 份带 `DESIGN.md Pro` 的 `analyzedBy: getdesign.md` + `getdesign.md License` 标记；71 份没有 Responsive Behavior，Format A 中仅 `airbnb` 没有 Do's and Don'ts；另有 83 份指向 getdesign.md 的存根 README。主 LICENSE 为 MIT（Copyright (c) 2026 VoltAgent）。
- 转换产物（当前）：`skills/awesome-design-md/` 共 140 个文件（`SKILL.md` + `LICENSE` + `THIRD_PARTY_NOTICES.md` + `references/index.md` + `references/quick-reference.md` + `references/SOURCES.md` + 134 份 `references/designs/<slug>.md`），总计约 4.1 MB；所有 DESIGN.md 仅做 CRLF→LF 归一化，逐文件许可标记、frontmatter 与正文未改。初版曾含 `selection-guide.md`，已在下方精简化整理中删除并由 `quick-reference.md` 取代。
- 生成方式：`node scripts/build-awesome-design-md-skill.mjs --source <upstream checkout>`；脚本可重复执行，自动分类 `slack`，并在上游不一致时失败。
- 导入方式：程序化构造单技能 ZIP（`awesome-design-md/…`，140 文件，压缩后 1,222,229 字节，低于 10 MiB / 200 文件限制），经本插件的 `SkillConsoleService.importSkill` 导入真实 `$DSH_HOME/skills`；随后 DSH 实时技能目录出现 `awesome-design-md`。
- 2026-12-18 精简化整理：`SKILL.md` 从 96 行 / 约 1,420 词降到 45 行 / 767 词；删除不完整的 `selection-guide.md`，新增 `quick-reference.md`（12 条意图路由、19 张经测试校验的首选卡、brief 模板）；134 份原始分析不变。通过 `overwrite` 重新导入真实库（140 文件，源目录与技能库逐文件 SHA-256 一致，`selection-guide.md` 已移除）；DSH 技能目录描述实时更新，`skill` 工具重新加载得到新版精简正文。详见 `docs/SKILL-REVIEW.md`。

## 进行过的 UX / 代码审查

独立审查子代理对 `client.js`、后端、接口与 README 做了源码级审查，并提出两轮发现。已修复并复核的高/中风险：

- 表单与源文件标签页的脏状态统一（任一有改动即 dirty；保存优先当前页有改动的草稿；重置清两页）。
- 切换侧边栏面板导致页面卸载时，通过 localStorage 按技能保存草稿，并在 `baseUpdatedAt` 匹配时恢复；确认“放弃更改”时删除备份，保存/重置/删除时清理；备份不可用时提示。
- 只读来源“复制到技能库”改为服务端完整克隆（`POST /clone`，保留资源文件和未知 frontmatter），不再是伪成功的草稿。
- 刷新时若有未保存改动，不再自动改选或卸载编辑器。
- 搜索包含本地化来源标签。
- Modal 焦点陷阱处理焦点丢失；Import 结果出现后聚焦“完成”；Modal 打开时背景设为 `inert` + `aria-hidden`；记录触发元素，关闭后归还焦点（静默降级）。
- Windows 上目录 `rename` 的瞬态 EPERM 增加退避重试，修复了后端 import 测试的间歇失败（连续 12 次通过）。

## 因本机桌面策略未能执行的实点验证

本会话的宿主机策略禁止在用户正在使用的 DSH 窗口做点击、键盘输入、滚动或切前台。审查与实现期间该窗口一直在运行其他会话，因此**没有实际点击进入控制台或做端到端 UI 操作**。以下仍需在方便时手动复验：

1. 点击侧边栏顶部的 **技能库**，确认控制台页面打开、无渲染报错；左侧应列出已导入的 `awesome-design-md`（本地技能库 1 项），右侧详情/编辑区正常；界面左下角不应再出现第二个“技能库”。
2. 新建技能（名称、描述、正文、开关），保存；确认右侧提示成功、左侧出现条目，文件出现在 `$DSH_HOME/skills/<name>/SKILL.md`，并重启/刷新后 DSH 技能目录可见。
3. 编辑已有技能，分别在“编辑”和“源文件”标签保存；切换标签与离开面板后返回，确认草稿恢复与放弃清理符合提示。
4. 导入 `.md` 与带资源目录的单技能 `.zip`，分别尝试跳过、覆盖、自动重命名；导出 ZIP 并核对资源字节。
5. 选择一个只读来源技能，点击“复制到技能库”，核对资源与未知 frontmatter 保留、副本自动选中。
6. 删除本地技能，核对确认弹窗、目录删除与列表回退到下一项。
7. 深色/浅色与中文/英文界面、窄窗口下检查排版，并在 Modal 中确认 Tab 循环、Esc 关闭与焦点归还。
