# Skills 目录评价（控制台显示的 10 个技能）

日期：2026-12-18  
评价对象：Skills 控制台“全部 10”中显示的技能（1 个本地技能库 + 3 个运行时 + 6 个内置）。  
证据：实时控制台的名称、来源、只读状态与正文；本机 DSH 技能目录；对应包的源码/资源文件。置信度：高（正文逐项读取、关键数字实测），不是每个技能都做了实际任务实测。

## 结论

10 个技能整体定位清楚，没有跨类别的严重重复；主要冗余在运行时层：`grill-me` 只是 `grilling` 的 72 字符入口壳。本次已把二者合并为一个 `grilling`，运行时技能 **3 → 2**，控制台可见 **10 → 9**。其余只读技能质量合格、范围明确，保持原样；没有为了“少”而复制或改写内置技能。

| 技能 | 来源 | 角色 | 体量（正文） | 评价 | 动作 |
| --- | --- | --- | --- | --- | --- |
| `awesome-design-md` | 本地技能库（可编辑） | 品牌设计参考 | 约 4.1 MB（134 份原文）；入口 45 行 / 767 词 | 已整理为两层：精简入口 + 19 卡快速参考 + 完整归档；测试校验 token/字体与导入回环 | 上轮已整理，保留 |
| `computer-use` | 运行时（只读） | CUA 安全与操作策略 | 149 行 / 18,076 字符 / 3,142 词 | 官方安全策略，结构完整；偏长但只在 CUA 场景加载，且有强制前置要求 | **保留原文，不精简、不合并** |
| `grill-me` | 运行时（只读，来自 `dsh-session-control`） | 用户入口别名 | 3 行 / 72 字符 | 仅转发到 `grilling`；`modelInvocable:false`，只作为用户入口 | **已合并删除** |
| `grilling` | 运行时（只读，来自 `dsh-session-control`） | 设计树访谈方法 | 30 行 / 510 字符 | 短、可执行；轮次、提问格式、事实/决定边界清楚 | **保留为唯一拷问技能**；并入触发语到 description/whenToUse，正文不变 |
| `diagnose-windows-sandbox-acl` | 内置（只读） | Windows 权限诊断/修复 | 58 行 / 6,354 字符 | 范围专一，审批与回滚护栏详细；只在权限拒绝时触发 | 保留 |
| `dsh-badge` | 内置（只读） | DSH 徽章素材与用法 | 31 行 / 1,298 字符 | 体量小、资产与规则明确 | 保留 |
| `dsh-market-install-card` | 内置（只读） | 社区插件安装卡片 | 19 行 / 852 字符 | 体量小、格式明确；每次回答最多一张卡 | 保留 |
| `office` | 内置（只读） | Word/PowerPoint/Excel 处理 | 14 行 / 1,384 字符 | 很短，覆盖环境、格式陷阱与重算 | 保留 |
| `official-plugins` | 内置（只读） | 官方插件/连接器推荐 | 31 行 / 10,402 字符（含内嵌目录） | 触发条件与“只推荐不启用”规则清楚；内嵌目录较长，与 `personalized-pages` 有重复 | 保留 |
| `personalized-pages` | 内置（只读） | 可选个性化页面/小工具方案 | 68 行 / 11,804 字符（含内嵌目录） | 何时提议、检查已有能力、交接字段清楚；与 `official-plugins` 的目录和“每轮一张卡”有重叠 | 保留 |

## 运行时技能：为什么只合并 `grill-me` / `grilling`

- `grill-me` 的定义在 `dsh-session-control/src/skills.js`：用户入口，加载并遵循 `grilling`；触发语是“拷问我 / grill me / 压测这个方案”。
- `grilling` 才是实际方法：30 行，包含设计树/前沿、整轮提问、`ask_user_question`、事实自证、决定交用户、未确认前不动手。它已经不是长文本，继续压缩只会损失行为细节。
- 合并后只剩 `grilling`：`modelInvocable:true`、`userInvocable:true`，description 与 whenToUse 都带上原 `grill-me` 的触发语；所以用户直接说“拷问我 / grill me / 压测这个方案”仍能命中，模型也能选到它。
- 相关功能说明、面板文案、关闭开关后的行为说明和测试都改为单技能；版本 `0.2.5`，见 `dsh-session-control` 的提交 `46269c4` 与 Release `session-control-v0.2.5`。

## `computer-use`：为什么不动

- 来源是 `@deepseek-ai/dsh-cua` 的运行时注册：读取包内 `assets/computer-use.md`（149 行、18,076 字符），并非本仓库或 `dsh-session-control` 的可编辑提示词。
- 它是调用任何 CUA 工具前的强制安全策略，包含干扰等级、用户确认、隐私、失败处理等；没有第二个同类技能可合并。
- 精简或覆盖它会把官方安全策略变成一份会随 DSH 更新而过期的本地副本；`offerSkill:false` 则是完全移除，不是“精简”。因此保持官方原文。它约 4.5k tokens 的正文只在 CUA 任务加载，属于按需成本。

## 内置技能的评价要点

- **已经足够小的**：`dsh-badge`、`dsh-market-install-card`、`office`、`diagnose-windows-sandbox-acl` 都是短文本或窄场景，单技能职责清楚，继续拆会降低可发现性，合并会制造错触发。
- **真正可优化但在上游的**：`official-plugins`（31 行正文 + 约 10 KB 目录）与 `personalized-pages`（68 行 + 约 11.8 KB 目录）都内嵌了一份插件/连接器目录，内容部分重复，且二者都规定“每轮最多一张 actionable card”。现阶段通过各自的触发条件互斥使用；长期应由 DSH 上游把共享目录下放给工具/宿主注入，而不是让每个技能各带一份。本次不修改只读包。
- 这些内置技能都只有一个入口，不存在可合并的同名/别名对；因此“合并”不适用于它们。

## 控制台元数据修正

整理前，控制台列表给 9 个只读注册表技能都显示了当前工作区路径 `D:\05_Code\dsh-skills`，让人误以为它们都在本工作区里。根因是列表摘要优先取了 `item.workspace.path`（查询上下文），只有没有 workspace 时才用 `item.path`。

已在 `dsh-skills/client.js` 改为：有真实路径时显示路径，否则显示来源标签（`运行时` / `内置`）。只读详情页原本只在有真实路径时显示路径，不受影响。

## 发现但不在本次修改范围的差异

控制台“全部 10”与模型侧可用技能目录不是同一集合：

- 控制台显示了仅用户可调用的 `grill-me`（合并前），但模型侧目录没有它（`modelInvocable:false`），这是合理的可见性差异。
- 控制台没有显示内置的 `dsh-doc` 与 `dsh-upgrade-plugin`，而模型侧技能目录包含它们；因此控制台显示的并不是本机完整技能清单。`dsh-doc` / `dsh-upgrade-plugin` 在本次“截图里的 10 个”之外，未评价、未改动。
- 建议后续统一控制台对 bundled/preset 技能的枚举，并在控制台中区分“用户可调用”和“模型可调用”。

## 验证与记录

- `dsh-session-control`：`npm test` **110/110** 通过；`npm run check` 通过（26 files）；重建 `client.js`；提交 `46269c4` 已推送 `origin/main`；Issue #6 已关闭；发布 `session-control-v0.2.5`（含 `dsh-session-control-0.2.5.tgz`）。
- 实时技能目录：重载 `include:session-control` 后，模型侧目录出现合并后的 `grilling` 描述（含“拷问我 / grill me / 压测这个方案”），`grill-me` 消失，`computer-use` 仍保留。
- `dsh-skills`：列表摘要修正；本文件的评价记录；现有测试通过情况见 `docs/VERIFICATION.md`。
- 未做：为所有 10 个技能分别执行真实任务的端到端评测；`official-plugins` / `personalized-pages` 上游目录去重；控制台与模型目录的完整枚举对齐。
