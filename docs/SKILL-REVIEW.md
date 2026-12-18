# Skill 评价与整理记录：awesome-design-md

日期：2026-12-18  
范围：本机 DSH 可编辑技能库 `$DSH_HOME/skills` 中唯一的本地技能 `awesome-design-md`（仓库源码在 `skills/awesome-design-md/`）。DSH 自带的 `dsh-doc`、`office`、`computer-use` 等是只读内置技能，不在本次改写范围。

## 结论

原技能**内容完整、许可合规、可导入**，但不够“精而好用”：入口偏长，常用路径要先翻大目录，选择指南只展开了少数类别，且没有能直接落地的核心 token 速查。整理后采用 **两层结构**：

1. **快速层**：精简 `SKILL.md` → `references/quick-reference.md`（12 条意图路由 + 19 张经校验的首选卡 + brief 模板）。
2. **完整层**：`references/index.md`（全部 134 个系统）→ `references/designs/<slug>.md`（原始分析，作为最终依据）。

原始 134 份设计分析全部保留，未删减；4 MB 归档不会在触发时自动进入上下文，真正的上下文成本来自入口层，因此“精”主要做在入口与导航层，而不是牺牲覆盖面。

## 整理前评价（3.4 / 5）

| 维度 | 评分 | 观察与证据 |
| --- | --- | --- |
| 触发与路由 | 4.0 | 描述、别名、品牌缺失回退都清楚；但“先读哪个文件”的路径不够直接 |
| 入口精简度 | 2.5 | `SKILL.md` 96 行 / 9,717 字节 / 约 1,420 词，重复了格式、许可、文件清单等本可下放的信息 |
| 常用任务速度 | 2.0 | 只有“索引/目录”没有“常用首选”；指定品牌也要先读 22.7 KB 的 `index.md`，再读平均 608 行的 DESIGN.md；没有 token 速查和 brief 模板 |
| 选择指南质量 | 2.5 | `selection-guide.md` 52 行，11 个类别里只完整展开 2 个，其余只写“see index.md”；与索引信息重复，还有过时的旧 slug 风险 |
| 完整性与准确性 | 4.5 | 134 份 DESIGN.md 全部保留且经测试；但顶部 prompt 未要求用短卡片校验关键 token，错误/漂移不易早发现 |
| 可维护性 | 3.0 | 转换脚本与许可记录完善；选择层与索引层职责重叠，人工维护两份分类信息 |
| 许可与合规 | 5.0 | 上游 MIT LICENSE、50 份 Pro 标记清单、来源 commit 与逐文件保留均完整 |

**最影响“好用”的问题**：不是资料少，而是**信息层级太平**——所有内容都在同一层，常用品牌没有捷径，模型需要读得太多才能开始做设计。

## 整理后的变化

| 项目 | 整理前 | 整理后 |
| --- | --- | --- |
| 入口 `SKILL.md` | 96 行 / 9,717 字节 / 约 1,420 词 | **45 行 / 5,579 字节 / 767 词**（词数约 -46%，行数约 -53%） |
| 快速选择层 | `selection-guide.md` 52 行 / 601 词，11 类中仅 2 类展开 | **`quick-reference.md` 179 行 / 12,660 字节 / 约 1,700 词**：12 条意图路由 + **19 张首选卡** + brief 模板 |
| 常见 brief 导航最坏加载量 | SKILL + selection-guide + index ≈ 36.7 KB | SKILL + quick-reference ≈ **18.2 KB**（约 -50%；不含最终 DESIGN.md） |
| 完整目录 | `index.md` 210 行 / 22.7 KB | 保留原样，角色改为“非首选品牌的兜底查找”，不再要求默认先读 |
| 原始资料 | 134 份 DESIGN.md，约 4.08 MB | 保留原样（仅既有 LF 归一化），仍是最终依据 |
| 许可/来源 | LICENSE + Pro 清单 + SOURCES | 保留，并继续由生成脚本维护 |
| 测试 | 结构/数量/许可/导入校验 | 增加**入口词数上限、首选卡数量与唯一性、逐卡 hex 与首选字体在对应 DESIGN.md 中真实存在**的校验 |
| 文件数 | 140 | 140（`selection-guide.md` 被 `quick-reference.md` 取代） |

### 19 张首选卡

- **营销 / SaaS / AI（7）**：`stripe`、`linear.app`、`vercel`、`apple`、`anthropic`、`claude`、`openai`
- **产品 / 工作区 / 文档 / 开发者工具（7）**：`notion`、`figma`、`github`、`supabase`、`raycast`、`ibm`、`mintlify`
- **消费 / 金融 / 商业（3）**：`airbnb`、`mercury`、`wise`
- **奢华 / 汽车 / 复古（2）**：`ferrari`、`dell-1996`

每张卡包含：适用场景、核心 token（primary / canvas / surface / ink 等十六进制值）、首选用字与字号字重、形状/标志性手法、完整 DESIGN.md 的相对路径。卡片只是入口，SKILL 明确要求编码前仍要读完整文件。

### 路由与模板

- **12 条意图路由**：开发工具、编辑部/AI、高端产品摄影、金融科技、消费市场、效率工作区、开发者文档、企业/数据密集、创意工具、奢华汽车、复古网络、深色工具。
- **Brief 模板**：来源 + 3–5 个视觉动作 + token 角色 + 字体/组件 + 约束与缺口（约 8 行），帮模型先想清楚再写代码。

## 整理后评价（4.6 / 5）

| 维度 | 评分 | 说明 |
| --- | --- | --- |
| 触发与路由 | 4.8 | 描述更短更具体；品牌/情绪/缺失品牌三条路径明确；快速路由直连 19 张卡 |
| 入口精简度 | 4.5 | 入口降为 767 词；格式、许可细目、来源下放到参考文件；尚可再压，但已可一遍读完 |
| 常用任务速度 | 4.5 | 常见品牌/气质可直接看卡，拿到核心 token 和视觉钩子；仍必须读完整 DESIGN.md，故非满分 |
| 选择指南质量 | 4.5 | 单文件快速参考，无重复分类；19 卡与 12 条路由实用；只覆盖 19/134，其余依赖 index（有意取舍） |
| 完整性与准确性 | 4.8 | 134 份原文档原样保留；测试把卡片中的 hex 与首选字体逐一对回原文件；Shape/hook 经独立复核按组件 token 修正，但上游文档自身存在少量矛盾（如 Notion 简介称 pill CTA，正文 token 为 8px 按钮） |
| 可维护性 | 4.5 | 单一快速层 + 生成脚本 + 测试；仍用人工维护的 19 卡，不会随上游自动更新（测试会先报警） |
| 许可与合规 | 5.0 | 未改上游许可文本与 50 份 Pro 标记，来源可追溯 |

## 取舍与仍存在的边界

- **保留 134 份原始分析**：4 MB 是仓库体积成本，不是默认上下文成本；删掉它们会失去转换价值。对“不常用品牌”仍要走 index → 完整 DESIGN.md。
- **19 卡不是全部**：覆盖约 14% 的条目，刻意选高频且风格差异大的系统；未入选的 115 个仍可查目录。上游更新后，卡片 token 可能变化，测试会因原文件不再包含该值而失败，提醒更新卡片。
- **上游文档固有缺口**：71 份没有 Responsive Behavior；`airbnb` 没有 Do's and Don'ts；部分字体为专有字体，只能使用替代字体；50 份 Pro 文件带 `getdesign.md License` 标记并已保留；文档是公开站点快照，不保证与线上实时一致。
- **卡片准确性有分工**：自动化测试核对每张卡的 hex 值与首选字体/字号是否出现在对应 DESIGN.md；Shape/hook 与“Best for”由独立复核逐卡抽查组件 token 与上下文确保语义正确，无法用当前测试完全替代。上游更新时测试会先暴露颜色/字体漂移。
- **Windows 大小写不敏感**：`designs/claude.md` 在某些 Windows 工具/宿主中可能被当作 `CLAUDE.md` 指令文件读取。本次不改 slug（会破坏 index、来源映射与测试）；若遇到上下文注入，应在宿主加载规则侧排除，而不是重命名上游映射。
- **尚未做真实设计任务的端到端实测**：本次验证覆盖结构、卡片 token 准确性、DSH 导入与目录更新，以及当时 28 项自动化测试（当前全量 29 项）；实际生成页面的视觉质量仍是下一步验证项。

## 独立复核与修正

整理稿完成后由独立审查子代理逐卡对照原 DESIGN.md，确认入口精简度、路由与护栏达标，同时发现 **12 张卡的 Shape/hook 把“圆角 scale 值”误当成组件形状**（例如 Claude 主按钮是 8px 而非 pill；Supabase 按钮 6px 且禁用 pill；Ferrari 按钮/卡片 0px；Airbnb 输入 8px 而非 14px）。已全部按原文组件 token 重写，并同步修正：

- 意图路由的 3 处不贴切备选（生产力不再推 mintlify，文档补 gitbook，launcher 改推 warp/superhuman）；
- `SKILL.md` 改为“palette/type tokens 经自动化校验”，不再笼统宣称全部 token 已验证；
- 本报告准确性评分从 5.0 下调为 4.8，并补充验证分工与 Windows 大小写边界。

## 文件

- 入口：`skills/awesome-design-md/SKILL.md`
- 快速参考：`skills/awesome-design-md/references/quick-reference.md`
- 完整目录：`skills/awesome-design-md/references/index.md`
- 原始分析：`skills/awesome-design-md/references/designs/*.md`
- 来源与许可：`skills/awesome-design-md/references/SOURCES.md`、`LICENSE`、`THIRD_PARTY_NOTICES.md`
- 生成器：`scripts/build-awesome-design-md-skill.mjs`
- 验证：`test/awesome-design-md.test.js`、`docs/VERIFICATION.md`
