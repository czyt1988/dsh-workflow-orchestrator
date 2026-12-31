[文档首页](../README.md) / [开发文档](README.md)

# 测试

测试分四层，越往下越快、越往上越接近真实 DSH：

| 层级 | 文件 | 数量 | 需要 DSH？ | 典型耗时 |
| --- | --- | --- | --- | --- |
| 引擎单元测试 | [`test/engine.test.mjs`](../../test/engine.test.mjs) | 69 个用例 | 否（用假执行器 / 假动作执行器 / 注入时钟） | 秒级 |
| 存储/路由集成测试 | [`test/store-routes.test.mjs`](../../test/store-routes.test.mjs) | 12 个用例 | 否（临时目录 + 假 req/res） | 秒级 |
| 双语文本测试 | [`test/i18n.test.mjs`](../../test/i18n.test.mjs) | 13 个用例 | 否（纯函数 + 源码扫描） | 毫秒级 |
| 发布工具单元测试 | [`test/release.test.mjs`](../../test/release.test.mjs) | 8 个用例 | 否（纯函数） | 毫秒级 |
| 全链路 E2E | [`tools/e2e-full.cjs`](../../tools/e2e-full.cjs) | 79 条断言（已把节点面板断言从 4 张改为 7 张，本次未复跑） | 是（隔离 `DSH_HOME` + 真实模型） | 分钟级 |

```mermaid
flowchart TB
  A["E2E · 79 条断言（未覆盖新节点）· 真实 DSH / Chromium / 模型"]
  B["集成测试 · 12 个用例 · 存储往返 + 路由 + 准入 + 新节点清洗 + 修订号"]
  C["单元测试 · 69 个用例 · DAG 调度、完成判定、定时/动作/等待节点、活图修改"]
  D["发布工具 · 8 个用例 · CHANGELOG 归档与发布门禁"]
  I["双语文本 · 13 个用例 · 文本对 / 日志 messageEn / 面板翻译表与模块加载"]
  A --> B --> C
  C -.-> E["npm test · 每次提交"]
  B -.-> E
  D -.-> E
  I -.-> E
  A -.-> F["npm run test:e2e · 发布前 / 改真实会话行为时"]
```

## 1. 单元测试：执行引擎

运行：

```powershell
npm test
# 等价于
node --test test/engine.test.mjs test/store-routes.test.mjs test/i18n.test.mjs test/release.test.mjs
```

引擎单测不启动 DSH：`WorkflowEngine` 构造函数接受 `options.executeTask` 作为测试接缝（[`lib/host/engine.js:764`](../../lib/host/engine.js#L764)），测试用 `createHarness()` 注入假执行器（[`test/engine.test.mjs:40`](../../test/engine.test.mjs#L40)）。假执行器返回 `{ sessionId, output }`，用 `deferred()` 控制完成时机，从而精确断言「谁先启动、谁在等谁」。完成判定另有 `createTurnHarness()`（[`test/engine.test.mjs:711`](../../test/engine.test.mjs#L711)），用假 `sessions` / `agents` / 可选 `subagents` 服务直接驱动 `waitForTurn()`。新增节点使用 `createControlHarness()`（`executeAction` / 假 `sessions` / 假 `agents` / `waitPollMs`）与 `createScheduleHarness()`（`now` 注入时钟 + 手动 `tickSchedules()`）；活图修改用 `createLiveHarness()`（可变定义 + 自增 `store.revision`，`edit()` 模拟运行中的保存，`liveGraphRefreshMs: 0` 可关掉轮询以便只验证调度边界），真实动作执行器在测试中**从不被调用**，不会真的关机。

| 用例 | 覆盖语义 | 位置 |
| --- | --- | --- |
| 两个不连线任务同时启动 | 无前序节点并发启动 | [`test/engine.test.mjs:113`](../../test/engine.test.mjs#L113) |
| 链式任务等待前序 | `A → B` 串行 | [`test/engine.test.mjs:135`](../../test/engine.test.mjs#L135) |
| 并行网关等待所有输入分支 | 汇合语义：分支未全完成时后继不启动 | [`test/engine.test.mjs:150`](../../test/engine.test.mjs#L150) |
| 失败只级联本分支，独立任务跑完 | `failed` → 下游 `skipped`，无关节点 `completed` | [`test/engine.test.mjs:184`](../../test/engine.test.mjs#L184) |
| `detach` 停止：停调度不停任务 | 运行中任务完成，未启动节点 `cancelled`，整体 `cancelled` | [`test/engine.test.mjs:208`](../../test/engine.test.mjs#L208) |
| `cancel-tasks` 停止：取消所有会话 | 每个运行中节点都调用 `sessionController.cancel` | [`test/engine.test.mjs:230`](../../test/engine.test.mjs#L230) |
| 校验拒绝环、空提示词、悬空网关 | `validateWorkflow` 的三类问题 | [`test/engine.test.mjs:256`](../../test/engine.test.mjs#L256) |
| 上游上下文穿过网关并区分模式 | `upstreamTaskNodes` + `composePrompt` 的 full/summary/none | [`test/engine.test.mjs:273`](../../test/engine.test.mjs#L273) |
| 从中间节点开始只执行下游范围 | `start(..., { startNodeId })` 只启动起点及后继；范围外 `not-run`，整体 `completed`，启动顺序正确 | [`test/engine.test.mjs:303`](../../test/engine.test.mjs#L303) |
| 从一条分支开始时忽略范围外网关输入 | `A→GW`、`B→GW`、`GW→C`，从 A 开始只跑 A、GW、C，B 未执行 | [`test/engine.test.mjs:342`](../../test/engine.test.mjs#L342) |
| 从网关开始时直接扇出 | 起点是并行网关时没有范围内前序也视为可启动，直接放行后继 | [`test/engine.test.mjs:369`](../../test/engine.test.mjs#L369) |
| 范围校验只看可达子图 | 范围外空提示词不阻塞；起始节点不存在、起点提示词为空会失败 | [`test/engine.test.mjs:392`](../../test/engine.test.mjs#L392) |
| 判定解析取最后一次 token | `WOF_DECISION: CONTINUE/STOP`、中英文冒号、大小写、缺失返回 `undefined` | [`test/engine.test.mjs:407`](../../test/engine.test.mjs#L407) |
| 判断节点继续 | 判定 CONTINUE；下游启动；判断节点对上下文透明 | [`test/engine.test.mjs:415`](../../test/engine.test.mjs#L415) |
| 判断节点判定终止 | STOP → 运行 `terminated`、下游 `skipped`、整体 `completed` | [`test/engine.test.mjs:452`](../../test/engine.test.mjs#L452) |
| 无效判定降级 | 默认继续；`onInvalid: 'stop'` 时终止 | [`test/engine.test.mjs:484`](../../test/engine.test.mjs#L484) |
| 终止节点 detach | 到达即终止；未启动节点跳过；在途任务跑完 | [`test/engine.test.mjs:520`](../../test/engine.test.mjs#L520) |
| 终止节点 cancel-tasks | 终止时取消在途会话，节点 `cancelled` | [`test/engine.test.mjs:555`](../../test/engine.test.mjs#L555) |
| 终止前失败 | 终止前已有失败 → 整体仍 `failed` | [`test/engine.test.mjs:592`](../../test/engine.test.mjs#L592) |
| 终止后失败 | 终止后失败的节点只记 `failed`，不翻转整体 | [`test/engine.test.mjs:613`](../../test/engine.test.mjs#L613) |
| 判断/终止节点校验 | 提示词、输入连线、上游任务、输出连线等规则 | [`test/engine.test.mjs:633`](../../test/engine.test.mjs#L633) |
| 上游上下文穿过判断节点 | `upstreamTaskNodes` 把判断节点当透明层 | [`test/engine.test.mjs:663`](../../test/engine.test.mjs#L663) |
| 回合结束但有后台子代理 | 首轮 `completed` 但 `subagents.waitForChildren` 仍汇合到工作 → 不完成；子代理唤醒新轮次后再判定 | [`test/engine.test.mjs:762`](../../test/engine.test.mjs#L762) |
| 只认最后一个回合 | 首轮成功、后续轮次 `aborted` → 任务按 `aborted` 失败 | [`test/engine.test.mjs:816`](../../test/engine.test.mjs#L816) |
| 无 `subagents` 服务时降级 | 服务缺失时退回「第一个结束轮次」的旧行为，任务仍可完成 | [`test/engine.test.mjs:859`](../../test/engine.test.mjs#L859) |
| `cancel-tasks` 终止等待中的任务 | 等待后台子代理时终止 → 取消会话、尽力停止后代并报「任务已被终止」 | [`test/engine.test.mjs:914`](../../test/engine.test.mjs#L914) |
| `waitForChildren` 抛错时降级 | 可选服务异常不应阻塞完成判定，按回合边界落定 | [`test/engine.test.mjs:884`](../../test/engine.test.mjs#L884) |
| `pendingUserQuestions` 信号解析 | 打开的 ask 调用与投影 `continued` 行按 `callId` 去重合并；工具结果关闭前台等待、投影落定后清空 | [`test/engine.test.mjs:982`](../../test/engine.test.mjs#L982) |
| 阻塞式提问挂起完成 | 提问未回答时不落定并写入 `waitingForUser`、记「等待用户回复」日志；回答后继续并清空 | [`test/engine.test.mjs:1020`](../../test/engine.test.mjs#L1020) |
| 限时提问超时后等待迟到回复 | 投影 `continued` 提问阻止提前完成；迟到回答唤醒新轮次后以新输出落定 | [`test/engine.test.mjs:1061`](../../test/engine.test.mjs#L1061) |
| 无投影服务时降级 | 超时后「仍可回答」的提问感知不到，按旧行为完成并记 `WARN` | [`test/engine.test.mjs:1114`](../../test/engine.test.mjs#L1114) |
| 等待用户时终止 | `cancel-tasks` 取消等待中的会话、清空 `waitingForUser`，节点 `cancelled` | [`test/engine.test.mjs:1146`](../../test/engine.test.mjs#L1146) |
| 定时/动作/等待的纯函数 | `nextOccurrence` 四种模式、`describeTimer`、`timerValidationProblems`、动作描述与校验 | [`test/engine.test.mjs:1278`](../../test/engine.test.mjs#L1278) |
| 新节点校验 | 定时输出连线/星期/过期一次性、动作必填网址与命令、等待目标与输出连线 | [`test/engine.test.mjs:1309`](../../test/engine.test.mjs#L1309) |
| 流程中间定时节点 | 等待到点后放行下游，节点 `timerState.firedAt` 与日志正确 | [`test/engine.test.mjs:1335`](../../test/engine.test.mjs#L1335) |
| 入口定时节点手动执行 | 一次性入口节点等待到点才放行并跑完下游；周期入口节点立即触发；手动运行消耗的一次性时刻不会被调度器（含重启后）重复补跑 | [`test/engine.test.mjs:1363`](../../test/engine.test.mjs#L1363) |
| 停止取消定时等待 | 不把运行挂到未来时间，节点 `cancelled` | [`test/engine.test.mjs:1382`](../../test/engine.test.mjs#L1382) |
| 动作节点成功/失败 | 注入假执行器，断言动作收到、摘要写入、失败级联跳过 | [`test/engine.test.mjs:1402`](../../test/engine.test.mjs#L1402) |
| 等待节点真正静默 | 目标任务运行中不完成；回合完成且连续两次静默后才放行下游 | [`test/engine.test.mjs:1443`](../../test/engine.test.mjs#L1443) |
| 等待节点遇到提问 | 任务仍在 `ask_user_question` 时不完成；回答并完成新回合后才继续 | [`test/engine.test.mjs:1474`](../../test/engine.test.mjs#L1474) |
| 等待节点遇到后台子 Agent | `waitForChildren` 仍返回有子代理工作时不算完成 | [`test/engine.test.mjs:1511`](../../test/engine.test.mjs#L1511) |
| 等待任务失败 | 节点 `failed`、下游 `skipped`、不启动任务会话 | [`test/engine.test.mjs:1546`](../../test/engine.test.mjs#L1546) |
| 停止取消等待节点 | 立即 `cancelled`，不等待外部任务 | [`test/engine.test.mjs:1574`](../../test/engine.test.mjs#L1574) |
| 候选任务列表 | 存活 Agent 入选、子 Agent 会话排除、状态与标题正确 | [`test/engine.test.mjs:1597`](../../test/engine.test.mjs#L1597) |
| 调度器自动启动 | 注入时钟：未到点不启动、到点自动启动一次并写入 `trigger`、不会重复触发 | [`test/engine.test.mjs:1662`](../../test/engine.test.mjs#L1662) |
| 调度摘要 | `count`、`nextAt`、`valid` 与周期标记 | [`test/engine.test.mjs:1685`](../../test/engine.test.mjs#L1685) |
| 运行中跳过周期触发 | 单运行约束下只启动首个运行，下一次周期跳过 | [`test/engine.test.mjs:1703`](../../test/engine.test.mjs#L1703) |
| 活图：改待执行节点 | 运行中修改待执行节点的提示词，节点启动时用新提示词，并写一条「已按最新定义继续」日志 | [`test/engine.test.mjs:2036`](../../test/engine.test.mjs#L2036) |
| 活图：追加下游节点 | 运行中把 `A → B` 扩成 `A → B → C`，C 在前序完成后执行 | [`test/engine.test.mjs:2065`](../../test/engine.test.mjs#L2065) |
| 活图：删除未启动节点 | 节点直接 `not-run` 且不再阻塞运行，整体仍 `completed` | [`test/engine.test.mjs:2100`](../../test/engine.test.mjs#L2100) |
| 活图：改已启动节点 | 已发出的提示词与执行不重来，只记「已开始的节点保持原有设置」 | [`test/engine.test.mjs:2125`](../../test/engine.test.mjs#L2125) |
| 活图：校验失败不生效 | 环图修改不采用、只警告一次，运行继续用旧图跑完 | [`test/engine.test.mjs:2148`](../../test/engine.test.mjs#L2148) |
| 活图：删除等待中的定时节点 | 取消等待并按 `not-run` 落定，运行不被挂到未来时间 | [`test/engine.test.mjs:2179`](../../test/engine.test.mjs#L2179) |
| 活图：修订号探针 | 没有节点落定时，新建节点也能被 1 秒轮询发现并启动 | [`test/engine.test.mjs:2213`](../../test/engine.test.mjs#L2213) |
| 活图：删除起始节点 | 范围执行冻结原范围，其余修改照常采用 | [`test/engine.test.mjs:2237`](../../test/engine.test.mjs#L2237) |

## 2. 集成测试：存储与路由

同样不需要 DSH。测试用 `mkdtemp` 建临时目录，把 `dshHomePath` 伪造成该目录（[`test/store-routes.test.mjs:13`](../../test/store-routes.test.mjs#L13)），并手写极简的 `req` / `res` 对象（[`test/store-routes.test.mjs:23`](../../test/store-routes.test.mjs#L23)、[`:37`](../../test/store-routes.test.mjs#L37)）驱动路由处理器。

| 用例 | 覆盖点 | 位置 |
| --- | --- | --- |
| 定义持久化并可重新加载 | `save` → 原子写 → 新实例 `load`；非法边/自环被丢弃；运行记录往返；删除 | [`test/store-routes.test.mjs:67`](../../test/store-routes.test.mjs#L67) |
| `sanitizeWorkflow` 修复恶意输入 | 默认名称、坐标 clamp、`contextMode` 归一、重复 id 重生成、坏边丢弃、settings 归一 | [`test/store-routes.test.mjs:119`](../../test/store-routes.test.mjs#L119) |
| 工作区颜色清洗与保持 | `settings.workspaceColors` 合法颜色保留、非法颜色与非对象丢弃、持久化往返 | [`test/store-routes.test.mjs:138`](../../test/store-routes.test.mjs#L138) |
| 运行记录保留起点与未执行状态 | `recordRun` 保留 `startNodeId`，节点 `not-run` 原样落盘 | [`test/store-routes.test.mjs:166`](../../test/store-routes.test.mjs#L166) |
| 路由覆盖与准入栅栏 | 403、state/create/save/run/stop、`/api/run` 透传 `startNodeId`、非法类型 400、404、405 | [`test/store-routes.test.mjs:201`](../../test/store-routes.test.mjs#L201) |
| 判断/终止节点清洗 | 节点类型、`control` 默认值与非法值归一、终止原因截断 | [`test/store-routes.test.mjs:303`](../../test/store-routes.test.mjs#L303) |
| 提前终止运行记录持久化 | `terminated / terminatedBy / terminatedReason / terminatedAt`、判断节点 `decision` 往返 | [`test/store-routes.test.mjs:339`](../../test/store-routes.test.mjs#L339) |
| 新节点输入清洗 | `timer` 模式/星期/时间/一次性时间、`action` 动作白名单与 clamp、`wait` 目标去重与默认标题 | [`test/store-routes.test.mjs:371`](../../test/store-routes.test.mjs#L371) |
| 自动触发记录持久化 | 运行记录 `trigger` 字段往返 | [`test/store-routes.test.mjs:423`](../../test/store-routes.test.mjs#L423) |
| 新路由 | `GET /api/periodic` 摘要、`GET /api/tasks` 候选、方法 405 与准入 403 | [`test/store-routes.test.mjs:458`](../../test/store-routes.test.mjs#L458) |
| 定义修订号 | `save` / `remove` 自增、`setActive` / `recordRun` 不动它、重载从 0 开始（活图探测依赖它） | [`test/store-routes.test.mjs:556`](../../test/store-routes.test.mjs#L556) |

注意：测试在删除临时目录前会重试等待最后一次写入落盘（[`test/store-routes.test.mjs:49`](../../test/store-routes.test.mjs#L49)），这是 Windows 上原子写 + 异步清理的已知需要。

### 未覆盖的部分（改这些代码时优先跑 E2E 或补用例）

- `waitForTurn()` 与真实 DSH `session/event`、真实 `subagents` 服务联动的路径（单测用假会话/假服务覆盖了判定逻辑），以及 8 秒启动宽限、6 小时超时分支；
- **后台子代理完成的真实链路**：E2E 需要构造一个会派发后台子代理的任务提示词，断言任务节点在子代理结算、主 agent 完成后续轮次之前保持「运行中」，下游节点不会提前启动；当前只有假 `subagents` 服务的单测覆盖；
- **等待用户回复的真实链路**：单测已用假会话 + 假投影覆盖判定逻辑（上表后五行）；E2E 的补法是构造一个明确要求「先调用 `ask_user_question` 询问偏好，得到回答后再输出结论」的任务提示词，断言节点先进入「等待用户回复」（面板轮询 `waitingForUser`），用页面 API 或真实 UI 回答后节点回到「运行中」并最终「已完成」，且下游拿到的是回答之后的输出。该场景依赖真实模型按提示词调用提问工具，断言较脆，先以单测为准；
- `executeTaskReal()` 里对 `sessionController` 的真实调用（创建/权限/模型/提示词）；
- 判断节点的真实模型判定、终止节点的 E2E 场景（本次 E2E 只更新了「节点面板 4→7 张卡」的断言，判断/终止与新节点的真实流程需要在真实 DSH + 模型环境中补 scenario 后再写入断言）；
- **定时节点的真实时间链路**：单测用注入时钟 + 短 `setTimeout` 覆盖一次性/周期调度、入口一次性节点等待到点、周期入口立即放行、手动运行消耗一次性触发后不重复补跑（含重启后的运行历史）与停止取消；真实 DSH 下需要等待真实时钟到点（或用一次性的近未来时间）验证自动启动，属于 E2E 待补场景；
- **动作节点的真实平台动作**：单测通过 `executeAction` 注入假执行器，绝不真的关机/重启；真实执行器只在手工验收时使用，验证时必须先保持 `dryRun: true` 或选择无害动作（`log` / `open-url`）；
- **等待任务完成节点的真实跨会话链路**：单测用假 sessions/agents 覆盖静默判定、子 Agent、提问、失败与停止；真实 DSH 下需要同时运行两个真实任务，再用手动执行的等待节点验证真正完成与子 Agent 场景；
- **运行中改画布的完整链路**：单测用 `createLiveHarness()` 覆盖了「改提示词 / 追加节点 / 删除节点 / 校验失败 / 修订号探针」的调度语义；E2E 的补法是在一个 `A → B` 的工作流点「执行」后，趁 A 还在运行（提示词里要求模型等待或用长时间任务），在属性区改 B 的提示词并追加节点 C，断言消息窗口出现「运行中检测到工作流修改，已按最新定义继续」，且 B 的新会话提示词含新内容、C 也被调度；还要断言改 A 的提示词不会重启 A；
- 浏览器半区的 React 组件逻辑（当前只由 E2E 覆盖）；新增节点卡、属性区、周期提醒条与侧栏徽标目前由只读的静态冒烟脚本（本地 `.probe/`，不入库）覆盖渲染分支，页面级交互仍需真实 E2E；
- 状态文件损坏后的 `.corrupt-*` 恢复路径。

## 3. E2E：隔离环境全链路

E2E 不碰日常 profile，所有状态都在仓库下的 `.e2e-home/` 里重建；证据写到 `.e2e/`（两者都已 gitignore）。

### 3.1 环境准备

[`bootstrapEnvironment()`](../../tools/e2e-full.cjs#L215) 依次做这些事：

1. 清空并重建 `.e2e-home/` 与 `.e2e/`，写入 `e2e-run.log`；
2. 准备隔离 home 的 `.credentials.yaml`：若设置了 `DSH_E2E_CREDENTIALS` 则复制该文件（**不读取内容**），否则依赖环境变量或已有凭据；
3. 用 `dsh --profile web --dump-config` 初始化 profile 模板；
4. 写入隔离 profile 的 `cordis.patch.yml`：挂一个 OpenAI 兼容 provider、默认模型、默认权限 `danger-full-access`；
5. 写入 profile 的 `package.json`，`dsh.profile.bundles` 包含 base、web-app 与本插件；
6. 用 `mklink /J` 把仓库目录 junction 到 profile 的 `node_modules/dsh-workflow-orchestrator`（[`ensureJunction`](../../tools/e2e-full.cjs#L169)）；
7. 删除隔离 home 里的 `workflows.json`，保证每次从空状态开始。

### 3.2 启动与驱动

```mermaid
flowchart LR
  A["bootstrapEnvironment 隔离 home + profile + junction"] --> B["pickPort 58611 起找空闲端口"]
  B --> C["spawn dsh --profile web --port N --no-open"]
  C --> D["从 stdout 提取带 token 的 URL"]
  D --> E["Playwright 启动本机 Chromium · 1500x950"]
  E --> F["逐个 scenario 执行并 check 断言"]
  F --> G["截图 / JSON 证据写 .e2e"]
  G --> H["renderReport 生成 e2e-report.md 与 .json"]
  H --> I{"失败数为 0？"}
  I -->|是| J["退出码 0"]
  I -->|否| K["退出码 2"]
  F -->|异常| L["写 99-run-error.txt · 退出码 1"]
```

- 端口：优先 `--port`（默认 58611），被占用时向上扫最多 40 个（[`tools/e2e-full.cjs:277`](../../tools/e2e-full.cjs#L277)）。
- 服务生命周期：脚本自己 spawn `dsh web`，结束（或失败）时 `taskkill` 清理；`--keep-server` 可保留现场（[`tools/e2e-full.cjs:91`](../../tools/e2e-full.cjs#L91)）。
- 浏览器：`chromium.launch({ ...(CHROME === undefined ? {} : { executablePath: CHROME }), headless: true })`，视口 1500×950（[`tools/e2e-full.cjs:1447`](../../tools/e2e-full.cjs#L1447)）。未设置 `CHROME_PATH` 时使用 Playwright 自带的 Chromium。
- 页面 API 调用：通过 `page.evaluate` 在页面上下文里 `fetch`，因此走的是真实的同源路径与准入栅栏。
- 失败证据：任何未捕获异常写 `.e2e/99-run-error.txt`，并尽量仍生成报告（[`tools/e2e-full.cjs:1486`](../../tools/e2e-full.cjs#L1486)）。

### 3.3 断言分布（79 条）

| 组 | 断言数 | 覆盖内容 |
| --- | --- | --- |
| `1-page` | 3 | 侧栏入口、三栏布局、日志位于中间列 |
| `2-palette` | 1 | 左侧提供任务、并行网关、判断、终止、定时、动作、等待任务完成七张卡片 |
| `3-node` | 3 | 点击添加、拖放添加、提示词 textarea 出现 |
| `3-inspector` | 6 | 模式/权限/模型/工作区的默认值、模型分组、字段齐全 |
| `4-enter` | 5 | Enter 只换行；无运行记录/无日志/终止按钮禁用/无新会话 |
| `5-save` | 1 | 属性修改自动保存（无需点保存） |
| `6-edge` | 2 | 拖圆点建边、SVG 连接线渲染 |
| `5-persist` | 4 | 刷新后节点、连线、提示词仍在，日志未被伪造 |
| `7-chain` | 8 | A→B 串行完成、会话 ID、日志、会话文件、工作区任务列表即时/刷新后新增 |
| `8-gateway` | 6 | 拓扑、整体完成、四节点完成、C 在 A/B 之后启动、汇合日志、空画布 |
| `9-stop` | 8 | 终止对话框、detach 四断言、cancel-tasks 三断言 |
| `10-failure` | 4 | 失败节点状态、错误信息、ERROR 日志、工作流失败 |
| `11-console` | 2 | 无 `pageerror`、无 `console.error` |
| `12-workspace` | 16 | 任务卡片工作区行与默认标记、默认调色板分色、背景色区分而边框不变、跨工作区提示条不阻塞、配色设置与持久化、恢复默认、工作区 hint |
| `13-run-from-node` | 10 | 空提示词禁用按钮、按钮位于属性区顶部、运行记录 `startNodeId`、未执行状态与虚线弱化、未执行节点无会话、启动日志、执行范围行、整体 completed |
| **合计** | **79** | 报告写入 `.e2e/e2e-report.md` 与 `.e2e/e2e-report.json` |

断言由脚本内的 `check(group, name, pass, detail)` 记录（[`tools/e2e-full.cjs:106`](../../tools/e2e-full.cjs#L106)），报告由 [`renderReport()`](../../tools/e2e-full.cjs#L1375) 生成。

> 本次新增节点改动只调整了 `2-palette` 的 4→7 张卡片断言，**未在本机复跑 E2E**（环境缺少 DSH 桌面端 / Playwright / 模型凭据）；新增节点的真实 E2E 场景与截图刷新列为发布前手工项。断言总数仍为 79（只改了一条断言的内容）。

### 3.4 为什么 E2E 不进 CI

- 需要**真实模型凭据**与可访问的模型网关，CI 环境没有；
- 需要本机 Chrome 与 `playwright-core`，还要拉起完整 DSH 进程；
- 单个场景要等真实模型轮次，整轮是分钟级，且失败排查依赖截图/JSON 证据；
- CI 目前只跑 `npm test` 与 `npm run check` 这类无需外部凭据的检查。

因此 **E2E 是发布前或改动真实会话行为时的手工验证步骤**，不是每次提交的必跑项。

### 3.5 本机化配置（环境变量）

脚本不含任何本机绝对路径，仓库根由 `__dirname` 推导；换机器或接自己的模型网关时，用下面的环境变量注入即可：

| 环境变量 | 用途 | 默认值 |
| --- | --- | --- |
| `DSH_BIN` | DSH CLI 入口 `lib/bin.js` | 从 `@deepseek-ai/dsh` 模块解析 |
| `DSH_E2E_PLAYWRIGHT_CORE` | `playwright-core` 包路径 | 按模块名解析 `playwright-core` / `playwright` |
| `CHROME_PATH` | 浏览器可执行文件 | Playwright 自带 Chromium |
| `DSH_E2E_PROVIDER` / `DSH_E2E_PROVIDER_DISPLAY` | 隔离 profile 的模型 provider id / 显示名 | `e2e` / `E2E` |
| `DSH_E2E_MODEL` | 模型 id | `e2e-model` |
| `DSH_E2E_BASE_URL` | OpenAI 兼容网关地址 | `https://api.example.com/v1` |
| `DSH_E2E_API_KEY_ENV` | API Key 所在环境变量名 | `DSH_E2E_API_KEY` |
| `DSH_E2E_CREDENTIALS` | 复制进隔离 home 的 `.credentials.yaml` | 不复制 |

断言里的模型分组与默认模型会跟随上述变量（`${provider}::${model}`），因此换 provider 不需要改脚本。

## 4. 如何新增测试

### 4.1 加引擎用例

1. 在 [`test/engine.test.mjs`](../../test/engine.test.mjs) 里用 `createHarness({ executeTask })` 建引擎；
2. 用 `task()` / `gateway()` / `workflow()` 构造定义；
3. 用 `deferred()` 控制假执行器的完成时机，用 `waitFor()` 等状态；
4. 断言运行结果（`recorded[0]`）与节点状态，必要时断言 `cancels`；
5. 范围执行用 `engine.start(workflowId, undefined, { startNodeId })` 启动，断言范围内节点被启动、范围外节点是 `not-run`（不创建会话）、`recorded[0].startNodeId` 正确。

要求：用例之间不共享状态；不依赖真实计时器精度；每个用例只验证一条调度语义。

### 4.2 加存储/路由用例

1. 用 `withTempDir()` + `fakeCtx(dir)` 建独立 `DSH_HOME`；
2. 存储用例直接 `new WorkflowStore(...)`，路由用例用 `createRouteHandler({ store, engine, catalogs, connection })`；
3. `call(method, path, body)` 风格断言 `status` 与 `payload`（参考现有第三个用例）；
4. 断言后记得 `persist()` / 等待写入，避免 Windows 上临时目录删除失败。

### 4.3 加 E2E 场景

1. 在 [`tools/e2e-full.cjs`](../../tools/e2e-full.cjs) 里新增 `scenarioXxx()`，用 `check()` 记录断言；
2. 需要证据时用 `screenshot(name)` 与 `writeEvidence(name, value)`，命名沿用 `NN-name`；
3. 在文件底部的主流程里按顺序调用（[`tools/e2e-full.cjs:1440`](../../tools/e2e-full.cjs#L1440)）；
4. 断言必须来自真实界面/接口行为，禁止手写固定 JSON 冒充结果；
5. 新增断言会改变报告总数，同步更新本文的分布表。

> 新增测试文件后，记得把它加入 [`package.json:23`](../../package.json#L23) 的 `scripts.test`，否则 `npm test` 不会执行。

### 4.4 加发布工具用例

发布工具是纯函数，直接在 [`test/release.test.mjs`](../../test/release.test.mjs) 里加用例：

1. 用固定字符串构造一份最小 CHANGELOG（至少 `[Unreleased]`、一个旧版本段与两条链接定义）；
2. 断言 `archiveRelease` 改写后的段落顺序、`[Unreleased]` 是否清空、compare / release 链接是否指向新版本；
3. 断言 `changelogProblems` 在缺日期、未归档、链接不匹配时给出预期问题；
4. 涉及新格式时先改 [`tools/lib/changelog.mjs`](../../tools/lib/changelog.mjs)，再补用例；
5. 新增带版本号的文档时，同步 [`tools/release-prepare.mjs`](../../tools/release-prepare.mjs) 的 `VERSION_RULES`，否则 `release:prepare` 会因为匹配不到而失败（这是刻意的：宁可停下，也不要留下过期的版本号）。

### 4.5 加双语用例

[`test/i18n.test.mjs`](../../test/i18n.test.mjs) 有两部分，改文案时按需补：

1. **宿主文本**：直接用 `b()` / `renderText()` / `textPair()` 断言两种语言；新增日志时用一个最小 harness 跑完一次运行，断言每条 `run.log` 都有非空 `messageEn`、且英文里没有中文残留（用户数据除外）；
2. **面板翻译表**：测试会从 [`lib/client.js`](../../lib/client.js) 抽出 `/* i18n:en:start */` 与 `/* i18n:en:end */` 之间的 JSON，检查它是合法 JSON、每条 `t('…')` 都有对应英文、占位符集合一致、没有未被使用的条目，并扫描 `/* i18n:source:start */` 标记的常量表之外是否还残留中文字面量；
3. **模块加载**：同一个文件还会用假的 `window.__ModuleLoader__` / `document` / React 执行一次浏览器半区，确认插件注册、`inject` 与 `apply()` 都能跑通，按语言各注册一份词典且中文词典是原文的恒等映射；
4. 故意漏翻一条文案跑一次 `npm test`，确认失败信息能直接指出缺失的键，再补上英文。

## 5. 采集文档截图

文档截图来自真实 E2E 运行（或真实手工操作），**不要用设计稿或拼接图冒充实现**。

1. 跑 `npm run test:e2e`，在 `.e2e/` 得到 `NN-name.png` 与同名 `.txt` 证据；
2. 按内容挑选对应场景，复制到 [`docs/assets/images/`](../assets/images/) 并改成文档用名。当前映射（见 [`AGENTS.md`](../../AGENTS.md) 第 9 节）：

| 文档用图 | E2E 来源 | 内容 |
| --- | --- | --- |
| `panel-overview.png` | `10-panel.png` | 三栏总览 + 空态 |
| `add-node.png` | `11-node.png` | 点击节点卡新增节点 |
| `inspector.png` | `12-inspector.png` | 属性区完整字段 |
| `connect-edge.png` | `13-edge.png` | 节点连线 |
| `enter-no-run.png` | `13-enter-no-run.png` | Enter 只换行 |
| `persistence.png` | `14-persistence.png` | 刷新后仍持久化 |
| `chain-run.png` | `15-chain-run.png` | A→B 串行成功 |
| `gateway-graph.png` | `17-gateway-graph.png` | 网关拓扑 |
| `gateway-run.png` | `18-gateway-run.png` | 网关汇合执行 |
| `stop-dialog.png` | `19-stop-dialog.png` | 终止对话框 |
| `stop-detach.png` | `20-stop-detach.png` | 仅停止工作流 |
| `stop-cancel.png` | `21-stop-cancel.png` | 停止并终止任务 |
| `failure.png` | `22-failure.png` | 失败节点与 ERROR 日志 |
| `workspace-colors.png` | `23-workspace-colors.png` | 跨工作区提示条、卡片工作区行与分色、属性区配色设置 |
| `run-from-node.png` | `24-run-from-node.png` | 从节点开始执行后的未执行节点、执行范围与启动日志 |

3. 保持 1500×950 的界面比例与中文文案（换成英文界面时保持英文文案，同一批截图不要混语言）；截图里不要出现真实会话内容、个人路径或凭据；
4. `npm run check` 会校验截图目录至少 8 张 PNG（[`tools/verify-package.mjs:239`](../../tools/verify-package.mjs#L239)），并检查 `docs/` 下的必备文件；其中的 `npm run check:docs` 还会校验所有文档的相对链接、图片、Mermaid 块与敏感内容（[`tools/check-docs.mjs:80`](../../tools/check-docs.mjs#L80)）；
5. 用户文档引用截图时使用标准 Markdown 图片语法：路径指向 `../assets/images/` 下的 PNG，alt 用中文，下一行写 `*图 N：一句话说明。*`。

## 相关文档

- 本地命令与排障：[开发环境](development.md)
- CI 与发布检查：[打包与发布](packaging-and-release.md)
- 调度语义细节：[执行引擎](execution-engine.md)
