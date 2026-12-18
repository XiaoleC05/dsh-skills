# 验证记录

环境：Windows，DSH `0.3.0-rc.3`（Desktop profile `desktop`），工作区 `D:\05_Code\dsh-skills`。

## 已执行的自动化检查

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 全量测试 | `npm test` | 26 / 26 通过（backend 21、clone 3、client/manifest 2） |
| Host 后端单独测试 | `node --test test/backend.test.js` | 21 / 21 通过 |
| 克隆功能测试 | `node --test test/clone.test.js` | 3 / 3 通过（真实资源保留、未知 frontmatter、冲突、HTTP owner/Content-Type） |
| 客户端注册/清单 | `node --test test/client-registration.test.js` | 2 / 2 通过 |
| 客户端语法 | `node --check client.js` | 通过 |
| Host 文件语法 | `node --check index.js src/*.js` | 通过 |
| 安装 | `plugin_manager install_bundle`（目标 `D:\05_Code\dsh-skills`） | `application: applied`，`warnings: []`，`stage: enable`，依赖为 `link:D:/05_Code/dsh-skills` |
| Live 注册检查 | `cordis_inspect` + `plugin_manager list_plugins` | `include:skills-console` enabled + fiberPhase active；`main` 的 `skills-console` active；`sidebar.panellist` 的 `skills-console` active；`sidebar.footer.action` 的 `skills-console` active |
| 真实库只读扫描 | 用 `SkillConsoleService` 扫描真实 `$DSH_HOME/skills`（只读） | `ok: true`，空库时 `counts.total: 0`，无异常 |
| 打包清单 | `npm pack --dry-run --json --ignore-scripts` | 包含 README、client.js、index.js、src、locale、icon、docs、cordis.patch.yml；无第三方依赖 |
| 侧边栏实际外观（只读截图） | CUA `getScreenshot`（未做任何输入/点击） | 深色主题下，侧边栏顶部导航和底部账号上方均可见“技能库”入口（截图含其他会话标题，未存入仓库） |

说明：`list_bundles` 目录（43 项）未单独定位到本插件的展示卡片；locale/icon 文件通过 JSON/SVG/路径测试与 npm pack 清单核对，但插件管理页内的渲染未做视觉核验。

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

1. 点击侧边栏顶部或底部 **技能库**，确认控制台页面打开、无渲染报错，空库显示引导状态。
2. 新建技能（名称、描述、正文、开关），保存；确认右侧提示成功、左侧出现条目，文件出现在 `$DSH_HOME/skills/<name>/SKILL.md`，并重启/刷新后 DSH 技能目录可见。
3. 编辑已有技能，分别在“编辑”和“源文件”标签保存；切换标签与离开面板后返回，确认草稿恢复与放弃清理符合提示。
4. 导入 `.md` 与带资源目录的单技能 `.zip`，分别尝试跳过、覆盖、自动重命名；导出 ZIP 并核对资源字节。
5. 选择一个只读来源技能，点击“复制到技能库”，核对资源与未知 frontmatter 保留、副本自动选中。
6. 删除本地技能，核对确认弹窗、目录删除与列表回退到下一项。
7. 深色/浅色与中文/英文界面、窄窗口下检查排版，并在 Modal 中确认 Tab 循环、Esc 关闭与焦点归还。
