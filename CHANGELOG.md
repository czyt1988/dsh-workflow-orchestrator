# Changelog

本文件记录 `dsh-workflow-orchestrator` 的版本变更。

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本（SemVer）](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.5.1] - 2026-12-31

### Fixed

- **入口一次性定时节点不再被立即放行**：此前没有输入连线的起始定时节点会在手动执行（或被其它入口定时节点启动的运行）里立即完成，设置 `2027-01-01 00:00` 的一次性定时一运行就流转到下游。现在时间尚未到达的一次性起始节点会进入「等待触发」，到设定时间才放行；周期起始节点的既有手动执行行为保持不变。手动运行里按时触发的一次性时刻会写入运行历史（`consumedOnce`）和内存调度表，在 10 分钟补触发窗口内（含宿主重启后）不会再次自动启动；属性区提示文案同步更新。
- **兼容 DSH 0.4.0-rc.2（并尽量兼容旧版本）**：`engines.dsh` 放宽为 `>=0.2.2-rc.3 <0.4.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-0 <0.5.0-0`；工作区主目录改由 `workspaceRegistry.environments.mainDirectory()` 读取（旧宿主回退 `workspace.path`），模型目录优先使用 `modelController.catalog()`（旧宿主回退 `sessionController.modelCatalog()`），`userQuestions` 会话投影优先使用 `sessionProjections.getProjections()`（旧宿主回退 `stateOf()`）。新增调度器去重与目录/投影兼容的单元测试。
- **Release 正文里的链接不再 404**：GitHub Release 正文渲染在 `/releases/tag/<tag>` 下，此前直接转发的仓库相对链接（如 `[CHANGELOG.md](CHANGELOG.md)`）会被解析成 `/releases/tag/CHANGELOG.md`。现在 [`tools/release-notes.mjs`](tools/release-notes.mjs) 会把它们改写成指向该 tag 快照的绝对地址 `https://github.com/<owner>/<repo>/blob/<tag>/…`；绝对地址、协议相对地址、纯锚点与越出仓库根的 `../` 路径保持原样。v0.5.0 已发布的正文也已按此修正。

## [0.5.0] - 2026-12-17

### Added

- **中英双语界面**：面板文案改走 DSH 的 Client locale 服务（`ctx.locale`），在「设置 → 通用 → 语言」里切换到中文或 English 时**无需刷新**即时生效；`inject` 增加 `locale`。新增 `test/i18n.test.mjs` 守护翻译表完整性（每条 `t()` 都有英文、表中不许残留中文、`lib/client.js` 里不许有未包裹的中文文案）。
- **双语运行日志与错误**：宿主新增 [`lib/host/text.js`](lib/host/text.js)（`b()` 双语文本对、`renderText()` 插值、`bilingualError()`、`errorText()`）。运行日志条目增加 `messageEn`；节点状态增加 `errorEn`；运行记录增加 `errorEn` 与 `terminatedReasonEn`；`waitState` 的等待目标增加 `noteEn`；API 错误响应增加 `messageEn`；选项目录回退名称增加 `nameEn`。中文仍是持久化的规范值，英文只在英文界面下显示，历史运行切换语言后同样跟着变。
- **文档**：新增「界面语言」说明、FAQ「支持哪些语言」、开发文档的国际化约定与数据模型字段说明。

### Changed

- 插件管理器里的标题与描述仍由 `locale/zh.json`、`locale/en.json` 提供；面板文案改由 [`lib/client.js`](lib/client.js) 内的 `EN_TEXT` 翻译表维护（键为中文原文），新增文案时需同时补英文。
- 模型输入（上游上下文标题、判断节点的判定输出要求）保持中文，属于提示词内容而非界面文案。

### Fixed

- **兼容 DSH 0.3.x**：`engines.dsh` 由 `>=0.2.2-rc.3 <0.3.0-0` 放宽为 `>=0.2.2-rc.3 <0.4.0-0 || >=0.3.0-0 <0.4.0-0`，插件管理器不再在当前 DSH 0.3.0-rc.3 上报 `incompatible-version`。第二个子句是必要的：按 SemVer 预发布规则，`0.3.0-rc.3` 只能被「major.minor.patch 相同且带预发布后缀」的比较器接受，只把上界改成 `<0.4.0-0` 在默认语义下仍判为不兼容（DSH 自身以 `includePrerelease: true` 求值，所以两种语义下都要能匹配）。
- **修复准入栅栏在 0.3.x 静默失效**：DSH 0.2.2-rc.3 移除了 `connection.requestRejection`，改为按路由注册时的 `auth` 策略决定准入。旧代码用可选链调用该接口，在新宿主上取不到函数就直接放行，栅栏形同虚设。现在路由显式声明 `auth: 'required'`，由宿主在进入处理函数前拒绝未准入请求并把已准入的 Peer 作为第三个参数传入；只有在宿主仍提供 `requestRejection` 时才退回旧探针。新增 `test/store-routes.test.mjs` 用例覆盖「宿主已准入」「旧宿主拒绝」「旧宿主抛错」三条路径。

## [0.4.0] - 2026-11-25

### Added

- **运行中实时调整（活图）**：引擎不再锁定启动时的画布快照。每个节点落定后（以及运行只是在等待时每 1 秒一次的修订号探针）都会回读存储中的定义，画布上的修改在本次运行中生效：尚未开始的节点使用最新的提示词、工作区、模型、权限、上下文模式与连线；新增节点会加入运行；删除未启动的节点不再阻塞运行（记为 `not-run`），删除正在等待的定时/等待节点会取消其等待，正在跑的任务继续跑完；已开始或已完成的节点保持原设置，不会被重启或重发提示词。校验不通过的修改不生效、只记一条 WARN；每次采用写一条「运行中检测到工作流修改，已按最新定义继续：…」日志。`WorkflowStore` 新增内存态定义修订号 `revision`（`save()` / `remove()` 自增），供引擎廉价探测。
- **社交预览图**：新增 [`docs/assets/images/social-preview.png`](docs/assets/images/social-preview.png)（1280×640），在 GitHub 仓库 **Settings → Social preview** 上传后，分享链接不再显示 GitHub 默认的裸仓库预览图；卡片含项目名、一句话说明（中英双语）与并行汇合示意图。

### Changed

- **执行语义**：运行中编辑画布从「不影响本次运行」改为「活图」——只对尚未启动的节点生效；README（中英）、用户文档与开发文档里「本次运行使用启动时快照」的说明同步改写。
- **README 顶部结构**：[`README.md`](README.md) 与 [`README.en.md`](README.en.md) 顶部新增「它解决什么问题」「它提供什么」与三行快速开始：一句话讲清问题、5 条功能速览、三行从安装到第一次运行；原先的详细分步章节更名为「第一个工作流」，内容未变。

## [0.3.0] - 2026-11-22

### Added

- **定时节点**：新增 `timer` 节点类型。支持一次性（指定本地日期时间）、每天固定时间、每周固定时间（多选星期几）与每 N 分钟触发。作为起始节点（无输入连线）时，宿主调度器会按时间表自动启动整个工作流；作为流程中间节点时，运行到达后等待下一次触发时间再继续。手动执行工作流时起始定时节点立即放行，便于测试；一次性触发有 10 分钟补触发窗口（含应用重启后的窗口内补触发），超过窗口不再补；工作流正在运行时到点的周期触发会跳过并记录 WARN；睡眠唤醒后周期触发最多补触发一次。
- **周期性触发提醒**：含周期定时节点的工作流会在面板顶部显示常驻黄色提醒条（数量、工作流名、下一次计划触发时间、校验失败数），左侧栏「工作流编排」入口图标右上角显示黄色数字徽标（每 20 秒刷新），定时节点属性区也有周期风险提示，避免在不知情的情况下持续消耗 token。
- **动作节点**：新增 `action` 节点类型。支持自动关机、自动重启、进入睡眠、锁定屏幕、取消已计划的关机/重启、打开网址、打开文件或文件夹、运行自定义命令、发送 HTTP 请求与只写日志；不创建任务会话、不进入下游上下文。新节点默认 `dryRun: true`（试运行，只写日志不产生真实动作），必须显式关闭才会执行系统操作；关机/重启支持 10–3600 秒缓冲时间（默认 60 秒，可用 `shutdown /a` 或「取消已计划的关机/重启」动作取消）。
- **等待任务完成节点**：新增 `wait` 节点类型。属性区列出宿主当前存活的任务会话（已排除子 Agent 会话）供勾选，最多 30 个；节点每 10 秒检查一次，要求主 Agent 空闲、没有仍在执行/可汇合的后台子代理、没有仍未回答的提问且会话序号连续稳定，才判定任务真正完成。被等待任务失败/中止时节点失败、下游不继续；任务会话关闭时只有最后观测到成功完成才算完成，否则节点失败；等待超过 12 小时失败；可以把节点作为起始节点，手动执行后等待其它任务结束再触发下游。
- **定时调度器与任务目录接口**：新增 `GET /api/periodic`（周期工作流摘要、下次触发时间、校验状态）与 `GET /api/tasks`（当前可等待的任务列表）；引擎新增定时调度循环（每 10 秒扫描一次）与运行记录 `trigger` 字段（自动触发来源节点、计划时间）。
- **数据模型与校验**：节点类型扩展为 `task / parallel / judge / terminate / timer / action / wait`；新增 `timer` / `action` / `wait` 输入清洗（时间/星期/间隔 clamp、动作字段白名单、等待目标去重与上限），新增一次性时间、每周星期、动作必填项、等待目标与输出连线校验；周期/一次性定时节点运行记录持久化 `trigger`。

### Changed

- 停止工作流时，正在等待的定时节点与等待任务节点会被立即取消（`detach` 下标记「已取消」，提前终止下标记「已跳过」），不会把运行挂到未来触发时间；动作节点在 `detach` 下继续执行完，只有 `cancel-tasks` 会取消。
- 引擎 `snapshot()` 增加 `periodic` 摘要；调度器读取工作流定义时只把**入口定时节点**当作自动触发来源，流程中间的定时节点不会自行启动工作流。

### Fixed

- 修复后台子代理完成判定在只提供 `subagents.waitForTreeWork()` 的较新宿主上降级的问题（此前只识别 `waitForChildren()`）；两种 API 的返回值语义不同（旧 API 返回「仍有工作」、新 API 返回「已汇合工作、需重新检查」），现在统一按保守方式处理，并补上 `waitForTreeWork` 路径的单元测试。\n- 修复定时节点一次性触发的 10 分钟补触发窗口被 60 秒校验规则挡住、以及周期触发在睡眠唤醒后连续补跑多个周期的问题。
- 修复一次性定时器在已成功触发后、10 分钟窗口内重启 DSH 会重复补跑的问题：现在会用持久运行历史的 `trigger.scheduledAt` 去重（运行历史只保留最近 20 条，极旧记录淘汰后不再有该保护）。\n- 修复等待任务完成节点失败后被后续终止节点吞成 `completed` 的问题（现在仍记为 `failed`）。\n- 更新 locale 中的插件描述，说明定时触发、动作节点与等待任务完成能力。

## [0.2.0] - 2026-11-18

### Added

- **判断节点**：新增 `judge` 节点类型。它会创建一个真实任务会话来评估上游任务输出；引擎在提示词末尾追加输出契约（最后一行输出 `WOF_DECISION: CONTINUE` 或 `WOF_DECISION: STOP`），判定 `STOP` 时整次工作流提前结束。支持配置无效判定处理（默认继续）、终止时在途任务策略；判定结果写入运行节点的 `decision`。判断节点对下游上下文透明，下游仍拿到被判断任务的输出。
- **终止节点**：新增 `terminate` 节点类型。不创建会话，前序全部完成后到达即提前结束整次工作流；支持配置终止原因与在途任务策略。
- **提前终止运行语义**：运行记录新增 `terminated / terminatedBy / terminatedReason / terminatedAt`；提前终止后未启动节点标记为「已跳过」（原因「工作流已提前终止」），不计入失败；终止前已有真实失败则整体仍为 `failed`；终止之后在途任务失败只记在节点上。面板在运行状态旁显示「提前终止（由「X」）」徽标。
- 数据模型新增节点类型 `judge` / `terminate` 与 `control` 字段（`onInvalid` / `stopPolicy` / `reason`）；输入清洗、范围校验与运行记录持久化均覆盖新节点类型。
- **跨工作区配色与提示**：任务节点卡片新增工作区行（颜色圆点 + 工作区名称，继承工作流默认时标注「默认」，没有可用工作区时显示「未设置工作区」）；同一工作流涉及多个工作区时，工具栏下方显示常驻提示条，不同工作区的卡片用不同浅色背景区分；未选中节点时可在「节点工作区配色」里逐个调整颜色，颜色保存在 `settings.workspaceColors`，可逐个「恢复默认」。卡片边框仍只表达运行状态。
- **从任意节点开始执行**：任务节点属性区顶部新增「从此节点开始执行」按钮，只执行该节点及其通过有向边可达的下游节点，其余节点标记为「未执行」（`not-run`）且不会创建任务会话；运行记录新增 `startNodeId` 字段，属性区运行卡片显示本次「执行范围」。顶部「执行」仍是全量执行。
- 节点状态新增 `not-run`（未执行），仅出现在范围执行中；它不算失败，也不参与整体 `failed` 判定。
- **等待用户回复**：任务/判断节点里的 agent 调用 `ask_user_question` 向你提问后，节点不再被误判为失败或提前完成，而是进入「等待用户回复」状态：画布节点显示琥珀色「等待用户回复」，属性区列出待回答的问题并可一键打开任务会话；等待期间单节点超时暂停计时，你在任务会话里回答后节点自动继续执行到完成。检测同时覆盖阻塞式提问（提问卡住轮次）与限时提问超时后仍可回答两种宿主模式；宿主缺少会话投影服务时退回旧行为并记录 `WARN` 日志。
- **自动化发布**：新增 `npm run release:prepare -- <version>`（归档 `[Unreleased]`、升版本、同步文档里的版本描述）、`npm run release:check`（版本号 / `engines.dsh` / CHANGELOG / tag 一致性门禁）与 `npm run release:notes`（从 CHANGELOG 生成 Release 正文）；新增 tag 触发的 `.github/workflows/release.yml`，先跑测试与自检，再以 npm provenance 发布并创建附带 tarball 的 GitHub Release。发布流程支持重跑：已发布的版本与已存在的 Release 会跳过。
- **插件分发**：声明 `engines.dsh`（`>=0.2.2-rc.3 <0.3.0-0`），让插件市场与插件管理器在不兼容的 DSH 版本上拒绝安装；新增 `screenshots.json` 供插件市场详情页展示截图；文档补充 npm 安装、发现页安装与社区插件索引（awesome-dsh-plugin）收录流程。
- **英文 README**：新增 [README.en.md](README.en.md)，与中文 [README.md](README.md) 内容对应；两篇第一行提供 English / 简体中文 切换入口，仓库默认入口仍是中文版。`package.json` 的 npm 发布白名单同时包含英文版。

### Changed

- 测试与自检：新增 `test/release.test.mjs`（8 个用例），`npm test` 覆盖发布工具；`npm run check` 校验 `engines.dsh`、发布脚本、`release.yml` 与 `screenshots.json`。

### Fixed

- 修复主按钮（「执行」「从此节点开始执行」）悬停时背景变浅导致白字几乎不可见的问题。
- **修复任务完成判定**：主 agent 派发后台子代理后先输出阶段性结论并结束本轮时，节点不再被误判为「已完成」并提前启动下游。完成判定改为等待任务会话真正静默：只认最后一个 `turn/end`，且要求 Agent 空闲、宿主 `subagents.waitForChildren()` 汇合不到后台子代理工作、会话序号在检查期间不变；失败/中止的回合会尽力停止遗留的后台子代理，`cancel-tasks` 终止等待中的任务时会尽力停止其后代。宿主缺少子代理服务时退回旧行为并记录 `WARN` 日志。

## [0.1.0] - 2026-11-10

首个公开版本：DSH（DeepSeek Harness）的可视化工作流编排插件。

### Added

- 左侧栏一级页面 **「工作流编排」**：三栏布局（左侧节点面板、中间编排画布、右侧节点属性），底部为执行日志，顶部工具栏提供工作流选择、重命名、执行、终止与保存/运行状态。
- **任务节点**：每个任务节点在被调度时，通过 DSH 的 Session Controller 新建一个真实的 DSH 任务会话（会出现在对应工作区的任务列表里），并把提示词发送进去。
- **节点属性面板**：可编辑节点名称、提示词（Enter 只换行、不会启动任务）、上游上下文（带输出 / 带会话摘要 / 完全不传）、工作区、Agent 模式、权限和模型覆盖。
- **连线与调度语义**：不连线的任务同时启动；`A → B` 表示 A 完成后才启动 B；工作流必须是无环图。
- **并行网关**：汇合多个分支，所有输入分支完成后才触发网关后面的节点；网关本身不创建任务会话。
- **失败与跳过语义**：任一前序节点失败或被取消，其下游分支标记为「已跳过」，不相关分支继续执行；工作流整体最终标记为「失败」并记录错误。
- **执行 / 终止**：终止时支持两种模式——仅停止工作流（运行中的任务继续跑完）或同时终止正在运行的任务会话。
- **自动保存与持久化**：画布与最近 20 次运行记录保存到 `$DSH_HOME/workflow-orchestrator/workflows.json`，刷新或重启 DSH 后仍在；宿主半区激活标记写入 `$DSH_HOME/workflow-orchestrator/host-loaded.json`。
- **运行日志**：底部消息窗口按节点显示启动、会话 ID、完成、失败等信息，错误以 ERROR 级别展示。
- **中英文文案**：`locale/zh.json` 与 `locale/en.json` 提供插件管理器 / 设置页显示的标题与描述。
- **可直接加载的插件包结构**：`package.json` 的 `dsh.bundle.patch` 与 `dsh.client` 声明、`cordis.patch.yml` 装载行；ESM、运行时零依赖（只通过 Cordis 服务访问 DSH）、无构建步骤。
- **测试**：`node:test` 单元测试覆盖引擎调度（并行启动、串行等待、网关汇合、失败级联、两种终止模式）以及存储 / 路由（持久化往返、输入清洗、准入拦截、全部 JSON 端点）；隔离环境全链路 E2E 脚本 `tools/e2e-full.cjs`（Playwright + 真实 DSH host + 真实模型，53 项断言）。E2E 的本机配置全部通过环境变量注入（`DSH_BIN`、`DSH_E2E_PLAYWRIGHT_CORE`、`CHROME_PATH`、`DSH_E2E_*` 模型与凭据），仓库不保存本机路径、内网网关或凭据。
- **工程化**：`npm run check` 同时做包结构自检（`tools/verify-package.mjs`）与文档自检（`tools/check-docs.mjs`：相对链接、行号锚点、Mermaid 块、本机路径与凭据模式）；CI 在 ubuntu-latest / windows-latest × Node.js 20 / 22 上运行。

### Notes

- 首个版本的功能与内部接口仍可能调整；升级前请阅读本文件。
- 已知限制见 [README.md](README.md) 的「已知限制」一节（只支持并行网关、每个任务节点只执行一次、不支持循环 / 重试 / 定时触发等）。

[Unreleased]: https://github.com/czyt1988/dsh-workflow-orchestrator/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.5.1
[0.5.0]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.5.0
[0.4.0]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.4.0
[0.3.0]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.3.0
[0.2.0]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.2.0
[0.1.0]: https://github.com/czyt1988/dsh-workflow-orchestrator/releases/tag/v0.1.0
