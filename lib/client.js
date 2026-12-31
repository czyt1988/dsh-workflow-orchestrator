/**
 * dsh-workflow-orchestrator — browser half.
 *
 * Loaded through the DSH client module loader (`window.__ModuleLoader__`); the
 * factory receives the module table's `require`, so `react` resolves to the
 * shell's own copy and this file bundles no framework.
 *
 * The panel is a first-level page: it registers one `main` keyed slot occupant
 * plus a left-sidebar entry. Its three columns mirror the requested design —
 * node palette, workflow canvas, node inspector — with the execution log below.
 */
window.__ModuleLoader__.load({
  id: 'dsh-workflow-orchestrator',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    /** Bound translate function; replaced by the locale service inside apply. */
    let translate = (key) => key
    /** The Client locale service, once the plugin is applied. */
    let localeService

    /** Translate one panel string; params fill the `{name}` placeholders. */
    function t(key, params) {
      return translate(key, params)
    }

    /** Whether the active UI language reads Simplified Chinese. */
    function uiIsChinese() {
      return String(localeService?.getSnapshot?.().active ?? 'zh').startsWith('zh')
    }

    /**
     * Pick one host-provided text field in the active UI language.
     * The host stores the Chinese text in `field` and, for the messages it
     * authors itself, the English variant in the `fieldEn` sibling.
     */
    function pickText(record, field) {
      if (record === null || record === undefined) return undefined
      if (!uiIsChinese()) {
        const english = record[`${field}En`]
        if (typeof english === 'string' && english !== '') return english
      }
      const value = record[field]
      return typeof value === 'string' ? value : undefined
    }

    // ---------------------------------------------------------------------
    // constants
    // ---------------------------------------------------------------------
    const PANEL_KEY = 'workflow-orchestrator'
    const API_ROOT = 'workflow-orchestrator/api'
    const STYLE_ID = 'dsh-workflow-orchestrator-style'
    const NODE_WIDTH = 214
    const TASK_HEIGHT = 136
    const GATEWAY_HEIGHT = 86
    const CONTROL_CARD_HEIGHT = 118
    const TASK_DRAG_TYPE = 'application/x-dsh-workflow-node'
    // Default canvas colors for workspaces, in first-appearance order.
    const WORKSPACE_PALETTE = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#ca8a04', '#dc2626']
    const NODE_TYPES = ['task', 'parallel', 'judge', 'terminate', 'timer', 'action', 'wait']
    const SUPPORTED_DROP_TYPES = new Set(NODE_TYPES)

    // ---------------------------------------------------------------------
    // locale
    // ---------------------------------------------------------------------
    // Every visible string goes through the DSH Client locale service.
    // EN_TEXT maps the Simplified-Chinese source copy to its English
    // translation; the Chinese dictionary is the identity map derived from
    // those keys, so a missing translation still renders the source text.
    const I18N_NS = 'workflowOrchestrator'
    /* i18n:en:start */
    const EN_TEXT = {
      "未知时间": "Unknown time",
      "定时节点": "Timer node",
      "一次性 · {time}": "One time · {time}",
      "一次性 · 时间未设置": "One time · no time set",
      "每 {hours} 小时": "Every {hours} hours",
      "每 {minutes} 分钟": "Every {minutes} minutes",
      "未选择星期": "No weekdays selected",
      "每周 {days} {clock}": "{days} at {clock}",
      "每天 {clock}": "Every day at {clock}",
      "即将触发": "Triggering soon",
      "约 {seconds} 秒后": "in ~{seconds}s",
      "约 {minutes} 分钟后": "in ~{minutes} min",
      "约 {hours} 小时 {minutes} 分钟后": "in ~{hours}h {minutes}m",
      "约 {days} 天 {hours} 小时后": "in ~{days}d {hours}h",
      "{count} 个待回答问题": "{count} open questions",
      "当前不在运行列表中（已选）": "Not in the running list (selected)",
      "正在读取正在运行的任务…": "Loading running tasks…",
      "当前没有检测到正在运行的任务。等任务开始运行后点「刷新」，或稍后自动刷新。": "No running tasks detected. Press Refresh once a task starts, or wait for the automatic refresh.",
      "等待节点最多选择 30 个任务": "A wait node can select up to 30 tasks",
      "已选 {count} 个任务（已达上限 {max} 个）": "{count} tasks selected (limit {max})",
      "已选 {count} 个任务（最多 {max} 个）": "{count} tasks selected (up to {max})",
      "重新读取正在运行的任务": "Reload running tasks",
      "刷新中…": "Refreshing…",
      "刷新列表": "Refresh list",
      "读取任务列表失败：{error}": "Failed to load tasks: {error}",
      "列表来自 DSH 当前仍存活的真实任务会话（已排除子 Agent 会话）。节点会每 10 秒检查一次：只有任务真正结束（空闲、没有仍在执行的子 Agent、也没有待回答的提问）才继续流转；被等待的任务失败时本节点也会失败。": "The list shows live DSH task sessions (subagent sessions excluded). The node checks every 10 seconds and continues only once the tasks have truly ended (idle, no running subagents and no unanswered questions); if a waited task fails, this node fails too.",
      "保存失败：{error}": "Save failed: {error}",
      "工作流 1": "Workflow 1",
      "加载工作流失败：{error}": "Failed to load workflows: {error}",
      "工作流 {index}": "Workflow {index}",
      "已新建「{name}」": "Created {name}",
      "新建失败：{error}": "Failed to create: {error}",
      "工作流正在运行，先终止后再删除": "The workflow is running; stop it before deleting",
      "确定删除工作流「{name}」吗？画布和运行记录会一并删除。": "Delete the workflow {name}? Its canvas and run history will be removed too.",
      "删除失败：{error}": "Delete failed: {error}",
      "并行网关": "Parallel gateway",
      "终止节点": "Terminate node",
      "定时 {index}": "Timer {index}",
      "动作 {index}": "Action {index}",
      "等待任务完成 {index}": "Wait {index}",
      "判断 {index}": "Judge {index}",
      "任务 {index}": "Task {index}",
      "这两个节点已经连过线了": "These two nodes are already connected",
      "未命名任务": "Unnamed task",
      "已从「{title}」开始执行": "Started from {title}",
      "工作流已启动": "Workflow started",
      "启动失败：{error}": "Failed to start: {error}",
      "已请求停止工作流并终止运行中的任务": "Requested a stop of the workflow and cancellation of running tasks",
      "已请求停止工作流，运行中的任务将继续执行": "Requested a stop of the workflow; running tasks will keep going",
      "终止失败：{error}": "Failed to stop: {error}",
      "已复制会话 ID：{id}": "Session ID copied: {id}",
      "会话 ID：{id}": "Session ID: {id}",
      "连入：从这里接到上一个节点的输出": "Input: connect the previous node's output here",
      "连出：拖到下一个节点左侧的圆点": "Output: drag to the dot on the left of the next node",
      "等待所有输入分支完成": "Waits for all incoming branches",
      "到达即提前结束工作流": "Ends the workflow early when reached",
      "定时": "Timer",
      "动作": "Action",
      "等待": "Wait",
      "{action} · 试运行": "{action} · dry run",
      "{action} · 会真实执行": "{action} · real action",
      "等待 {count} 个任务真正完成": "Waits for {count} tasks to finish",
      "尚未选择要等待的任务": "No tasks selected yet",
      "已触发": "Fired",
      "定时等待已结束": "Timer wait ended",
      "起始节点 · 到点自动启动工作流": "Entry node · starts the workflow on time",
      "到达后等待触发时间": "Waits for the trigger time after arrival",
      "{seconds} 秒缓冲": "{seconds}s buffer",
      "已完成 {done}/{total}": "{done}/{total} done",
      "· 每 10 秒检查": "· checks every 10s",
      "到达后轮询所选任务，全部完成才继续": "Polls the selected tasks after arrival; continues when all finish",
      "判断": "Judge",
      "任务": "Task",
      "尚未填写判定提示词": "No judge prompt yet",
      "尚未填写提示词": "No prompt yet",
      "尚未解析到任务会话的工作区": "No workspace resolved for the task session",
      "工作区：{workspace}（{source}）": "Workspace: {workspace} ({source})",
      "继承工作流默认": "inherited from workflow default",
      "节点指定": "set on node",
      "未设置工作区": "No workspace",
      "默认": "Default",
      "不带上游": "No upstream",
      "带上游摘要": "Upstream summary",
      "带上游输出": "Upstream output",
      "判断节点的判定结果": "Judge decision",
      "判定：终止": "Decision: stop",
      "判定：继续": "Decision: continue",
      "任务节点": "Task node",
      "新建一个真实任务会话，填提示词、工作区、模式、权限和模型。": "Creates a real task session with a prompt, workspace, mode, permission and model.",
      "等待所有连入分支完成后，再同时触发后续节点。": "Waits for all incoming branches to finish, then triggers the downstream nodes together.",
      "判断节点": "Judge node",
      "新增一个真实会话来评估上游输出，判定继续或提前结束工作流。": "Creates a real session that evaluates upstream output and decides whether to continue or end the workflow early.",
      "到达后立即提前结束本次工作流，后续节点不再执行。": "Ends this workflow as soon as it is reached; downstream nodes do not run.",
      "在指定时间或按周期触发开始；作为起始节点时会到点自动启动整个工作流。": "Triggers at a set time or on a schedule; as an entry node it starts the whole workflow on time.",
      "动作节点": "Action node",
      "执行一个系统或网络动作：自动关机、重启、睡眠、锁屏、打开网址、运行命令等。": "Runs a system or network action: shut down, restart, sleep, lock the screen, open a URL, run a command and more.",
      "等待任务完成": "Wait for tasks",
      "勾选一个或多个正在运行的任务，等它们真正完成后才继续往下流转。": "Select one or more running tasks and continue only after they truly finish.",
      "工作流节点": "Workflow nodes",
      "拖到中间画布，或点击直接添加": "Drag onto the canvas, or click to add",
      "拖拽节点到画布；从节点右侧圆点拖到另一个节点左侧圆点即可连线。": "Drag a node onto the canvas; drag from its right dot to the left dot of another node to connect them.",
      "开始编排你的工作流": "Start building your workflow",
      "从左侧拖入「任务节点」「判断节点」「终止节点」「并行网关」「定时节点」「动作节点」或「等待任务完成」；不连线的任务会同时启动。": "Drag a Task node, Judge node, Terminate node, Parallel gateway, Timer node, Action node or Wait for tasks from the left; unconnected tasks start together.",
      "使用默认模型": "Use the default model",
      "画布中还没有使用工作区的任务节点或判断节点": "No task or judge nodes on the canvas use a workspace yet",
      "{count} 个节点": "{count} nodes",
      "设置「{name}」的节点卡片背景色": "Set the node card background for {name}",
      "恢复正常调色板颜色": "Restore the default palette color",
      "恢复默认": "Reset",
      "在画布中选择一个节点，即可在这里编辑它的提示词、工作区、模式、权限与模型。": "Select a node on the canvas to edit its prompt, workspace, mode, permission and model here.",
      "工作流默认工作区": "Workflow default workspace",
      "未设置": "Not set",
      "节点未单独选择工作区时，使用这里的工作区。": "Used when a node does not pick its own workspace.",
      "节点工作区配色": "Node workspace colors",
      "背景色仅用于画布区分，不改变任务会话所属工作区；卡片边框仍表示运行状态。": "Background colors only tell workspaces apart on the canvas; they do not change the session workspace. Card borders still show run status.",
      "当前画布：{tasks} 个任务节点，{judges} 个判断节点，{terminates} 个终止节点，{gateways} 个并行网关，{timers} 个定时节点，{actions} 个动作节点，{waits} 个等待任务节点。": "This canvas: {tasks} task nodes, {judges} judge nodes, {terminates} terminate nodes, {gateways} parallel gateways, {timers} timer nodes, {actions} action nodes, {waits} wait nodes.",
      "键盘 Delete 可以删除选中的节点或连线。": "Press Delete to remove the selected node or edge.",
      "网关": "Gateway",
      "节点名称": "Node name",
      "并行网关不创建任务会话，只负责汇合：所有连入分支都完成后，它才会激活后续节点。": "A parallel gateway creates no task session and only joins branches: once every incoming branch finishes, it activates the downstream nodes.",
      "删除网关": "Delete gateway",
      "终止": "Terminate",
      "终止原因": "Termination reason",
      "可选，例如：结果已足够，无需继续": "Optional, e.g. the result is enough, no need to continue",
      "会写入运行日志和运行记录，便于说明为什么提前结束。": "Written to the run log and run record to explain why the workflow ended early.",
      "终止后在途任务": "In-flight tasks after termination",
      "终止节点不创建任务会话。所有前序任务完成后，它会立即提前结束本次工作流：未启动的节点标记为「已跳过」，在途任务按上面的策略处理。": "A terminate node creates no task session. Once all preceding tasks finish, it ends this workflow right away: nodes that never started are marked Skipped, and in-flight tasks follow the policy above.",
      "删除终止节点": "Delete terminate node",
      "由宿主调度器按间隔计算": "Computed by the host scheduler at the interval",
      "到达该节点后，等待约 {minutes} 分钟再触发": "After reaching this node, waits about {minutes} minutes before firing",
      "触发方式": "Trigger mode",
      "触发时间": "Trigger time",
      "使用本机本地时间。作为起始节点时，到点会自动启动整个工作流；手动执行时也会等到设定时间再继续。": "Uses this machine's local time. As an entry node it starts the whole workflow on time; a manual run also waits until the set time before continuing.",
      "⚠ 这个时间已经过去": "⚠ This time is in the past",
      "运行前校验会失败，请改为未来的时间。": "Pre-run validation will fail; choose a future time.",
      "触发时间（本地时间）": "Trigger time (local time)",
      "例如 03:00 表示每天凌晨 3 点触发。": "For example, 03:00 fires at 3 AM every day.",
      "星期几": "Weekdays",
      "至少选择一天；如果全部取消，运行前校验会提示。": "Select at least one day; if all are cleared, pre-run validation warns about it.",
      "⚠ 还没有选择星期": "⚠ No weekdays selected",
      "每周触发至少需要一天，否则运行前校验会失败。": "Weekly triggering needs at least one day, otherwise pre-run validation fails.",
      "重复间隔（分钟）": "Repeat interval (minutes)",
      "从本次触发时刻开始计时，例如 30 表示每 30 分钟触发一次（至少 1 分钟）。": "Counts from each trigger; for example 30 fires every 30 minutes (minimum 1 minute).",
      "下次触发：": "Next trigger: ",
      "时间未设置": "No time set",
      "节点位置：": "Node position: ",
      "起始节点（到点自动启动整个工作流）": "Entry node (starts the whole workflow on time)",
      "流程中间（到达后等待下一次触发时间再继续）": "Mid-flow (waits for the next trigger after arrival)",
      "⚠ 这是周期重复触发": "⚠ This timer repeats",
      "该定时节点是起始节点：到点会自动启动整个工作流，每次触发都会消耗 token，并在后台反复执行。": "This timer is an entry node: it starts the whole workflow on time, consumes tokens on every trigger and keeps running in the background.",
      "该定时节点位于流程中间：每次运行到达这里都会等待下一次触发时间，然后继续执行下游节点。": "This timer sits mid-flow: each run waits here for the next trigger, then continues to the downstream nodes.",
      "面板顶部和左侧栏「工作流编排」入口会提醒当前有多少个周期性触发的工作流；如只想触发一次，请把触发方式改成「一次性触发」。": "The panel header and the Workflow orchestrator entry in the sidebar show how many periodic workflows exist; to trigger only once, switch the mode to One time.",
      "该节点不会自动启动工作流，因此不会计入面板顶部与侧栏的周期提醒；它只在本次运行到达后等待下一次触发。": "This node never starts the workflow by itself, so it is not counted in the periodic warnings at the panel header or sidebar; it only waits for the next trigger after this run reaches it.",
      "节点状态": "Node status",
      "等待触发": "Waiting to trigger",
      "{countdown}（预计 {time}）": "{countdown} (expected {time})",
      "删除定时节点": "Delete timer node",
      "动作类型": "Action type",
      "动作节点已执行": "Action node executed",
      "试运行（不会产生实际动作）": "Dry run (performs no real action)",
      "真实执行（会产生实际动作）": "Real execution (performs the action)",
      "默认开启：节点只写日志并显示将要执行的动作，安全地跑通编排。": "On by default: the node only writes a log line and shows the action it would perform, so you can test the flow safely.",
      "已关闭试运行：工作流到达这里时会真的执行所选动作。": "Dry run is off: the workflow really performs the selected action when it reaches this node.",
      "缓冲时间（秒）": "Buffer (seconds)",
      "至少 10 秒，默认 60 秒。倒计时内可以用「取消已计划的关机/重启」动作或系统命令取消。": "At least 10 seconds, 60 by default. You can cancel during the countdown with the Cancel scheduled shutdown/restart action or a system command.",
      "关机提示文字": "Shutdown message",
      "可选，例如：工作流已完成，即将关机": "Optional, e.g. The workflow is done, shutting down",
      "会作为系统关机/重启提示显示（Windows /c 参数，最多 200 字）。": "Shown as the system shutdown/restart message (Windows /c parameter, up to 200 characters).",
      "网址": "URL",
      "必须是 http:// 或 https:// 开头的地址。": "Must start with http:// or https://.",
      "HTTP 方法": "HTTP method",
      "请求体（JSON）": "Request body (JSON)",
      "可选；填写后会以 application/json 发送。": "Optional; sent as application/json when filled.",
      "文件或文件夹路径": "File or folder path",
      "命令": "Command",
      "例如：Get-Process | Sort-Object CPU -Descending | Select-Object -First 5": "For example: Get-Process | Sort-Object CPU -Descending | Select-Object -First 5",
      "Windows 下通过 PowerShell 执行，其它平台通过默认 shell 执行；退出码非 0 会让节点失败。": "Runs through PowerShell on Windows and the default shell elsewhere; a non-zero exit code fails the node.",
      "工作目录（可选）": "Working directory (optional)",
      "留空使用 DSH 当前目录": "Leave empty to use the DSH working directory",
      "超时时间（秒）": "Timeout (seconds)",
      "日志文字": "Log text",
      "只会写进运行日志，不做任何系统操作。": "Only written to the run log; no system action is performed.",
      "⚠ 动作配置不完整": "⚠ Action is incomplete",
      "这个动作需要填写以 http:// 或 https:// 开头的有效网址。": "This action needs a valid URL starting with http:// or https://.",
      "GET 请求不能带请求体，请改用 POST/PUT/PATCH，或清空请求体。": "A GET request cannot carry a body; switch to POST/PUT/PATCH or clear the body.",
      "这个动作需要填写要打开的文件或文件夹路径。": "This action needs the path of the file or folder to open.",
      "这个动作需要填写要运行的命令。": "This action needs the command to run.",
      "⚠ 这个节点会真的操作你的电脑": "⚠ This node really acts on your computer",
      "{action}会在工作流到达这里时立即执行。如果工作流由周期性定时节点自动触发，它可能在半夜无人值守时执行。": "{action} runs as soon as the workflow reaches this node. If a periodic timer starts the workflow automatically, it may run unattended in the middle of the night.",
      "当前为试运行": "Dry run is on",
      "节点不会真的执行系统动作。确认编排无误后，取消上面的「试运行」勾选即可真正启用。": "The node performs no real system action. Once the flow looks right, clear the Dry run checkbox above to enable it.",
      "动作节点不创建任务会话，也不进入下游上下文。它通常放在最后作为收尾；也可以串在中间，执行完成后继续后续节点。": "An action node creates no task session and adds nothing to downstream context. It usually sits last as a finish step, but can also run mid-flow and let later nodes continue afterwards.",
      "执行结果": "Output",
      "删除动作节点": "Delete action node",
      "选择要等待的任务": "Tasks to wait for",
      "还没有选择任务": "No tasks selected",
      "勾选上面的任务后再执行工作流；没有选择任务时运行前校验会阻止启动。": "Select tasks above before running the workflow; pre-run validation blocks the start when none are selected.",
      "已选择 {count} 个任务：{names}": "{count} tasks selected: {names}",
      "节点会每 10 秒检查一次所选任务是否真正完成：主 Agent 空闲、没有仍在执行的后台子 Agent、也没有待回答的提问，才算完成。被等待的任务失败时本节点失败，下游不会继续。": "The node checks every 10 seconds whether the selected tasks have truly finished: the main agent is idle, no background subagents are still running and no questions are waiting. If a waited task fails, this node fails and downstream nodes do not run.",
      "等待进度": "Wait progress",
      "剩余 {count} 个": "{count} remaining",
      "「{name}」{status}": "{name}: {status}",
      "已完成": "Completed",
      "失败": "Failed",
      "等待中": "Pending",
      "最近一次检查：{time}": "Last check: {time}",
      "结果": "Result",
      "删除等待节点": "Delete wait node",
      "工作流正在运行，先终止后再从节点开始执行": "The workflow is running; stop it before running from a node",
      "该节点还没有填写提示词，无法从它开始执行": "This node has no prompt yet, so it cannot start the run",
      "跳过该节点之前的所有节点，从该节点及其下游开始执行": "Skips every node before this one and runs from this node and its downstream nodes",
      "从此节点开始执行": "Run from this node",
      "判定提示词": "Judge prompt",
      "提示词": "Prompt",
      "写清楚评估标准：什么情况下应该继续、什么情况下应该终止。Enter 只换行；引擎会在末尾自动追加判定输出契约。": "Describe the evaluation clearly: when to continue and when to stop. Enter only adds a line break; the engine appends the decision output contract automatically.",
      "输入这个任务会话要执行的提示词。Enter 只换行，不会启动任务；点击顶部「执行」才会按编排启动工作流。": "Enter the prompt this task session should execute. Enter only adds a line break and does not start the task; press Run at the top to start the workflow as composed.",
      "判断节点会创建一个真实任务会话，按这段指令评估上游输出。": "A judge node creates a real task session that evaluates upstream output with this instruction.",
      "上游上下文": "Upstream context",
      "判定输出契约": "Decision output contract",
      "引擎会自动在提示词末尾追加：最后单独一行输出 WOF_DECISION: CONTINUE（继续）或 WOF_DECISION: STOP（终止）。判定 STOP 时工作流提前结束，后续节点不再执行。": "The engine appends to the prompt automatically: output WOF_DECISION: CONTINUE or WOF_DECISION: STOP on its own last line. A STOP decision ends the workflow early and downstream nodes do not run.",
      "下游任务仍会收到被判断任务的上游输出；判断节点本身对上下文透明。": "Downstream tasks still receive the upstream output of the judged task; the judge node itself is transparent to context.",
      "无效判定处理": "Invalid decision handling",
      "工作区": "Workspace",
      "使用工作流默认工作区": "Use the workflow default workspace",
      "新建的任务会话会出现在这个工作区的任务列表里。当前工作流涉及 {count} 个工作区，卡片背景色用于区分。": "New task sessions appear in this workspace's task list. This workflow spans {count} workspaces; card background colors tell them apart.",
      "新建的任务会话会出现在这个工作区的任务列表里。": "New task sessions appear in this workspace's task list.",
      "模式": "Mode",
      "使用默认模式": "Use the default mode",
      "对应 DSH 新建任务时的 Agent 模式（默认「标准模式」）。": "Matches the DSH agent mode for new tasks (Standard mode by default).",
      "权限": "Permission",
      "使用默认权限": "Use the default permission",
      "任务会话创建后立即应用该权限预设；默认使用完全权限。": "The permission preset is applied as soon as the task session is created; full permission is used by default.",
      "模型": "Model",
      "默认使用 DSH 当前默认模型，也可以为单个任务覆盖。": "Uses the current DSH default model; a single task can override it.",
      "判定为终止时": "When the decision is stop",
      "任务会话正在等待你的回复": "The task session is waiting for your reply",
      "打开任务会话查看并回答问题。": "Open the task session to view and answer the questions.",
      "选项：{options}": "Options: {options}",
      "回答后节点会继续执行；不想等了可以点顶部「终止」。": "The node continues after you answer; if you no longer want to wait, press Stop at the top.",
      "判定结果": "Decision",
      "终止工作流": "Stop workflow",
      "继续": "Continue",
      "执行范围": "Run scope",
      "全部节点": "All nodes",
      "从「{name}」开始（跳过 {count} 个节点）": "Starts from {name} (skips {count} nodes)",
      "任务会话": "Task session",
      "启动工作流后，这里会显示新建的任务会话 ID。": "The new task session ID appears here after the workflow starts.",
      "打开任务会话": "Open task session",
      "已复制会话 ID": "Session ID copied",
      "复制 ID": "Copy ID",
      "删除节点": "Delete node",
      "工作流已提前结束": "The workflow ended early",
      "提前终止（{name}）": "Ended early ({name})",
      "提前终止": "Ended early",
      "消息窗口": "Messages",
      "用时 {duration}": "Elapsed {duration}",
      "仅清除当前显示的日志，不删除运行记录": "Clears the visible log only; run history is kept",
      "清空显示": "Clear view",
      "暂无执行日志。点击顶部「执行」后，这里会显示每个节点的启动、完成和错误信息。": "No run log yet. Press Run at the top and this area shows each node's start, completion and errors.",
      "，共 {count} 个": ", {count} in total",
      "当前有 {count} 个周期性触发的工作流会自动启动并消耗 token：{names}。": "{count} periodic workflows start automatically and consume tokens: {names}.",
      "下一次自动触发（计划时间）：{time}。": "Next automatic trigger (scheduled): {time}.",
      "其中 {count} 个工作流校验未通过，自动触发会失败。": "{count} of them fail validation, so automatic triggering will fail.",
      "如不需要周期执行，请在定时节点属性里改成「一次性触发」，或删除该定时节点。": "If you do not need periodic runs, switch the timer node to One time or delete the timer node.",
      "当前已经在这个周期性工作流里": "You are already in this periodic workflow",
      "切换到周期性触发的工作流": "Switch to the periodic workflow",
      "查看": "View",
      "工作流编排": "Workflow orchestrator",
      "切换工作流": "Switch workflow",
      "工作流名称": "Workflow name",
      "重命名当前工作流": "Rename the current workflow",
      "新建工作流": "New workflow",
      "新建": "New",
      "删除当前工作流": "Delete the current workflow",
      "删除": "Delete",
      "保存中…": "Saving…",
      "保存失败": "Save failed",
      "已保存": "Saved",
      "按当前编排启动工作流": "Run the workflow as currently composed",
      "执行": "Run",
      "终止正在运行的工作流": "Stop the running workflow",
      "重新读取工作流与选项": "Reload workflows and options",
      "已刷新": "Refreshed",
      "刷新失败：{error}": "Refresh failed: {error}",
      "刷新": "Refresh",
      "正在加载工作流…": "Loading workflows…",
      "关闭": "Close",
      "当前工作流跨 {count} 个工作区：{names}。节点卡片已用不同背景色区分，可在右侧「节点工作区配色」中调整。": "This workflow spans {count} workspaces: {names}. Node cards use different background colors; adjust them under Node workspace colors on the right.",
      "当前没有可用工作区：请先在 DSH 左侧栏添加一个工作区，工作流任务才会出现在任务列表中。": "No workspace available: add a workspace in the DSH sidebar first, so workflow tasks can show up in the task list.",
      "请选择终止方式：": "Choose how to stop:",
      "仅停止工作流": "Stop the workflow only",
      "正在运行的任务继续执行完成，后续节点不再启动。": "Running tasks keep going to completion; later nodes no longer start.",
      "停止工作流并终止正在运行的任务": "Stop the workflow and cancel running tasks",
      "同时停止当前正在运行的任务会话（相当于在工作区里点停止）。": "Also stops the currently running task sessions (like pressing Stop in the workspace).",
      "取消": "Cancel",
      "{count} 个周期性触发的工作流会自动启动并消耗 token": "{count} periodic workflows start automatically and consume tokens",
      "运行中": "Running",
      "等待用户回复": "Awaiting reply",
      "已取消": "Cancelled",
      "已跳过": "Skipped",
      "未执行": "Not run",
      "已停止": "Stopped",
      "带上游任务输出（默认）": "Include upstream task output (default)",
      "把上游任务的最终回复正文附在提示词后面。": "Appends the final reply text of upstream tasks to the prompt.",
      "带上游任务会话摘要": "Include upstream session summary",
      "只附上游任务的会话 ID 和一段摘要，节省上下文。": "Appends only the upstream session IDs and a short summary to save context.",
      "完全不传": "Pass nothing",
      "只发送本节点自己的提示词。": "Sends only this node's own prompt.",
      "继续（默认）": "Continue (default)",
      "模型没有按格式输出判定时，按继续处理。": "If the model does not emit a decision in the expected format, continue.",
      "模型没有按格式输出判定时，按终止处理。": "If the model does not emit a decision in the expected format, stop.",
      "让在途任务继续跑完（默认）": "Let in-flight tasks finish (default)",
      "只停止后续编排，已经在运行的任务会话继续执行完成。": "Stops only the remaining orchestration; task sessions already running keep going.",
      "同时终止在途任务会话": "Also cancel in-flight task sessions",
      "立即请求取消所有正在运行的任务会话，尽快结束本次运行。": "Requests cancellation of every running task session to end this run as soon as possible.",
      "一次性触发（指定日期时间）": "One time (specific date and time)",
      "只在指定的日期时间触发一次；作为起始节点时，到点会自动启动整个工作流。": "Triggers once at the given date and time. As an entry node it starts the whole workflow at that time.",
      "每天固定时间（周期重复）": "Every day at a fixed time (repeats)",
      "每天在同一时刻触发；作为起始节点时，每天到点自动启动工作流并消耗 token。": "Triggers at the same time every day. As an entry node it starts the workflow daily and consumes tokens.",
      "每周固定时间（周期重复）": "Every week at a fixed time (repeats)",
      "在选中的星期几、同一时刻触发；作为起始节点时，每周到点自动启动工作流。": "Triggers at the same time on the selected weekdays. As an entry node it starts the workflow weekly.",
      "每 N 分钟（周期重复）": "Every N minutes (repeats)",
      "从上一次触发开始按固定分钟数重复；作为起始节点时，会按间隔不断自动启动工作流。": "Repeats at a fixed minute interval from the previous trigger. As an entry node it keeps starting the workflow.",
      "周一": "Mon",
      "周二": "Tue",
      "周三": "Wed",
      "周四": "Thu",
      "周五": "Fri",
      "周六": "Sat",
      "周日": "Sun",
      "自动关机": "Shut down",
      "工作流执行到这里时关闭电脑。默认先倒计时 60 秒，可在倒计时内取消（shutdown /a 或「取消已计划的关机/重启」动作）。": "Shuts down the computer when the workflow reaches this node. A 60-second countdown starts by default and can be cancelled (shutdown /a or the Cancel scheduled shutdown/restart action).",
      "自动重启": "Restart",
      "工作流执行到这里时重启电脑，同样有缓冲倒计时。": "Restarts the computer when the workflow reaches this node, with the same countdown buffer.",
      "进入睡眠": "Sleep",
      "工作流执行到这里时让电脑进入睡眠。": "Puts the computer to sleep when the workflow reaches this node.",
      "锁定屏幕": "Lock screen",
      "工作流执行到这里时锁定当前屏幕。": "Locks the screen when the workflow reaches this node.",
      "取消已计划的关机/重启": "Cancel scheduled shutdown/restart",
      "撤销之前由系统或其它动作计划的关机/重启（Windows 下为 shutdown /a）。": "Cancels a shutdown/restart scheduled earlier by the system or another action (shutdown /a on Windows).",
      "打开网址": "Open URL",
      "用默认浏览器打开一个 http(s) 网址。": "Opens an http(s) URL in the default browser.",
      "打开文件或文件夹": "Open file or folder",
      "用系统默认方式打开一个本地文件或文件夹。": "Opens a local file or folder with the system default app.",
      "运行自定义命令": "Run custom command",
      "通过系统 shell 执行一条命令；超时或退出码非 0 会让节点失败。": "Runs a command through the system shell; a timeout or non-zero exit code fails the node.",
      "发送 HTTP 请求": "Send HTTP request",
      "向一个 http(s) 地址发送请求，并把响应状态与内容写进运行日志；非 2xx 会让节点失败。": "Sends a request to an http(s) URL and writes the status and body to the run log; a non-2xx response fails the node.",
      "只写一条日志（安全占位）": "Write a log line (safe placeholder)",
      "不做任何系统操作，只在运行日志里写一行文字，适合先跑通流程。": "Performs no system action and writes one line to the run log, handy for a first test run.",
      "空闲（可能已完成）": "Idle (probably finished)",
      "未知动作": "Unknown action"
    }
    /* i18n:en:end */
    const ZH_TEXT = Object.fromEntries(Object.keys(EN_TEXT).map((key) => [key, key]))

    // Source label tables: the values stay Simplified Chinese and are rendered
    // through `t(...)` at the call site, so every value here also has an
    // EN_TEXT entry. `test/i18n.test.mjs` checks both directions.
    /* i18n:source:start */
    const NODE_STATUS_LABEL = {
      pending: '等待中',
      running: '运行中',
      'waiting-user': '等待用户回复',
      completed: '已完成',
      failed: '失败',
      cancelled: '已取消',
      skipped: '已跳过',
      'not-run': '未执行',
    }
    const RUN_STATUS_LABEL = {
      running: '运行中',
      completed: '已完成',
      failed: '失败',
      cancelled: '已停止',
    }
    const CONTEXT_MODE_OPTIONS = [
      {
        value: 'full',
        label: '带上游任务输出（默认）',
        hint: '把上游任务的最终回复正文附在提示词后面。',
      },
      {
        value: 'summary',
        label: '带上游任务会话摘要',
        hint: '只附上游任务的会话 ID 和一段摘要，节省上下文。',
      },
      { value: 'none', label: '完全不传', hint: '只发送本节点自己的提示词。' },
    ]
    const ON_INVALID_OPTIONS = [
      { value: 'continue', label: '继续（默认）', hint: '模型没有按格式输出判定时，按继续处理。' },
      { value: 'stop', label: '终止工作流', hint: '模型没有按格式输出判定时，按终止处理。' },
    ]
    const STOP_POLICY_OPTIONS = [
      {
        value: 'detach',
        label: '让在途任务继续跑完（默认）',
        hint: '只停止后续编排，已经在运行的任务会话继续执行完成。',
      },
      {
        value: 'cancel-tasks',
        label: '同时终止在途任务会话',
        hint: '立即请求取消所有正在运行的任务会话，尽快结束本次运行。',
      },
    ]
    const TIMER_MODE_OPTIONS = [
      {
        value: 'once',
        label: '一次性触发（指定日期时间）',
        hint: '只在指定的日期时间触发一次；作为起始节点时，到点会自动启动整个工作流。',
      },
      {
        value: 'daily',
        label: '每天固定时间（周期重复）',
        hint: '每天在同一时刻触发；作为起始节点时，每天到点自动启动工作流并消耗 token。',
      },
      {
        value: 'weekly',
        label: '每周固定时间（周期重复）',
        hint: '在选中的星期几、同一时刻触发；作为起始节点时，每周到点自动启动工作流。',
      },
      {
        value: 'interval',
        label: '每 N 分钟（周期重复）',
        hint: '从上一次触发开始按固定分钟数重复；作为起始节点时，会按间隔不断自动启动工作流。',
      },
    ]
    const WEEKDAY_OPTIONS = [
      { value: 1, label: '周一' },
      { value: 2, label: '周二' },
      { value: 3, label: '周三' },
      { value: 4, label: '周四' },
      { value: 5, label: '周五' },
      { value: 6, label: '周六' },
      { value: 7, label: '周日' },
    ]
    const ACTION_OPTIONS = [
      {
        value: 'shutdown',
        label: '自动关机',
        hint: '工作流执行到这里时关闭电脑。默认先倒计时 60 秒，可在倒计时内取消（shutdown /a 或「取消已计划的关机/重启」动作）。',
      },
      {
        value: 'restart',
        label: '自动重启',
        hint: '工作流执行到这里时重启电脑，同样有缓冲倒计时。',
      },
      {
        value: 'sleep',
        label: '进入睡眠',
        hint: '工作流执行到这里时让电脑进入睡眠。',
      },
      {
        value: 'lock',
        label: '锁定屏幕',
        hint: '工作流执行到这里时锁定当前屏幕。',
      },
      {
        value: 'cancel-shutdown',
        label: '取消已计划的关机/重启',
        hint: '撤销之前由系统或其它动作计划的关机/重启（Windows 下为 shutdown /a）。',
      },
      {
        value: 'open-url',
        label: '打开网址',
        hint: '用默认浏览器打开一个 http(s) 网址。',
      },
      {
        value: 'open-path',
        label: '打开文件或文件夹',
        hint: '用系统默认方式打开一个本地文件或文件夹。',
      },
      {
        value: 'run-command',
        label: '运行自定义命令',
        hint: '通过系统 shell 执行一条命令；超时或退出码非 0 会让节点失败。',
      },
      {
        value: 'http-request',
        label: '发送 HTTP 请求',
        hint: '向一个 http(s) 地址发送请求，并把响应状态与内容写进运行日志；非 2xx 会让节点失败。',
      },
      {
        value: 'log',
        label: '只写一条日志（安全占位）',
        hint: '不做任何系统操作，只在运行日志里写一行文字，适合先跑通流程。',
      },
    ]
    /** Fallback label for an action kind the panel does not know. */
    const UNKNOWN_ACTION_LABEL = '未知动作'
    /* i18n:source:end */
    const ACTION_LABELS = Object.fromEntries(ACTION_OPTIONS.map((option) => [option.value, option.label]))
    const ACTION_DANGEROUS = new Set(['shutdown', 'restart', 'sleep', 'lock'])
    const ACTION_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

    // ---------------------------------------------------------------------
    // styles
    // ---------------------------------------------------------------------
    const CSS = `
.wfo-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2328);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden}
[data-platform="darwin"] .wfo-toolbar{padding-top:calc(8px + var(--dsh-frame-top-clearance,0px))}
.wfo-toolbar{flex:0 0 auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,#e6e8eb);background:var(--dsw-alias-bg-layer-1,#fafbfc)}
.wfo-brand{display:flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap;margin-right:2px}
.wfo-brand-mark{width:22px;height:22px;border-radius:6px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 14%,transparent);color:var(--dsw-alias-accent,#4d6bfe)}
.wfo-toolbar .wfo-grow{flex:1 1 auto}
.wfo-select,.wfo-input,.wfo-textarea{box-sizing:border-box;font:inherit;color:inherit;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l2,#d8dbe0);border-radius:7px;padding:5px 8px;outline:none;transition:border-color .15s,box-shadow .15s;max-width:100%}
.wfo-select:focus,.wfo-input:focus,.wfo-textarea:focus{border-color:var(--dsw-alias-accent,#4d6bfe);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 16%,transparent)}
.wfo-input.name{width:180px;font-weight:500}
.wfo-toolbar .wfo-select{max-width:210px}
.wfo-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 11px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#d8dbe0);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2328);font:inherit;font-size:12.5px;white-space:nowrap;cursor:pointer;transition:background .15s,border-color .15s,opacity .15s}
.wfo-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f1f2f4)}
.wfo-btn:disabled{opacity:.45;cursor:not-allowed}
.wfo-btn.primary{background:var(--dsw-alias-accent,#4d6bfe);border-color:transparent;color:#fff;font-weight:500}
.wfo-btn.primary:hover:not(:disabled){background:var(--dsw-alias-accent,#4d6bfe);border-color:transparent;color:#fff;filter:brightness(1.08)}
.wfo-btn.danger{color:var(--dsw-alias-state-error-primary,#d1453b);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 40%,transparent)}
.wfo-btn.danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 8%,transparent)}
.wfo-btn.ghost{border-color:transparent;background:transparent}
.wfo-btn.ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f1f2f4)}
.wfo-btn.small{height:24px;padding:0 8px;font-size:12px}
.wfo-save-state{font-size:12px;color:var(--dsw-alias-label-tertiary,#8a9099);white-space:nowrap}
.wfo-main{flex:1 1 auto;display:grid;grid-template-columns:190px minmax(0,1fr) 340px;min-height:0}
.wfo-center{display:flex;flex-direction:column;min-width:0;min-height:0}
.wfo-palette{min-height:0;overflow:auto;padding:10px;border-right:1px solid var(--dsw-alias-border-l2,#e6e8eb);background:var(--dsw-alias-bg-layer-1,#fafbfc)}
.wfo-palette-title{font-size:11.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary,#8a9099);margin:2px 0 8px}
.wfo-pal-item{display:flex;flex-direction:column;gap:4px;padding:9px 10px;margin-bottom:8px;border:1px dashed var(--dsw-alias-border-l2,#cfd3d9);border-radius:9px;background:var(--dsw-alias-bg-base,#fff);cursor:grab;transition:border-color .15s,box-shadow .15s,transform .1s}
.wfo-pal-item:hover{border-color:var(--dsw-alias-accent,#4d6bfe);box-shadow:0 2px 8px rgba(0,0,0,.06)}
.wfo-pal-item:active{cursor:grabbing;transform:scale(.99)}
.wfo-pal-head{display:flex;align-items:center;gap:7px;font-weight:600;font-size:12.5px}
.wfo-pal-icon{width:22px;height:22px;border-radius:6px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.wfo-pal-icon.task{background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 14%,transparent);color:var(--dsw-alias-accent,#4d6bfe)}
.wfo-pal-icon.gw{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 16%,transparent);color:var(--dsw-alias-state-warn-primary,#d97706)}
.wfo-pal-icon.judge{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 15%,transparent);color:var(--dsw-alias-state-success-primary,#16a34a)}
.wfo-pal-icon.stop{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 13%,transparent);color:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-pal-desc{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a9099);line-height:1.4}
.wfo-pal-foot{margin-top:12px;padding-top:10px;border-top:1px dashed var(--dsw-alias-border-l2,#e6e8eb);font-size:11px;color:var(--dsw-alias-label-tertiary,#8a9099);line-height:1.5}
.wfo-canvas-wrap{position:relative;flex:1 1 auto;min-width:0;min-height:0;overflow:auto;background-color:var(--dsw-alias-bg-layer-2,#f5f6f8);background-image:radial-gradient(circle,color-mix(in srgb,var(--dsw-alias-label-tertiary,#8a9099) 28%,transparent) 1px,transparent 1px);background-size:18px 18px}
.wfo-canvas-inner{position:relative}
.wfo-inner-hint{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);text-align:center;pointer-events:none;color:var(--dsw-alias-label-tertiary,#8a9099);user-select:none}
.wfo-inner-hint b{display:block;font-size:14px;font-weight:600;color:var(--dsw-alias-label-secondary,#5c6270);margin-bottom:6px}
.wfo-inner-hint span{font-size:12px}
.wfo-edges{position:absolute;inset:0;overflow:visible;pointer-events:none}
.wfo-edge{fill:none;stroke:var(--dsw-alias-border-l4,#b9bfc8);stroke-width:1.8;pointer-events:stroke;cursor:pointer;transition:stroke .15s}
.wfo-edge:hover{stroke:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-edge.selected{stroke:var(--dsw-alias-accent,#4d6bfe);stroke-width:2.6}
.wfo-edge.temp{stroke:var(--dsw-alias-accent,#4d6bfe);stroke-width:2;stroke-dasharray:5 4;pointer-events:none}
.wfo-node{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;gap:5px;padding:8px 10px;border:1.5px solid var(--dsw-alias-border-l2,#d8dbe0);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 1px 3px rgba(15,23,42,.08);cursor:grab;user-select:none;transition:border-color .15s,box-shadow .15s;touch-action:none}
.wfo-node:hover{box-shadow:0 3px 10px rgba(15,23,42,.1)}
.wfo-node.selected{border-color:var(--dsw-alias-accent,#4d6bfe);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 18%,transparent),0 2px 8px rgba(15,23,42,.1)}
.wfo-node.is-running{border-color:var(--dsw-alias-state-business-primary,#2563eb);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 16%,transparent)}
.wfo-node.is-waiting-user{border-color:var(--dsw-alias-state-warn-primary,#d97706);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 16%,transparent)}
.wfo-node.is-completed{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 60%,transparent)}
.wfo-node.is-failed{border-color:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-node.is-cancelled,.wfo-node.is-skipped{border-color:var(--dsw-alias-border-l2,#d8dbe0);opacity:.72}
.wfo-node.is-not-run{border-style:dashed;opacity:.55}
.wfo-node-head{display:flex;align-items:center;gap:6px;min-width:0}
.wfo-node-badge{flex:0 0 auto;font-size:10px;font-weight:600;line-height:16px;padding:0 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-2,#eef0f3);color:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-node-badge.gw{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 15%,transparent);color:var(--dsw-alias-state-warn-primary,#d97706)}
.wfo-node-badge.judge{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 14%,transparent);color:var(--dsw-alias-state-success-primary,#16a34a)}
.wfo-node-badge.stop{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 12%,transparent);color:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-node-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:12.5px}
.wfo-node-status{flex:0 0 auto;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a9099);white-space:nowrap}
.wfo-node-status.running{color:var(--dsw-alias-state-business-primary,#2563eb)}
.wfo-node-status.waiting-user{color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-node-status.failed{color:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-node-status.completed{color:var(--dsw-alias-state-success-primary,#16a34a)}
.wfo-node-status.not-run{color:var(--dsw-alias-label-tertiary,#9aa0a8)}
.wfo-node-prompt{font-size:11.5px;line-height:1.45;color:var(--dsw-alias-label-secondary,#5c6270);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;min-height:0}
.wfo-node-prompt.empty{color:var(--dsw-alias-label-tertiary,#9aa0a8);font-style:italic}
.wfo-node-meta{display:flex;align-items:center;gap:6px;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a9099);min-width:0}
.wfo-node-meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-node-workspace{display:flex;align-items:center;gap:5px;min-width:0;font-size:10.5px;line-height:14px;color:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-node-ws-dot{flex:0 0 auto;width:7px;height:7px;border-radius:2px;background:var(--dsw-alias-label-tertiary,#8a9099);box-shadow:0 0 0 1px color-mix(in srgb,#000 10%,transparent)}
.wfo-node-ws-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-node-ws-tag{flex:0 0 auto;font-size:9.5px;line-height:14px;padding:0 4px;border-radius:3px;color:var(--dsw-alias-label-tertiary,#9aa0a8);background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#8a9099) 12%,transparent)}
.wfo-node-workspace.empty{color:var(--dsw-alias-label-tertiary,#9aa0a8)}
.wfo-node.gateway{flex-direction:row;align-items:center;gap:10px;padding:10px 12px}
.wfo-gw-diamond{flex:0 0 auto;width:34px;height:34px;margin-left:4px;border:2px solid var(--dsw-alias-state-warn-primary,#d97706);border-radius:7px;transform:rotate(45deg);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 8%,transparent)}
.wfo-gw-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.wfo-gw-text b{font-size:12.5px;font-weight:600}
.wfo-gw-text span{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a9099);white-space:nowrap}
.wfo-node.terminate{flex-direction:row;align-items:center;gap:10px;padding:10px 12px}
.wfo-terminate-icon{flex:0 0 auto;position:relative;width:30px;height:30px;margin-left:4px;border:2px solid var(--dsw-alias-state-error-primary,#d1453b);border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 8%,transparent)}
.wfo-terminate-icon::before{content:"";position:absolute;inset:6px;border-radius:2px;background:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-port{position:absolute;width:12px;height:12px;border-radius:50%;background:var(--dsw-alias-bg-base,#fff);border:2px solid var(--dsw-alias-border-l4,#b9bfc8);box-shadow:0 0 0 2px var(--dsw-alias-bg-base,#fff);cursor:crosshair;z-index:4;transition:transform .12s,border-color .12s,background .12s}
.wfo-port::before{content:"";position:absolute;inset:-7px;border-radius:50%}
.wfo-port:hover{transform:scale(1.25);border-color:var(--dsw-alias-accent,#4d6bfe);background:var(--dsw-alias-accent,#4d6bfe)}
.wfo-port.in{left:-8px;top:calc(50% - 6px)}
.wfo-port.out{right:-8px;top:calc(50% - 6px);border-color:var(--dsw-alias-accent,#4d6bfe);background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 18%,#fff)}
.wfo-inspector{min-height:0;overflow:auto;padding:12px;border-left:1px solid var(--dsw-alias-border-l2,#e6e8eb);background:var(--dsw-alias-bg-layer-1,#fafbfc);display:flex;flex-direction:column}
.wfo-field.prompt{display:flex;flex-direction:column;flex:1 1 auto;min-height:216px}
.wfo-field.prompt .wfo-textarea{flex:1 1 auto;min-height:216px}
.wfo-insp-head{display:flex;align-items:center;gap:8px;margin-bottom:12px;min-width:0}
.wfo-insp-head h3{font-size:13.5px;font-weight:600;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-insp-sub{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a9099)}
.wfo-field{margin-bottom:12px}
.wfo-field>label{display:block;font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#5c6270);margin-bottom:5px}
.wfo-field .wfo-hint{font-size:11px;color:var(--dsw-alias-label-tertiary,#8a9099);margin-top:4px;line-height:1.45}
.wfo-field .wfo-select,.wfo-field .wfo-input,.wfo-field .wfo-textarea{width:100%}
.wfo-textarea{min-height:168px;resize:vertical;line-height:1.55;font-size:12.5px}
.wfo-insp-empty{display:flex;flex-direction:column;gap:10px;color:var(--dsw-alias-label-secondary,#5c6270);font-size:12px}
.wfo-insp-empty .wfo-empty-card{border:1px dashed var(--dsw-alias-border-l2,#d0d4da);border-radius:9px;padding:10px;line-height:1.55;background:var(--dsw-alias-bg-base,#fff)}
.wfo-field .wfo-empty-card{border:1px dashed var(--dsw-alias-border-l2,#d0d4da);border-radius:9px;padding:10px;line-height:1.55;background:var(--dsw-alias-bg-base,#fff)}
.wfo-start-here{margin-bottom:12px}
.wfo-start-here .wfo-btn{width:100%;height:32px;font-size:13px}
.wfo-ws-colors{display:flex;flex-direction:column;gap:6px}
.wfo-ws-color-row{display:flex;align-items:center;gap:7px;min-width:0;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-ws-color-dot{flex:0 0 auto;width:12px;height:12px;border-radius:4px;box-shadow:0 0 0 1px color-mix(in srgb,#000 12%,transparent)}
.wfo-ws-color-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-ws-count{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#8a9099);white-space:nowrap}
.wfo-color-input{flex:0 0 auto;box-sizing:border-box;width:30px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2,#d8dbe0);border-radius:5px;background:var(--dsw-alias-bg-base,#fff);cursor:pointer}
.wfo-color-input::-webkit-color-swatch-wrapper{padding:2px}
.wfo-color-input::-webkit-color-swatch{border:none;border-radius:3px}
.wfo-run-card{border:1px solid var(--dsw-alias-border-l2,#e0e3e8);border-radius:9px;padding:9px 10px;background:var(--dsw-alias-bg-base,#fff);margin-bottom:12px;display:flex;flex-direction:column;gap:6px}
.wfo-run-row{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270);min-width:0}
.wfo-run-row b{font-weight:600;color:var(--dsw-alias-label-primary,#1f2328)}
.wfo-run-row code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;background:var(--dsw-alias-bg-layer-2,#f2f4f6);border-radius:4px;padding:1px 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.wfo-waiting{display:flex;flex-direction:column;gap:5px;padding:8px 9px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 42%,transparent);border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 7%,transparent);font-size:11.5px;color:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-waiting-head{display:flex;align-items:center;gap:6px;font-weight:600;color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-waiting-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-warn-primary,#d97706);animation:wfo-pulse 1.1s ease-in-out infinite}
.wfo-waiting-q{line-height:1.5;word-break:break-word}
.wfo-waiting-tag{display:inline-block;margin-right:5px;padding:0 4px;border-radius:3px;font-size:10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 14%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-waiting-options{display:block;color:var(--dsw-alias-label-tertiary,#8a9099);font-size:10.5px}
.wfo-waiting-hint{color:var(--dsw-alias-label-tertiary,#8a9099);font-size:10.5px}
.wfo-run-actions{display:flex;gap:6px;flex-wrap:wrap}
.wfo-divider{height:1px;background:var(--dsw-alias-border-l2,#e6e8eb);margin:12px 0}
.wfo-log{flex:0 0 176px;display:flex;flex-direction:column;min-height:0;border-top:1px solid var(--dsw-alias-border-l2,#e6e8eb);background:var(--dsw-alias-bg-layer-1,#fafbfc)}
.wfo-log-head{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,#eceef1);font-size:12px;font-weight:600}
.wfo-log-head .wfo-grow{flex:1 1 auto}
.wfo-log-body{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 8px 8px;font-family:ui-monospace,SFMono-Regular,Consolas,"Cascadia Mono",monospace;font-size:11.5px;line-height:1.55}
.wfo-log-empty{padding:18px 6px;text-align:center;color:var(--dsw-alias-label-tertiary,#8a9099);font-family:inherit;font-size:11.5px}
.wfo-log-row{display:flex;gap:7px;padding:2px 4px;border-radius:4px;align-items:flex-start}
.wfo-log-row:hover{background:var(--dsw-alias-interactive-bg-hover,#f0f2f4)}
.wfo-log-time{flex:0 0 auto;color:var(--dsw-alias-label-tertiary,#9aa0a8)}
.wfo-log-level{flex:0 0 auto;font-weight:700;font-size:10px;line-height:16px;padding:0 4px;border-radius:3px;margin-top:1px}
.wfo-log-level.info{color:var(--dsw-alias-state-business-primary,#2563eb);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 12%,transparent)}
.wfo-log-level.warn{color:var(--dsw-alias-state-warn-primary,#b45309);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 14%,transparent)}
.wfo-log-level.error{color:var(--dsw-alias-state-error-primary,#d1453b);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 12%,transparent)}
.wfo-log-node{flex:0 0 auto;color:var(--dsw-alias-label-secondary,#5c6270);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-log-msg{flex:1 1 auto;min-width:0;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,#1f2328)}
.wfo-pill{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:1;background:var(--dsw-alias-bg-layer-2,#eef0f3);color:var(--dsw-alias-label-secondary,#5c6270);white-space:nowrap}
.wfo-pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.8}
.wfo-pill.running{color:var(--dsw-alias-state-business-primary,#2563eb);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 12%,transparent)}
.wfo-pill.running::before{animation:wfo-pulse 1.1s ease-in-out infinite}
.wfo-pill.completed{color:var(--dsw-alias-state-success-primary,#16a34a);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 12%,transparent)}
.wfo-pill.failed{color:var(--dsw-alias-state-error-primary,#d1453b);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 12%,transparent)}
.wfo-pill.cancelled{color:var(--dsw-alias-state-warn-primary,#b45309);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 13%,transparent)}
.wfo-pill.terminated{color:var(--dsw-alias-state-warn-primary,#b45309);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#b45309) 13%,transparent)}
@keyframes wfo-pulse{0%,100%{opacity:.35}50%{opacity:1}}
.wfo-banner{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:6px 12px;font-size:12px;border-bottom:1px solid var(--dsw-alias-border-l2,#e6e8eb)}
.wfo-banner.error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 9%,transparent);color:var(--dsw-alias-state-error-primary,#b3261e)}
.wfo-banner.info{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 8%,transparent);color:var(--dsw-alias-label-secondary,#475069)}
.wfo-banner.warn{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 9%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309);border-bottom-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 26%,transparent)}
.wfo-banner .wfo-grow{flex:1 1 auto}
.wfo-modal-mask{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,#000 34%,transparent);padding:24px}
.wfo-modal{width:min(440px,92vw);border-radius:12px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2328);box-shadow:0 18px 50px rgba(0,0,0,.24);padding:18px 18px 14px;display:flex;flex-direction:column;gap:10px}
.wfo-modal h3{margin:0;font-size:15px}
.wfo-modal p{margin:0;font-size:12.5px;color:var(--dsw-alias-label-secondary,#5c6270);line-height:1.55}
.wfo-modal-option{display:flex;flex-direction:column;gap:8px}
.wfo-modal-btn{display:flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;padding:10px 12px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,#d8dbe0);background:var(--dsw-alias-bg-base,#fff);font:inherit;cursor:pointer;color:inherit}
.wfo-modal-btn:hover{border-color:var(--dsw-alias-accent,#4d6bfe);background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 5%,transparent)}
.wfo-modal-btn b{font-size:13px}
.wfo-modal-btn span{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a9099)}
.wfo-modal-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
.wfo-loading{display:flex;align-items:center;justify-content:center;height:100%;color:var(--dsw-alias-label-tertiary,#8a9099);font-size:13px;gap:8px}
.wfo-spinner{width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,var(--dsw-alias-label-tertiary,#8a9099) 30%,transparent);border-top-color:var(--dsw-alias-accent,#4d6bfe);animation:wfo-spin .8s linear infinite}
@keyframes wfo-spin{to{transform:rotate(360deg)}}
.wfo-kbd{font-family:ui-monospace,Consolas,monospace;font-size:10.5px;border:1px solid var(--dsw-alias-border-l2,#d8dbe0);border-radius:4px;padding:0 4px;background:var(--dsw-alias-bg-layer-2,#f2f4f6)}
/* Timer / action / wait control cards */
.wfo-pal-icon.timer{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 14%,transparent);color:var(--dsw-alias-state-business-primary,#2563eb)}
.wfo-pal-icon.action{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 16%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-pal-icon.wait{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 14%,transparent);color:var(--dsw-alias-state-success-primary,#15803d)}
.wfo-node-badge.timer{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2563eb) 13%,transparent);color:var(--dsw-alias-state-business-primary,#2563eb)}
.wfo-node-badge.action{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 15%,transparent);color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-node-badge.wait{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 14%,transparent);color:var(--dsw-alias-state-success-primary,#15803d)}
.wfo-node.control-card{padding:9px 10px;gap:6px}
.wfo-node.control-card .wfo-node-prompt{-webkit-line-clamp:1}
.wfo-countdown{font-variant-numeric:tabular-nums;color:var(--dsw-alias-state-business-primary,#2563eb);font-weight:600}
.wfo-warn-card{border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 42%,transparent);border-radius:8px;padding:9px 10px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d97706) 8%,transparent);color:var(--dsw-alias-label-secondary,#5c6270);font-size:11.5px;line-height:1.55}
.wfo-warn-card b{color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-warn-card.danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 42%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d1453b) 7%,transparent)}
.wfo-warn-card.danger b{color:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-checkbox-row{display:flex;align-items:flex-start;gap:7px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#5c6270);margin:2px 0}
.wfo-checkbox-row input{margin-top:3px;flex:0 0 auto}
.wfo-weekdays{display:flex;gap:5px;flex-wrap:wrap}
.wfo-weekday{box-sizing:border-box;min-width:38px;height:26px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2,#d8dbe0);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#5c6270);font:inherit;font-size:11.5px;cursor:pointer}
.wfo-weekday.on{border-color:var(--dsw-alias-accent,#4d6bfe);background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 12%,transparent);color:var(--dsw-alias-accent,#4d6bfe);font-weight:600}
.wfo-task-list{display:flex;flex-direction:column;gap:3px;max-height:240px;overflow:auto;border:1px solid var(--dsw-alias-border-l2,#e0e3e8);border-radius:8px;padding:5px;background:var(--dsw-alias-bg-base,#fff)}
.wfo-task-row{display:flex;align-items:flex-start;gap:7px;padding:5px 6px;border-radius:6px;cursor:pointer;font-size:11.5px;line-height:1.45;min-width:0}
.wfo-task-row:hover{background:var(--dsw-alias-interactive-bg-hover,#f1f2f4)}
.wfo-task-row.selected{background:color-mix(in srgb,var(--dsw-alias-accent,#4d6bfe) 9%,transparent)}
.wfo-task-row input{margin-top:2px;flex:0 0 auto}
.wfo-task-main{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 auto}
.wfo-task-title{font-weight:600;color:var(--dsw-alias-label-primary,#1f2328);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-task-meta{display:flex;gap:7px;flex-wrap:wrap;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a9099)}
.wfo-task-status{font-weight:600}
.wfo-task-status.running{color:var(--dsw-alias-state-business-primary,#2563eb)}
.wfo-task-status.waiting-user{color:var(--dsw-alias-state-warn-primary,#b45309)}
.wfo-task-status.idle{color:var(--dsw-alias-label-tertiary,#8a9099)}
.wfo-task-empty{padding:10px 8px;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#8a9099);text-align:center}
.wfo-picker-head{display:flex;align-items:center;gap:6px;margin-bottom:5px}
.wfo-picker-head .wfo-grow{flex:1 1 auto}
.wfo-wait-progress{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.wfo-wait-progress-row{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary,#5c6270);min-width:0}
.wfo-wait-progress-row .wfo-progress-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#8a9099)}
.wfo-progress-dot.waiting{background:var(--dsw-alias-state-business-primary,#2563eb);animation:wfo-pulse 1.1s ease-in-out infinite}
.wfo-progress-dot.completed{background:var(--dsw-alias-state-success-primary,#16a34a)}
.wfo-progress-dot.failed{background:var(--dsw-alias-state-error-primary,#d1453b)}
.wfo-wait-progress-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfo-sidebar-entry{position:relative;display:inline-flex;align-items:center;justify-content:center}
.wfo-sidebar-badge{position:absolute;top:-5px;right:-7px;box-sizing:border-box;min-width:13px;height:13px;padding:0 2px;border-radius:999px;background:#eab308;color:#3f2d00;font-size:8.5px;font-weight:700;line-height:13px;text-align:center;box-shadow:0 0 0 1.5px var(--dsw-alias-bg-base,#fff);pointer-events:none;font-variant-numeric:tabular-nums}
.wfo-timer-next{display:flex;flex-direction:column;gap:3px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#5c6270)}
.wfo-timer-next b{color:var(--dsw-alias-label-primary,#1f2328)}
.wfo-timer-next .wfo-countdown{font-size:12.5px}
`

    /** Resolve the plugin's routes under the page's own mount prefix. */
    function apiUrl(path) {
      const base = new URL(document.baseURI || window.location.href)
      base.search = ''
      base.hash = ''
      if (!base.pathname.endsWith('/')) base.pathname = base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1)
      return new URL(path.replace(/^\/+/, ''), base).href
    }

    /** One JSON call against the host half. */
    async function call(method, name, body) {
      const response = await fetch(apiUrl(`${API_ROOT}/${name}`), {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok || payload?.ok !== true) {
        const message = pickText(payload?.error, 'message') || `HTTP ${response.status}`
        throw new Error(message)
      }
      return payload.value
    }

    /** HH:mm:ss for the log column. */
    function formatTime(timestamp) {
      const date = new Date(typeof timestamp === 'number' ? timestamp : Date.now())
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /** Compact duration text. */
    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '0s'
      const seconds = Math.floor(ms / 1000)
      if (seconds < 60) return `${seconds}s`
      const minutes = Math.floor(seconds / 60)
      if (minutes < 60) return `${minutes}m ${seconds % 60}s`
      const hours = Math.floor(minutes / 60)
      return `${hours}h ${minutes % 60}m`
    }

    /** Default canvas height for one node type. */
    function nodeHeightForType(type) {
      if (type === 'parallel' || type === 'terminate') return GATEWAY_HEIGHT
      if (type === 'timer' || type === 'wait' || type === 'action') return CONTROL_CARD_HEIGHT
      return TASK_HEIGHT
    }

    /** Node box for layout math. */
    function nodeBox(node) {
      return { width: NODE_WIDTH, height: nodeHeightForType(node.type) }
    }

    /** Normalize a `#rrggbb` color to lower case; anything else is undefined. */
    function normalizeHexColor(value) {
      if (typeof value !== 'string') return undefined
      const match = /^#([0-9a-fA-F]{6})$/.exec(value.trim())
      return match === null ? undefined : `#${match[1].toLowerCase()}`
    }

    /** Effective workspace id for one task: node → workflow default → catalog default. */
    function resolveTaskWorkspaceId(task, workflowSettings, catalogDefaults) {
      const direct = task?.workspaceId
      if (typeof direct === 'string' && direct !== '') return direct
      const workflowDefault = workflowSettings?.defaultWorkspaceId
      if (typeof workflowDefault === 'string' && workflowDefault !== '') return workflowDefault
      const catalogDefault = catalogDefaults?.workspaceId
      if (typeof catalogDefault === 'string' && catalogDefault !== '') return catalogDefault
      return undefined
    }

    /** Display title for a workspace row (`title || path || id`). */
    function workspaceTitle(workspace, fallbackId) {
      const title = workspace?.title || workspace?.path
      return typeof title === 'string' && title !== '' ? title : fallbackId
    }

    /** Cubic edge path between two node ports. */
    function edgePath(from, to) {
      const fromBox = nodeBox(from)
      const toBox = nodeBox(to)
      const x1 = from.x + fromBox.width
      const y1 = from.y + fromBox.height / 2
      const x2 = to.x
      const y2 = to.y + toBox.height / 2
      const control = Math.max(46, Math.abs(x2 - x1) * 0.5)
      return `M ${x1} ${y1} C ${x1 + control} ${y1}, ${x2 - control} ${y2}, ${x2} ${y2}`
    }

    /** Sidebar icon (registered as the panel-list occupant). */
    function PanelIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 18
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('rect', { x: 2.5, y: 3.5, width: 7, height: 5, rx: 1.4 }),
        h('rect', { x: 14.5, y: 3.5, width: 7, height: 5, rx: 1.4 }),
        h('rect', { x: 8.5, y: 15.5, width: 7, height: 5, rx: 1.4 }),
        h('path', { d: 'M6 8.5v2.2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8.5' }),
        h('path', { d: 'M12 12.7v2.8' }),
      )
    }

    /** Option rows for one select. */
    function optionRows(entries, placeholder) {
      const rows = []
      if (placeholder !== undefined) rows.push(h('option', { key: '__empty', value: '' }, placeholder))
      for (const entry of entries) rows.push(h('option', { key: entry.value, value: entry.value }, entry.label))
      return rows
    }

    /** Field wrapper for the inspector. */
    function field(label, control, hint, className) {
      return h(
        'div',
        { className: className ? `wfo-field ${className}` : 'wfo-field', key: label },
        h('label', null, label),
        control,
        hint ? h('div', { className: 'wfo-hint' }, hint) : null,
      )
    }

    /** Status pill. */
    function statusPill(status) {
      const label = t(RUN_STATUS_LABEL[status] ?? status)
      return h('span', { className: `wfo-pill ${status ?? ''}` }, label)
    }

    /**
     * The status a node card shows: a running node that waits on a human
     * answer displays the dedicated "waiting for reply" state instead of
     * "running".
     */
    function nodeDisplayStatus(state) {
      const status = state?.status ?? 'pending'
      if (status === 'running' && state?.waitingForUser) return 'waiting-user'
      return status
    }

    // ---------------------------------------------------------------------
    // timer / action / wait helpers (kept in sync with lib/host/recurrence.js)
    // ---------------------------------------------------------------------
    /* i18n:source:start */
    const TIMER_WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
    /* i18n:source:end */

    /** Parse one `"HH:mm"` clock value. */
    function parseClockTime(value) {
      if (typeof value !== 'string') return undefined
      const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
      if (match === null) return undefined
      return { hours: Number(match[1]), minutes: Number(match[2]) }
    }

    /** ISO weekday (1 = Monday … 7 = Sunday) of one local instant. */
    function isoWeekdayOf(timestamp) {
      const day = new Date(timestamp).getDay()
      return day === 0 ? 7 : day
    }

    /** The next trigger instant of one timer payload after `from`. */
    function nextTimerAt(timer, from) {
      if (timer === null || typeof timer !== 'object') return undefined
      if (timer.mode === 'once') return Number.isFinite(timer.at) ? timer.at : undefined
      if (timer.mode === 'interval') {
        const minutes = Number(timer.intervalMinutes)
        return Number.isFinite(minutes) && minutes > 0 ? from + minutes * 60000 : undefined
      }
      const parsed = parseClockTime(timer.time)
      if (parsed === undefined) return undefined
      if (timer.mode === 'weekly') {
        const days = Array.isArray(timer.weekdays) && timer.weekdays.length > 0 ? timer.weekdays : [1, 2, 3, 4, 5, 6, 7]
        for (let offset = 0; offset <= 7; offset += 1) {
          const candidate = new Date(from)
          candidate.setDate(candidate.getDate() + offset)
          candidate.setHours(parsed.hours, parsed.minutes, 0, 0)
          if (candidate.getTime() <= from) continue
          if (!days.includes(isoWeekdayOf(candidate.getTime()))) continue
          return candidate.getTime()
        }
        return undefined
      }
      const candidate = new Date(from)
      candidate.setHours(parsed.hours, parsed.minutes, 0, 0)
      if (candidate.getTime() <= from) candidate.setDate(candidate.getDate() + 1)
      return candidate.getTime()
    }

    /** `"YYYY-MM-DD HH:mm"` for one local instant. */
    function formatDateTimeText(timestamp) {
      if (!Number.isFinite(timestamp)) return t('未知时间')
      const date = new Date(timestamp)
      const pad = (value) => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /** `datetime-local` input value for one local instant. */
    function toDateTimeLocalValue(timestamp) {
      if (!Number.isFinite(timestamp)) return ''
      const date = new Date(timestamp)
      const pad = (value) => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /** Parse one `datetime-local` input value into an epoch instant. */
    function fromDateTimeLocalValue(text) {
      if (typeof text !== 'string' || text.trim() === '') return undefined
      const timestamp = new Date(text).getTime()
      return Number.isFinite(timestamp) ? timestamp : undefined
    }

    /** Localized description of one timer payload. */
    function timerDescription(timer) {
      if (timer === null || typeof timer !== 'object') return t('定时节点')
      if (timer.mode === 'once') {
        return Number.isFinite(timer.at)
          ? t('一次性 · {time}', { time: formatDateTimeText(timer.at) })
          : t('一次性 · 时间未设置')
      }
      if (timer.mode === 'interval') {
        const minutes = Number(timer.intervalMinutes)
        if (minutes >= 60 && minutes % 60 === 0) return t('每 {hours} 小时', { hours: minutes / 60 })
        return t('每 {minutes} 分钟', { minutes: Number.isFinite(minutes) ? minutes : 60 })
      }
      const parsed = parseClockTime(timer.time)
      const clock = parsed === undefined ? '03:00' : `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`
      if (timer.mode === 'weekly') {
        const days = Array.isArray(timer.weekdays) && timer.weekdays.length > 0
          ? [...timer.weekdays]
              .sort((left, right) => left - right)
              .map((day) => t(TIMER_WEEKDAY_LABELS[day - 1] ?? ''))
              .join(uiIsChinese() ? '、' : ', ')
          : t('未选择星期')
        return t('每周 {days} {clock}', { days, clock })
      }
      return t('每天 {clock}', { clock })
    }

    /** Whether one timer payload repeats forever (the dangerous kind). */
    function timerIsPeriodic(timer) {
      return timer !== null && typeof timer === 'object' && timer.mode !== 'once'
    }

    /** Whether one node schedules its workflow automatically. */
    function isPeriodicTimerNode(node) {
      return node?.type === 'timer' && timerIsPeriodic(node.timer)
    }

    /**
     * Workflows that auto-start themselves: they contain at least one
     * **entry** periodic timer node (no incoming edge). Mid-flow periodic
     * timers only delay one run, so they do not count here — this mirrors the
     * host scheduler's count and the sidebar badge.
     */
    function periodicWorkflowsOf(workflows) {
      return (Array.isArray(workflows) ? workflows : []).filter((workflow) => {
        const nodes = workflow?.nodes ?? []
        const incoming = new Set((workflow?.edges ?? []).map((edge) => edge.to))
        return nodes.some((node) => isPeriodicTimerNode(node) && !incoming.has(node.id))
      })
    }

    /** Build a timer payload for one mode, keeping only that mode's fields. */
    function timerForMode(timer, mode, now) {
      const source = timer !== null && typeof timer === 'object' ? timer : {}
      if (mode === 'once') {
        const fallback = Math.ceil((now + 5 * 60000) / 60000) * 60000
        return { mode, at: Number.isFinite(source.at) ? source.at : fallback }
      }
      if (mode === 'daily') return { mode, time: source.time ?? '03:00' }
      if (mode === 'weekly') {
        const weekdays = Array.isArray(source.weekdays) && source.weekdays.length > 0 ? [...source.weekdays] : [1]
        return { mode, time: source.time ?? '03:00', weekdays: weekdays.sort((left, right) => left - right) }
      }
      return { mode, intervalMinutes: Number.isFinite(source.intervalMinutes) ? source.intervalMinutes : 60 }
    }

    /** Human label of one action payload, in the active language. */
    function actionLabel(action) {
      return t(ACTION_LABELS[action?.kind] ?? UNKNOWN_ACTION_LABEL)
    }

    /** Compact countdown text for a future instant. */
    function countdownText(target, now) {
      const remaining = target - now
      if (!Number.isFinite(remaining)) return ''
      if (remaining <= 0) return t('即将触发')
      const seconds = Math.floor(remaining / 1000)
      if (seconds < 60) return t('约 {seconds} 秒后', { seconds })
      const minutes = Math.floor(seconds / 60)
      if (minutes < 60) return t('约 {minutes} 分钟后', { minutes })
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return t('约 {hours} 小时 {minutes} 分钟后', { hours, minutes: minutes % 60 })
      return t('约 {days} 天 {hours} 小时后', { days: Math.floor(hours / 24), hours: hours % 24 })
    }

    /** Task status label used by the wait-node task picker. */
    /* i18n:source:start */
    const WAIT_TASK_STATUS_LABEL = {
      running: '运行中',
      'waiting-user': '等待用户回复',
      idle: '空闲（可能已完成）',
    }
    /* i18n:source:end */

    // ---------------------------------------------------------------------
    // wait-node task picker
    // ---------------------------------------------------------------------
    const MAX_WAIT_SELECTION = 30

    /** Checkbox list of the DSH tasks that are currently running. */
    function WaitTaskPicker(props) {
      const targets = Array.isArray(props?.targets) ? props.targets : []
      const [tasks, setTasks] = useState([])
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState(null)
      const aliveRef = useRef(true)
      const requestSeqRef = useRef(0)
      const selected = useMemo(() => new Map(targets.map((target) => [target.id, target.title])), [targets])

      const refresh = useCallback(async () => {
        const requestSeq = (requestSeqRef.current += 1)
        if (aliveRef.current) setLoading(true)
        try {
          const value = await call('GET', 'tasks')
          if (!aliveRef.current || requestSeq !== requestSeqRef.current) return
          setTasks(Array.isArray(value?.tasks) ? value.tasks : [])
          setError(null)
        } catch (fetchError) {
          if (!aliveRef.current || requestSeq !== requestSeqRef.current) return
          setError(fetchError.message)
        } finally {
          if (aliveRef.current && requestSeq === requestSeqRef.current) setLoading(false)
        }
      }, [])

      useEffect(() => {
        aliveRef.current = true
        void (async () => {
          await refresh()
        })()
        const timer = setInterval(() => {
          void refresh()
        }, 15000)
        return () => {
          aliveRef.current = false
          clearInterval(timer)
        }
      }, [refresh])

      const emit = (nextSelected) => {
        if (typeof props?.onChange !== 'function') return
        props.onChange([...nextSelected].map(([id, title]) => ({ id, title })))
      }
      const toggle = (task) => {
        const next = new Map(selected)
        if (next.has(task.sessionId)) {
          next.delete(task.sessionId)
        } else {
          if (next.size >= MAX_WAIT_SELECTION) return
          next.set(task.sessionId, task.title)
        }
        emit(next)
      }
      const extraSelected = [...selected].filter(([id]) => !tasks.some((task) => task.sessionId === id))
      const rows = []
      for (const task of tasks) {
        rows.push(
          h(
            'label',
            { key: task.sessionId, className: `wfo-task-row ${selected.has(task.sessionId) ? 'selected' : ''}` },
            h('input', { type: 'checkbox', checked: selected.has(task.sessionId), onChange: () => toggle(task) }),
            h(
              'span',
              { className: 'wfo-task-main' },
              h('span', { className: 'wfo-task-title', title: task.title }, task.title),
              h(
                'span',
                { className: 'wfo-task-meta' },
                h('span', { className: `wfo-task-status ${task.status ?? 'idle'}` }, WAIT_TASK_STATUS_LABEL[task.status] ?? task.status),
                task.cwd ? h('span', { title: task.cwd }, task.cwd.split(/[\\/]/).filter(Boolean).slice(-1)[0] ?? task.cwd) : null,
                task.waitingQuestions > 0 ? h('span', null, t('{count} 个待回答问题', { count: task.waitingQuestions })) : null,
                h('span', { title: task.sessionId }, String(task.sessionId).slice(0, 16)),
              ),
            ),
          ),
        )
      }
      for (const [id, title] of extraSelected) {
        rows.push(
          h(
            'label',
            { key: id, className: 'wfo-task-row selected' },
            h('input', { type: 'checkbox', checked: true, onChange: () => {
              const next = new Map(selected)
              next.delete(id)
              emit(next)
            } }),
            h(
              'span',
              { className: 'wfo-task-main' },
              h('span', { className: 'wfo-task-title', title }, title),
              h('span', { className: 'wfo-task-meta' }, h('span', { className: 'wfo-task-status idle' }, t('当前不在运行列表中（已选）'))),
            ),
          ),
        )
      }
      if (rows.length === 0) {
        rows.push(
          h(
            'div',
            { className: 'wfo-task-empty', key: '__empty' },
            loading ? t('正在读取正在运行的任务…') : t('当前没有检测到正在运行的任务。等任务开始运行后点「刷新」，或稍后自动刷新。'),
          ),
        )
      }
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'wfo-picker-head' },
          h(
            'span',
            { className: 'wfo-save-state', title: t('等待节点最多选择 30 个任务') },
            selected.size >= MAX_WAIT_SELECTION
              ? t('已选 {count} 个任务（已达上限 {max} 个）', { count: selected.size, max: MAX_WAIT_SELECTION })
              : t('已选 {count} 个任务（最多 {max} 个）', { count: selected.size, max: MAX_WAIT_SELECTION }),
          ),
          h('span', { className: 'wfo-grow' }),
          h(
            'button',
            { className: 'wfo-btn small ghost', onClick: () => void refresh(), disabled: loading, title: t('重新读取正在运行的任务') },
            loading ? t('刷新中…') : t('刷新列表'),
          ),
        ),
        error !== null ? h('div', { className: 'wfo-hint' }, t('读取任务列表失败：{error}', { error })) : null,
        h('div', { className: 'wfo-task-list' }, rows),
        h(
          'div',
          { className: 'wfo-hint' },
          t('列表来自 DSH 当前仍存活的真实任务会话（已排除子 Agent 会话）。节点会每 10 秒检查一次：只有任务真正结束（空闲、没有仍在执行的子 Agent、也没有待回答的提问）才继续流转；被等待的任务失败时本节点也会失败。'),
        ),
      )
    }

    // ---------------------------------------------------------------------
    // panel factory
    // ---------------------------------------------------------------------
    function createPanel(ctx) {
      return function WorkflowPanel() {
        const [loading, setLoading] = useState(true)
        const [workflows, setWorkflows] = useState([])
        const [activeWorkflowId, setActiveWorkflowId] = useState(null)
        const [catalogs, setCatalogs] = useState(null)
        const [engine, setEngine] = useState({ running: [], runs: [] })
        const [selectedNodeId, setSelectedNodeId] = useState(null)
        const [selectedEdgeId, setSelectedEdgeId] = useState(null)
        const [connecting, setConnecting] = useState(null)
        const [saveState, setSaveState] = useState('saved')
        const [notice, setNotice] = useState(null)
        const [stopDialogOpen, setStopDialogOpen] = useState(false)
        const [logClearedAt, setLogClearedAt] = useState(0)
        const [now, setNow] = useState(Date.now())

        // Re-render the panel whenever the UI language changes; every `t()`
        // call below reads the active locale at render time.
        const [, setLocaleRevision] = useState(0)
        useEffect(() => {
          if (localeService === undefined) return undefined
          return localeService.subscribe(() => setLocaleRevision((value) => value + 1))
        }, [])

        const canvasWrapRef = useRef(null)
        const canvasInnerRef = useRef(null)
        const logBodyRef = useRef(null)
        const dragRef = useRef(null)
        const saveTimerRef = useRef(null)
        const workflowRef = useRef(null)
        const activeIdRef = useRef(null)
        const scheduleSaveRef = useRef(() => {})
        const handlersRef = useRef({})

        const activeWorkflow = useMemo(
          () => workflows.find((workflow) => workflow.id === activeWorkflowId) ?? null,
          [workflows, activeWorkflowId],
        )
        workflowRef.current = activeWorkflow
        activeIdRef.current = activeWorkflowId

        const currentRun = useMemo(() => {
          const runs = Array.isArray(engine.runs) ? engine.runs : []
          const own = runs.filter((run) => run.workflowId === activeWorkflowId)
          return own.length > 0 ? own[own.length - 1] : null
        }, [engine, activeWorkflowId])
        const runIsActive = useMemo(() => {
          if (!currentRun) return false
          return (engine.running ?? []).some((entry) => entry.runId === currentRun.id)
        }, [engine, currentRun])
        const nodeStates = currentRun?.nodes ?? {}
        const problems = activeWorkflow?.nodes ?? []
        const taskCount = problems.filter((node) => node.type === 'task').length
        const judgeCount = problems.filter((node) => node.type === 'judge').length
        const terminateCount = problems.filter((node) => node.type === 'terminate').length
        const gatewayCount = problems.filter((node) => node.type === 'parallel').length
        const timerCount = problems.filter((node) => node.type === 'timer').length
        const actionCount = problems.filter((node) => node.type === 'action').length
        const waitCount = problems.filter((node) => node.type === 'wait').length

        // Periodic workflows (auto-starting) for the top warning banner.
        const periodicInfo = useMemo(() => {
          const fromEngine = engine?.periodic
          if (fromEngine !== null && fromEngine !== undefined && Array.isArray(fromEngine.workflows)) {
            // The host summary lists one row per *entry* timer, including
            // one-shot ones; only periodic entries belong to the warning banner.
            const periodicEntries = fromEngine.workflows.filter((entry) => entry?.periodic === true)
            const names = [...new Set(periodicEntries.map((entry) => entry.workflowName).filter(Boolean))]
            const invalid = periodicEntries.filter((entry) => entry.valid === false)
            const nextAt = periodicEntries
              .map((entry) => entry.nextAt)
              .filter((value) => Number.isFinite(value))
              .sort((left, right) => left - right)[0]
            const workflowIds = [...new Set(periodicEntries.map((entry) => entry.workflowId).filter(Boolean))]
            return {
              count: Number(fromEngine.count) || 0,
              onceCount: Number(fromEngine.onceCount) || 0,
              names,
              workflowIds,
              invalidWorkflows: [...new Set(invalid.map((entry) => entry.workflowName).filter(Boolean))],
              nextAt,
            }
          }
          const list = periodicWorkflowsOf(workflows)
          return {
            count: list.length,
            onceCount: 0,
            names: list.map((workflow) => workflow.name),
            workflowIds: list.map((workflow) => workflow.id),
            invalidWorkflows: [],
            nextAt: undefined,
          }
        }, [engine, workflows])

        // Workspace grouping + colors for the current canvas (task nodes only).
        const workspaceInfo = useMemo(() => {
          const workflow = activeWorkflow
          const settings = workflow?.settings ?? {}
          const catalogDefaults = catalogs?.defaults
          const workspaceRows = Array.isArray(catalogs?.workspaces) ? catalogs.workspaces : []
          const workspaceById = new Map(workspaceRows.map((workspace) => [workspace.id, workspace]))
          const overrides =
            settings.workspaceColors !== null && typeof settings.workspaceColors === 'object'
              ? settings.workspaceColors
              : {}
          const order = []
          const countById = new Map()
          const nodeWorkspace = new Map()
          for (const node of workflow?.nodes ?? []) {
            if (node.type !== 'task' && node.type !== 'judge') continue
            const workspaceId = resolveTaskWorkspaceId(node.task, settings, catalogDefaults)
            if (workspaceId === undefined) continue
            if (!countById.has(workspaceId)) {
              order.push(workspaceId)
              countById.set(workspaceId, 0)
            }
            countById.set(workspaceId, countById.get(workspaceId) + 1)
            const direct = node.task?.workspaceId
            nodeWorkspace.set(node.id, {
              id: workspaceId,
              inherited: !(typeof direct === 'string' && direct !== ''),
            })
          }
          const entries = order.map((workspaceId, index) => {
            const override = normalizeHexColor(overrides[workspaceId])
            return {
              id: workspaceId,
              title: workspaceTitle(workspaceById.get(workspaceId), workspaceId),
              color: override ?? WORKSPACE_PALETTE[index % WORKSPACE_PALETTE.length],
              count: countById.get(workspaceId) ?? 0,
              overridden: override !== undefined,
            }
          })
          const entryById = new Map(entries.map((entry) => [entry.id, entry]))
          for (const info of nodeWorkspace.values()) {
            const entry = entryById.get(info.id)
            info.title = entry?.title ?? info.id
            info.color = entry?.color
          }
          return { entries, nodeWorkspace, multi: entries.length > 1 }
        }, [activeWorkflow, catalogs])

        // Execution scope of the current run, for the scope row.
        const runScope = useMemo(() => {
          const startNodeId = currentRun?.startNodeId
          if (typeof startNodeId !== 'string' || startNodeId === '') return null
          const nodes = activeWorkflow?.nodes ?? []
          const edges = activeWorkflow?.edges ?? []
          const nodeById = new Map(nodes.map((node) => [node.id, node]))
          const startNode = nodeById.get(startNodeId)
          const title = startNode?.title || currentRun?.nodes?.[startNodeId]?.title || startNodeId
          const reachable = new Set()
          if (startNode !== undefined) {
            const outgoing = new Map()
            for (const edge of edges) {
              if (!outgoing.has(edge.from)) outgoing.set(edge.from, [])
              outgoing.get(edge.from).push(edge.to)
            }
            const queue = [startNodeId]
            reachable.add(startNodeId)
            while (queue.length > 0) {
              const current = queue.shift()
              for (const next of outgoing.get(current) ?? []) {
                if (reachable.has(next) || !nodeById.has(next)) continue
                reachable.add(next)
                queue.push(next)
              }
            }
          }
          return { startNodeId, title, skipped: Math.max(0, nodes.length - reachable.size) }
        }, [activeWorkflow, currentRun])

        /** Show one transient banner. */
        const showNotice = useCallback((kind, text) => {
          setNotice({ kind, text, at: Date.now() })
        }, [])
        useEffect(() => {
          if (notice === null) return undefined
          const timer = setTimeout(() => setNotice(null), 5000)
          return () => clearTimeout(timer)
        }, [notice])

        // ---- persistence -------------------------------------------------
        const doSave = useCallback(async () => {
          const workflow = workflowRef.current
          if (workflow === null) return
          setSaveState('saving')
          try {
            await call('POST', 'save', { workflow })
            setSaveState('saved')
          } catch (error) {
            setSaveState('error')
            showNotice('error', t('保存失败：{error}', { error: error.message }))
          }
        }, [showNotice])

        const scheduleSave = useCallback(() => {
          setSaveState('saving')
          if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
          saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null
            void doSave()
          }, 600)
        }, [doSave])
        scheduleSaveRef.current = scheduleSave

        const flushSave = useCallback(async () => {
          if (saveTimerRef.current !== null) {
            clearTimeout(saveTimerRef.current)
            saveTimerRef.current = null
          }
          await doSave()
        }, [doSave])

        // ---- state loading ----------------------------------------------
        const loadState = useCallback(async () => {
          const value = await call('GET', 'state')
          let nextWorkflows = Array.isArray(value.workflows) ? value.workflows : []
          let nextActive = value.activeWorkflowId
          if (nextWorkflows.length === 0) {
            const created = await call('POST', 'create', { name: t('工作流 1') })
            nextWorkflows = [created.workflow]
            nextActive = created.workflow.id
          }
          if (!nextWorkflows.some((workflow) => workflow.id === nextActive)) nextActive = nextWorkflows[0]?.id ?? null
          setWorkflows(nextWorkflows)
          setActiveWorkflowId(nextActive)
          setCatalogs(value.catalogs ?? null)
          setEngine(value.engine ?? { running: [], runs: [] })
        }, [])

        useEffect(() => {
          let disposed = false
          ;(async () => {
            try {
              await loadState()
            } catch (error) {
              if (!disposed) showNotice('error', t('加载工作流失败：{error}', { error: error.message }))
            } finally {
              if (!disposed) setLoading(false)
            }
          })()
          return () => {
            disposed = true
            if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
          }
        }, [loadState, showNotice])

        // Poll run state (never the editable workflow definitions).
        useEffect(() => {
          let disposed = false
          const tick = async () => {
            try {
              const value = await call('GET', 'run')
              if (!disposed && value?.engine) setEngine(value.engine)
            } catch {
              /* a transient poll failure is not worth a banner */
            }
          }
          const timer = setInterval(() => {
            void tick()
          }, 1000)
          return () => {
            disposed = true
            clearInterval(timer)
          }
        }, [])

        // Elapsed-time ticker for the toolbar/log header.
        useEffect(() => {
          const timer = setInterval(() => setNow(Date.now()), 1000)
          return () => clearInterval(timer)
        }, [])

        // ---- workflow mutations -----------------------------------------
        const updateWorkflow = useCallback((updater) => {
          const id = activeIdRef.current
          if (id === null) return
          setWorkflows((previous) =>
            previous.map((workflow) => (workflow.id === id ? updater(workflow) : workflow)),
          )
          scheduleSaveRef.current()
        }, [])

        const switchWorkflow = useCallback(
          (workflowId) => {
            if (workflowId === activeWorkflowId) return
            void flushSave().catch(() => {})
            setActiveWorkflowId(workflowId)
            setSelectedNodeId(null)
            setSelectedEdgeId(null)
            void call('POST', 'active', { workflowId }).catch(() => {})
          },
          [activeWorkflowId, flushSave],
        )

        const createWorkflow = useCallback(async () => {
          try {
            await flushSave().catch(() => {})
            const name = t('工作流 {index}', { index: workflows.length + 1 })
            const created = await call('POST', 'create', {
              name,
              workspaceId: catalogs?.defaults?.workspaceId,
            })
            setWorkflows((previous) => [...previous, created.workflow])
            setActiveWorkflowId(created.workflow.id)
            setSelectedNodeId(null)
            setSelectedEdgeId(null)
            showNotice('info', t('已新建「{name}」', { name: created.workflow.name }))
          } catch (error) {
            showNotice('error', t('新建失败：{error}', { error: error.message }))
          }
        }, [catalogs, flushSave, showNotice, workflows.length])

        const deleteWorkflow = useCallback(async () => {
          if (activeWorkflow === null) return
          if (runIsActive) {
            showNotice('error', t('工作流正在运行，先终止后再删除'))
            return
          }
          if (!window.confirm(t('确定删除工作流「{name}」吗？画布和运行记录会一并删除。', { name: activeWorkflow.name }))) return
          try {
            await call('POST', 'delete', { workflowId: activeWorkflow.id })
            const remaining = workflows.filter((workflow) => workflow.id !== activeWorkflow.id)
            let next = remaining
            if (remaining.length === 0) {
              const created = await call('POST', 'create', { name: t('工作流 1') })
              next = [created.workflow]
            }
            setWorkflows(next)
            setActiveWorkflowId(next[0]?.id ?? null)
            setSelectedNodeId(null)
            setSelectedEdgeId(null)
          } catch (error) {
            showNotice('error', t('删除失败：{error}', { error: error.message }))
          }
        }, [activeWorkflow, runIsActive, showNotice, workflows])

        /** Build a fresh node with the current catalog defaults. */
        const makeNode = useCallback(
          (type, x, y) => {
            const defaults = catalogs?.defaults ?? {}
            const base = {
              id: `node-${Math.random().toString(36).slice(2, 10)}`,
              type,
              x,
              y,
            }
            if (type === 'parallel') return { ...base, title: t('并行网关') }
            if (type === 'terminate') return { ...base, title: t('终止节点'), control: { stopPolicy: 'detach' } }
            if (type === 'timer') {
              const index = (workflowRef.current?.nodes ?? []).filter((node) => node.type === 'timer').length + 1
              return { ...base, title: t('定时 {index}', { index }), timer: timerForMode(undefined, 'daily', Date.now()) }
            }
            if (type === 'action') {
              const index = (workflowRef.current?.nodes ?? []).filter((node) => node.type === 'action').length + 1
              return {
                ...base,
                title: t('动作 {index}', { index }),
                action: { kind: 'shutdown', dryRun: true, delaySeconds: 60 },
              }
            }
            if (type === 'wait') {
              const index = (workflowRef.current?.nodes ?? []).filter((node) => node.type === 'wait').length + 1
              return { ...base, title: t('等待任务完成 {index}', { index }), wait: { targets: [] } }
            }
            const task = { prompt: '', contextMode: 'full' }
            if (typeof defaults.workspaceId === 'string') task.workspaceId = defaults.workspaceId
            if (typeof defaults.agentPreset === 'string') task.agentPreset = defaults.agentPreset
            if (typeof defaults.permissionPreset === 'string') task.permissionPreset = defaults.permissionPreset
            if (defaults.model) task.model = { ...defaults.model }
            if (type === 'judge') {
              const index = (workflowRef.current?.nodes ?? []).filter((node) => node.type === 'judge').length + 1
              return { ...base, title: t('判断 {index}', { index }), task, control: { onInvalid: 'continue', stopPolicy: 'detach' } }
            }
            const index = (workflowRef.current?.nodes ?? []).filter((node) => node.type === 'task').length + 1
            return { ...base, title: t('任务 {index}', { index }), task }
          },
          [catalogs],
        )

        const addNode = useCallback(
          (type, x, y) => {
            const node = makeNode(type, Math.max(0, Math.round(x)), Math.max(0, Math.round(y)))
            updateWorkflow((workflow) => ({ ...workflow, nodes: [...workflow.nodes, node] }))
            setSelectedNodeId(node.id)
            setSelectedEdgeId(null)
          },
          [makeNode, updateWorkflow],
        )

        const updateNode = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
            }))
          },
          [updateWorkflow],
        )

        const updateTask = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) =>
                node.id === nodeId ? { ...node, task: { ...node.task, ...patch } } : node,
              ),
            }))
          },
          [updateWorkflow],
        )

        const updateControl = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) =>
                node.id === nodeId ? { ...node, control: { ...(node.control ?? {}), ...patch } } : node,
              ),
            }))
          },
          [updateWorkflow],
        )

        const updateTimer = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) =>
                node.id === nodeId ? { ...node, timer: { ...(node.timer ?? {}), ...patch } } : node,
              ),
            }))
          },
          [updateWorkflow],
        )

        const updateAction = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) =>
                node.id === nodeId ? { ...node, action: { ...(node.action ?? {}), ...patch } } : node,
              ),
            }))
          },
          [updateWorkflow],
        )

        const updateWait = useCallback(
          (nodeId, patch) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.map((node) =>
                node.id === nodeId ? { ...node, wait: { ...(node.wait ?? {}), ...patch } } : node,
              ),
            }))
          },
          [updateWorkflow],
        )

        /** Persist one explicit workspace color override. */
        const setWorkspaceColor = useCallback(
          (workspaceId, color) => {
            if (typeof workspaceId !== 'string' || workspaceId === '') return
            const normalized = normalizeHexColor(color)
            if (normalized === undefined) return
            updateWorkflow((workflow) => {
              const nextSettings = { ...(workflow.settings ?? {}) }
              const previousColors =
                nextSettings.workspaceColors !== null && typeof nextSettings.workspaceColors === 'object'
                  ? nextSettings.workspaceColors
                  : {}
              nextSettings.workspaceColors = { ...previousColors, [workspaceId]: normalized }
              return { ...workflow, settings: nextSettings }
            })
          },
          [updateWorkflow],
        )

        /** Drop one override so the palette color applies again. */
        const resetWorkspaceColor = useCallback(
          (workspaceId) => {
            updateWorkflow((workflow) => {
              const currentColors = workflow.settings?.workspaceColors
              if (currentColors === null || typeof currentColors !== 'object') return workflow
              const nextColors = { ...currentColors }
              delete nextColors[workspaceId]
              const nextSettings = { ...(workflow.settings ?? {}) }
              if (Object.keys(nextColors).length === 0) delete nextSettings.workspaceColors
              else nextSettings.workspaceColors = nextColors
              return { ...workflow, settings: nextSettings }
            })
          },
          [updateWorkflow],
        )

        const removeNode = useCallback(
          (nodeId) => {
            updateWorkflow((workflow) => ({
              ...workflow,
              nodes: workflow.nodes.filter((node) => node.id !== nodeId),
              edges: workflow.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId),
            }))
            setSelectedNodeId((current) => (current === nodeId ? null : current))
          },
          [updateWorkflow],
        )

        const addEdge = useCallback(
          (from, to) => {
            if (from === to) return
            const workflow = workflowRef.current
            if (workflow === null) return
            if (workflow.edges.some((edge) => edge.from === from && edge.to === to)) {
              showNotice('info', t('这两个节点已经连过线了'))
              return
            }
            const edge = { id: `edge-${Math.random().toString(36).slice(2, 10)}`, from, to }
            updateWorkflow((current) => ({ ...current, edges: [...current.edges, edge] }))
          },
          [showNotice, updateWorkflow],
        )

        // ---- canvas geometry --------------------------------------------
        const pointFromEvent = useCallback((event) => {
          const inner = canvasInnerRef.current
          if (inner === null) return { x: 0, y: 0 }
          const rect = inner.getBoundingClientRect()
          return { x: event.clientX - rect.left, y: event.clientY - rect.top }
        }, [])

        const startNodeDrag = useCallback(
          (event, node) => {
            if (event.button !== 0) return
            if (event.target?.closest?.('[data-port]')) return
            event.stopPropagation()
            setSelectedNodeId(node.id)
            setSelectedEdgeId(null)
            dragRef.current = {
              kind: 'node',
              nodeId: node.id,
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              originX: node.x,
              originY: node.y,
            }
          },
          [],
        )

        const startConnect = useCallback(
          (event, node) => {
            if (event.button !== 0) return
            event.stopPropagation()
            event.preventDefault()
            const point = pointFromEvent(event)
            dragRef.current = { kind: 'connect', fromId: node.id, pointerId: event.pointerId }
            setConnecting({ fromId: node.id, x: point.x, y: point.y })
            setSelectedNodeId(node.id)
            setSelectedEdgeId(null)
          },
          [pointFromEvent],
        )

        // Global pointer listeners keep drags working outside the node.
        useEffect(() => {
          const onMove = (event) => {
            const drag = dragRef.current
            if (drag === null) return
            if (drag.kind === 'node') {
              const dx = event.clientX - drag.startX
              const dy = event.clientY - drag.startY
              const x = Math.max(0, Math.round(drag.originX + dx))
              const y = Math.max(0, Math.round(drag.originY + dy))
              setWorkflows((previous) =>
                previous.map((workflow) =>
                  workflow.id === activeIdRef.current
                    ? {
                        ...workflow,
                        nodes: workflow.nodes.map((node) =>
                          node.id === drag.nodeId ? { ...node, x, y } : node,
                        ),
                      }
                    : workflow,
                ),
              )
              return
            }
            if (drag.kind === 'connect') {
              const point = pointFromEvent(event)
              setConnecting({ fromId: drag.fromId, x: point.x, y: point.y })
            }
          }
          const onUp = (event) => {
            const drag = dragRef.current
            if (drag === null) return
            dragRef.current = null
            if (drag.kind === 'node') {
              scheduleSaveRef.current()
              return
            }
            if (drag.kind === 'connect') {
              const fromId = drag.fromId
              setConnecting(null)
              const element = document.elementFromPoint(event.clientX, event.clientY)
              const port = element?.closest?.('[data-port-in]')
              const targetId = port?.getAttribute('data-port-in')
              if (typeof targetId === 'string' && targetId !== '' && targetId !== fromId) {
                if (workflowRef.current?.nodes.some((node) => node.id === targetId)) addEdge(fromId, targetId)
              }
            }
          }
          handlersRef.current.onMove = onMove
          handlersRef.current.onUp = onUp
          const move = (event) => handlersRef.current.onMove?.(event)
          const up = (event) => handlersRef.current.onUp?.(event)
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
          window.addEventListener('pointercancel', up)
          return () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            window.removeEventListener('pointercancel', up)
          }
        }, [addEdge, pointFromEvent])

        // Delete key removes the selected node or edge while not editing text.
        useEffect(() => {
          const onKeyDown = (event) => {
            if (event.key !== 'Delete' && event.key !== 'Backspace') return
            const target = event.target
            if (
              target !== null &&
              (target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.tagName === 'BUTTON' ||
                (target.closest?.('button,[role="button"]') ?? null) !== null ||
                target.isContentEditable === true)
            ) {
              return
            }
            if (selectedNodeId !== null) {
              event.preventDefault()
              removeNode(selectedNodeId)
              return
            }
            if (selectedEdgeId !== null) {
              event.preventDefault()
              updateWorkflow((workflow) => ({
                ...workflow,
                edges: workflow.edges.filter((edge) => edge.id !== selectedEdgeId),
              }))
              setSelectedEdgeId(null)
            }
          }
          window.addEventListener('keydown', onKeyDown)
          return () => window.removeEventListener('keydown', onKeyDown)
        }, [removeNode, selectedEdgeId, selectedNodeId, updateWorkflow])

        const canvasDrop = useCallback(
          (event) => {
            event.preventDefault()
            const type = event.dataTransfer?.getData(TASK_DRAG_TYPE) || event.dataTransfer?.getData('text/plain')
            if (!SUPPORTED_DROP_TYPES.has(type)) return
            const point = pointFromEvent(event)
            const height = nodeHeightForType(type)
            addNode(type, point.x - NODE_WIDTH / 2, point.y - height / 2)
          },
          [addNode, pointFromEvent],
        )

        const addFromPalette = useCallback(
          (type) => {
            const wrap = canvasWrapRef.current
            const point = wrap
              ? { x: wrap.scrollLeft + wrap.clientWidth / 2, y: wrap.scrollTop + wrap.clientHeight / 2 }
              : { x: 320, y: 220 }
            const height = nodeHeightForType(type)
            const offset = (workflowRef.current?.nodes?.length ?? 0) % 6
            addNode(type, point.x - NODE_WIDTH / 2 + offset * 34, point.y - height / 2 + offset * 26)
          },
          [addNode],
        )

        // ---- run actions -------------------------------------------------
        const startRun = useCallback(
          async (startNodeId, startTitle) => {
            if (activeWorkflow === null) return
            try {
              await flushSave()
              const body = { workflowId: activeWorkflow.id, workflow: workflowRef.current }
              const scoped = typeof startNodeId === 'string' && startNodeId !== ''
              if (scoped) body.startNodeId = startNodeId
              const value = await call('POST', 'run', body)
              setEngine((previous) => ({ ...previous, ...(value.engine ?? {}) }))
              setLogClearedAt(0)
              if (scoped) {
                const title = typeof startTitle === 'string' && startTitle.trim() !== '' ? startTitle.trim() : t('未命名任务')
                showNotice('info', t('已从「{title}」开始执行', { title }))
              } else {
                showNotice('info', t('工作流已启动'))
              }
            } catch (error) {
              showNotice('error', t('启动失败：{error}', { error: error.message }))
            }
          },
          [activeWorkflow, flushSave, showNotice],
        )

        const stopRun = useCallback(
          async (cancelTasks) => {
            setStopDialogOpen(false)
            if (currentRun === null) return
            try {
              const value = await call('POST', 'stop', { runId: currentRun.id, cancelTasks })
              setEngine((previous) => ({ ...previous, ...(value.engine ?? {}) }))
              showNotice('info', cancelTasks ? t('已请求停止工作流并终止运行中的任务') : t('已请求停止工作流，运行中的任务将继续执行'))
            } catch (error) {
              showNotice('error', t('终止失败：{error}', { error: error.message }))
            }
          },
          [currentRun, showNotice],
        )

        const openTaskSession = useCallback(
          (sessionId) => {
            if (typeof sessionId !== 'string' || sessionId === '') return
            try {
              const uiWorkspace = ctx.get('uiWorkspace')
              if (typeof uiWorkspace?.openSession === 'function') {
                uiWorkspace.openSession(sessionId)
                return
              }
            } catch {
              /* fall through to the clipboard */
            }
            try {
              void navigator.clipboard?.writeText(sessionId)
              showNotice('info', t('已复制会话 ID：{id}', { id: sessionId }))
            } catch {
              showNotice('info', t('会话 ID：{id}', { id: sessionId }))
            }
          },
          [ctx, showNotice],
        )

        // Auto-scroll the log to its newest line.
        useEffect(() => {
          const body = logBodyRef.current
          if (body !== null) body.scrollTop = body.scrollHeight
        }, [currentRun?.id, currentRun?.log?.length])

        // -----------------------------------------------------------------
        // render helpers
        // -----------------------------------------------------------------
        const renderPorts = (node) => {
          const ports = [
            h('span', {
              key: 'in',
              className: 'wfo-port in',
              'data-port': 'in',
              'data-port-in': node.id,
              title: t('连入：从这里接到上一个节点的输出'),
            }),
          ]
          if (node.type !== 'terminate') {
            ports.push(
              h('span', {
                key: 'out',
                className: 'wfo-port out',
                'data-port': 'out',
                title: t('连出：拖到下一个节点左侧的圆点'),
                onPointerDown: (event) => startConnect(event, node),
              }),
            )
          }
          return ports
        }

        const renderNode = (node) => {
          const state = nodeStates[node.id]
          const status = nodeDisplayStatus(state)
          const statusClass = status === 'pending' ? '' : status
          const isSelected = node.id === selectedNodeId
          const sessionId = state?.sessionId
          const title = node.title ?? ''
          if (node.type === 'parallel') {
            return h(
              'div',
              {
                key: node.id,
                className: `wfo-node gateway ${isSelected ? 'selected' : ''} is-${statusClass}`,
                style: { left: node.x, top: node.y, width: NODE_WIDTH, height: GATEWAY_HEIGHT },
                onPointerDown: (event) => startNodeDrag(event, node),
                onClick: (event) => {
                  event.stopPropagation()
                  setSelectedNodeId(node.id)
                  setSelectedEdgeId(null)
                },
              },
              renderPorts(node),
              h('div', { className: 'wfo-gw-diamond' }),
              h(
                'div',
                { className: 'wfo-gw-text' },
                h('b', null, title),
                h('span', null, t('等待所有输入分支完成')),
                h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
              ),
            )
          }
          if (node.type === 'terminate') {
            return h(
              'div',
              {
                key: node.id,
                className: `wfo-node terminate ${isSelected ? 'selected' : ''} is-${statusClass}`,
                style: { left: node.x, top: node.y, width: NODE_WIDTH, height: GATEWAY_HEIGHT },
                onPointerDown: (event) => startNodeDrag(event, node),
                onClick: (event) => {
                  event.stopPropagation()
                  setSelectedNodeId(node.id)
                  setSelectedEdgeId(null)
                },
              },
              renderPorts(node),
              h('div', { className: 'wfo-terminate-icon' }),
              h(
                'div',
                { className: 'wfo-gw-text' },
                h('b', null, title),
                h('span', null, t('到达即提前结束工作流')),
                h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
              ),
            )
          }
          if (node.type === 'timer' || node.type === 'action' || node.type === 'wait') {
            const isTimer = node.type === 'timer'
            const isAction = node.type === 'action'
            const badgeLabel = isTimer ? t('定时') : isAction ? t('动作') : t('等待')
            const badgeClass = isTimer ? 'timer' : isAction ? 'action' : 'wait'
            const edges = activeWorkflow?.edges ?? []
            const isRoot = !edges.some((edge) => edge.to === node.id)
            const timerState = state?.timerState
            const waitState = state?.waitState
            let summary
            if (isTimer) summary = timerDescription(node.timer)
            else if (isAction) {
              summary = node.action?.dryRun !== false
                ? t('{action} · 试运行', { action: actionLabel(node.action) })
                : t('{action} · 会真实执行', { action: actionLabel(node.action) })
            } else {
              const count = Array.isArray(node.wait?.targets) ? node.wait.targets.length : 0
              summary = count > 0 ? t('等待 {count} 个任务真正完成', { count }) : t('尚未选择要等待的任务')
            }
            const meta = []
            if (isTimer) {
              if (status === 'running' && Number.isFinite(timerState?.waitUntil)) {
                meta.push(
                  h('span', { key: 'countdown', className: 'wfo-countdown' }, countdownText(timerState.waitUntil, now)),
                )
                meta.push(h('span', { key: 'at' }, `· ${formatDateTimeText(timerState.waitUntil)}`))
              } else if (timerState?.firedAt) {
                meta.push(h('span', { key: 'fired' }, t('已触发')))
              } else if (status === 'cancelled' || status === 'skipped' || status === 'failed') {
                meta.push(h('span', { key: 'stopped' }, t('定时等待已结束')))
              } else {
                meta.push(h('span', { key: 'role' }, isRoot ? t('起始节点 · 到点自动启动工作流') : t('到达后等待触发时间')))
              }
            } else if (isAction) {
              if (Number.isFinite(node.action?.delaySeconds) && (node.action?.kind === 'shutdown' || node.action?.kind === 'restart')) {
                meta.push(h('span', { key: 'delay' }, t('{seconds} 秒缓冲', { seconds: node.action.delaySeconds })))
              }
              if (state?.output) meta.push(h('span', { key: 'output', title: state.output }, String(state.output).slice(0, 60)))
            } else if (waitState !== undefined && waitState !== null && Array.isArray(waitState.targets)) {
              const done = waitState.targets.filter((target) => target.status !== 'waiting').length
              meta.push(h('span', { key: 'progress' }, t('已完成 {done}/{total}', { done, total: waitState.targets.length })))
              if (Number.isFinite(waitState.lastPollAt)) meta.push(h('span', { key: 'poll' }, t('· 每 10 秒检查')))
            } else {
              meta.push(h('span', { key: 'hint' }, t('到达后轮询所选任务，全部完成才继续')))
            }
            return h(
              'div',
              {
                key: node.id,
                className: `wfo-node control-card ${isSelected ? 'selected' : ''} is-${statusClass}`,
                style: { left: node.x, top: node.y, width: NODE_WIDTH, height: CONTROL_CARD_HEIGHT },
                onPointerDown: (event) => startNodeDrag(event, node),
                onClick: (event) => {
                  event.stopPropagation()
                  setSelectedNodeId(node.id)
                  setSelectedEdgeId(null)
                },
              },
              renderPorts(node),
              h(
                'div',
                { className: 'wfo-node-head' },
                h('span', { className: `wfo-node-badge ${badgeClass}` }, badgeLabel),
                h('span', { className: 'wfo-node-title', title }, title),
                h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
              ),
              h('div', { className: 'wfo-node-prompt' }, summary),
              h('div', { className: 'wfo-node-meta' }, meta),
            )
          }
          const isJudge = node.type === 'judge'
          const decision = state?.decision
          const promptPreview = node.task?.prompt?.trim() ?? ''
          const nodeWorkspaceInfo = workspaceInfo.nodeWorkspace.get(node.id)
          return h(
            'div',
            {
              key: node.id,
              className: `wfo-node ${isSelected ? 'selected' : ''} is-${statusClass}`,
              style: {
                left: node.x,
                top: node.y,
                width: NODE_WIDTH,
                height: TASK_HEIGHT,
                backgroundColor:
                  nodeWorkspaceInfo === undefined
                    ? undefined
                    : `color-mix(in srgb, ${nodeWorkspaceInfo.color} 13%, var(--dsw-alias-bg-base,#fff))`,
              },
              onPointerDown: (event) => startNodeDrag(event, node),
              onClick: (event) => {
                event.stopPropagation()
                setSelectedNodeId(node.id)
                setSelectedEdgeId(null)
              },
            },
            renderPorts(node),
            h(
              'div',
              { className: 'wfo-node-head' },
              h('span', { className: `wfo-node-badge ${isJudge ? 'judge' : ''}` }, isJudge ? t('判断') : t('任务')),
              h('span', { className: 'wfo-node-title', title }, title),
              h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
            ),
            h(
              'div',
              { className: `wfo-node-prompt ${promptPreview === '' ? 'empty' : ''}` },
              promptPreview === '' ? (isJudge ? t('尚未填写判定提示词') : t('尚未填写提示词')) : promptPreview,
            ),
            h(
              'div',
              {
                className: nodeWorkspaceInfo === undefined ? 'wfo-node-workspace empty' : 'wfo-node-workspace',
                title:
                  nodeWorkspaceInfo === undefined
                    ? t('尚未解析到任务会话的工作区')
                    : t('工作区：{workspace}（{source}）', {
                        workspace: nodeWorkspaceInfo.title,
                        source: nodeWorkspaceInfo.inherited ? t('继承工作流默认') : t('节点指定'),
                      }),
              },
              nodeWorkspaceInfo === undefined
                ? h('span', { className: 'wfo-node-ws-name' }, t('未设置工作区'))
                : [
                    h('span', {
                      key: 'dot',
                      className: 'wfo-node-ws-dot',
                      style: { backgroundColor: nodeWorkspaceInfo.color },
                    }),
                    h('span', { key: 'name', className: 'wfo-node-ws-name' }, nodeWorkspaceInfo.title),
                    nodeWorkspaceInfo.inherited
                      ? h('span', { key: 'tag', className: 'wfo-node-ws-tag' }, t('默认'))
                      : null,
                  ],
            ),
            h(
              'div',
              { className: 'wfo-node-meta' },
              h('span', null, node.task?.contextMode === 'none' ? t('不带上游') : node.task?.contextMode === 'summary' ? t('带上游摘要') : t('带上游输出')),
              decision ? h('span', { title: t('判断节点的判定结果') }, decision === 'STOP' ? t('判定：终止') : t('判定：继续')) : null,
              sessionId ? h('span', { title: sessionId }, `· ${String(sessionId).slice(0, 12)}…`) : null,
            ),
          )
        }

        const renderPalette = () => {
          const items = [
            {
              type: 'task',
              label: t('任务节点'),
              desc: t('新建一个真实任务会话，填提示词、工作区、模式、权限和模型。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }),
                h('path', { d: 'M8 9h8M8 13h5' }),
              ),
            },
            {
              type: 'parallel',
              label: t('并行网关'),
              desc: t('等待所有连入分支完成后，再同时触发后续节点。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('path', { d: 'M12 3l9 9-9 9-9-9z' }),
              ),
            },
            {
              type: 'judge',
              label: t('判断节点'),
              desc: t('新增一个真实会话来评估上游输出，判定继续或提前结束工作流。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('path', { d: 'M12 4v5M12 9l-5 5M12 9l5 5' }),
                h('circle', { cx: 12, cy: 3.5, r: 1.6 }),
                h('circle', { cx: 6, cy: 17, r: 1.6 }),
                h('circle', { cx: 18, cy: 17, r: 1.6 }),
              ),
            },
            {
              type: 'terminate',
              label: t('终止节点'),
              desc: t('到达后立即提前结束本次工作流，后续节点不再执行。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('rect', { x: 5, y: 5, width: 14, height: 14, rx: 3 }),
                h('rect', { x: 9.5, y: 9.5, width: 5, height: 5, rx: 1, fill: 'currentColor' }),
              ),
            },
            {
              type: 'timer',
              label: t('定时节点'),
              desc: t('在指定时间或按周期触发开始；作为起始节点时会到点自动启动整个工作流。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('circle', { cx: 12, cy: 13, r: 7.5 }),
                h('path', { d: 'M12 9v4.4l3 1.8M9 2.5h6M12 2.5v2.6' }),
              ),
            },
            {
              type: 'action',
              label: t('动作节点'),
              desc: t('执行一个系统或网络动作：自动关机、重启、睡眠、锁屏、打开网址、运行命令等。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('path', { d: 'M13 2.5 4.5 13.5H11l-1 8 8.5-11H12l1-8z' }),
              ),
            },
            {
              type: 'wait',
              label: t('等待任务完成'),
              desc: t('勾选一个或多个正在运行的任务，等它们真正完成后才继续往下流转。'),
              glyph: h(
                'svg',
                { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2 },
                h('path', { d: 'M4 6.5h9M4 12h7M4 17.5h9' }),
                h('path', { d: 'M17 3.5v6l3.5-1.8M17 20.5v-6l3.5 1.8' }),
              ),
            },
          ]
          const iconClassOf = {
            task: 'task',
            parallel: 'gw',
            judge: 'judge',
            terminate: 'stop',
            timer: 'timer',
            action: 'action',
            wait: 'wait',
          }
          return h(
            'div',
            { className: 'wfo-palette' },
            h('div', { className: 'wfo-palette-title' }, t('工作流节点')),
            items.map((item) =>
              h(
                'div',
                {
                  key: item.type,
                  className: 'wfo-pal-item',
                  draggable: true,
                  onDragStart: (event) => {
                    event.dataTransfer.setData(TASK_DRAG_TYPE, item.type)
                    event.dataTransfer.setData('text/plain', item.type)
                    event.dataTransfer.effectAllowed = 'copy'
                  },
                  onClick: () => addFromPalette(item.type),
                  title: t('拖到中间画布，或点击直接添加'),
                },
                h(
                  'div',
                  { className: 'wfo-pal-head' },
                  h(
                    'span',
                    { className: `wfo-pal-icon ${iconClassOf[item.type] ?? 'task'}` },
                    item.glyph,
                  ),
                  h('span', null, item.label),
                ),
                h('div', { className: 'wfo-pal-desc' }, item.desc),
              ),
            ),
            h('div', { className: 'wfo-pal-foot' }, t('拖拽节点到画布；从节点右侧圆点拖到另一个节点左侧圆点即可连线。')),
          )
        }

        const renderCanvas = () => {
          const nodes = activeWorkflow?.nodes ?? []
          const edges = activeWorkflow?.edges ?? []
          const nodeById = new Map(nodes.map((node) => [node.id, node]))
          const maxX = nodes.reduce((max, node) => Math.max(max, node.x + NODE_WIDTH + 320), 0)
          const maxY = nodes.reduce((max, node) => Math.max(max, node.y + nodeHeightForType(node.type) + 240), 0)
          const empty = nodes.length === 0
          const innerWidth = empty ? '100%' : Math.max(maxX, 1280)
          const innerHeight = empty ? '100%' : Math.max(maxY, 820)
          return h(
            'div',
            {
              className: 'wfo-canvas-wrap',
              ref: canvasWrapRef,
              onDragOver: (event) => {
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
              },
              onDrop: canvasDrop,
              onClick: () => {
                setSelectedNodeId(null)
                setSelectedEdgeId(null)
              },
            },
            h(
              'div',
              {
                className: 'wfo-canvas-inner',
                ref: canvasInnerRef,
                style: { width: innerWidth, height: innerHeight },
              },
              empty
                ? h(
                    'div',
                    { className: 'wfo-inner-hint' },
                    h('b', null, t('开始编排你的工作流')),
                    h('span', null, t('从左侧拖入「任务节点」「判断节点」「终止节点」「并行网关」「定时节点」「动作节点」或「等待任务完成」；不连线的任务会同时启动。')),
                  )
                : null,
              h(
                'svg',
                { className: 'wfo-edges', width: innerWidth, height: innerHeight },
                h(
                  'defs',
                  null,
                  h(
                    'marker',
                    {
                      id: 'wfo-arrow',
                      viewBox: '0 0 10 10',
                      refX: 9,
                      refY: 5,
                      markerWidth: 7,
                      markerHeight: 7,
                      orient: 'auto-start-reverse',
                    },
                    h('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: 'context-stroke' }),
                  ),
                ),
                edges.map((edge) => {
                  const from = nodeById.get(edge.from)
                  const to = nodeById.get(edge.to)
                  if (from === undefined || to === undefined) return null
                  const selected = edge.id === selectedEdgeId
                  return h('path', {
                    key: edge.id,
                    className: `wfo-edge ${selected ? 'selected' : ''}`,
                    d: edgePath(from, to),
                    markerEnd: 'url(#wfo-arrow)',
                    onClick: (event) => {
                      event.stopPropagation()
                      setSelectedEdgeId(edge.id)
                      setSelectedNodeId(null)
                    },
                  })
                }),
                connecting
                  ? (() => {
                      const from = nodeById.get(connecting.fromId)
                      if (from === undefined) return null
                      const box = nodeBox(from)
                      const x1 = from.x + box.width
                      const y1 = from.y + box.height / 2
                      const control = Math.max(40, Math.abs(connecting.x - x1) * 0.5)
                      const d = `M ${x1} ${y1} C ${x1 + control} ${y1}, ${connecting.x - control} ${connecting.y}, ${connecting.x} ${connecting.y}`
                      return h('path', { className: 'wfo-edge temp', d, markerEnd: 'url(#wfo-arrow)' })
                    })()
                  : null,
              ),
              nodes.map(renderNode),
            ),
          )
        }

        const renderModelSelect = () => {
          const task = activeWorkflow?.nodes?.find((node) => node.id === selectedNodeId)?.task
          if (task === undefined) return null
          const selectedModel = task.model
          const value = selectedModel ? `${selectedModel.provider}::${selectedModel.model}` : ''
          const groups = Array.isArray(catalogs?.modelProviders) ? catalogs.modelProviders : []
          const children = [h('option', { key: '__default', value: '' }, t('使用默认模型'))]
          for (const provider of groups) {
            const rows = provider.models.map((model) =>
              h('option', { key: `${provider.id}::${model.id}`, value: `${provider.id}::${model.id}` }, model.name),
            )
            if (rows.length > 0) children.push(h('optgroup', { key: provider.id, label: provider.name }, rows))
          }
          return h(
            'select',
            {
              className: 'wfo-select',
              value,
              onChange: (event) => {
                const next = event.target.value
                if (next === '') {
                  const nextTask = { ...task }
                  delete nextTask.model
                  updateWorkflow((workflow) => ({
                    ...workflow,
                    nodes: workflow.nodes.map((node) =>
                      node.id === selectedNodeId ? { ...node, task: nextTask } : node,
                    ),
                  }))
                  return
                }
                const separator = next.indexOf('::')
                const provider = next.slice(0, separator)
                const model = next.slice(separator + 2)
                updateTask(selectedNodeId, { model: { provider, model } })
              },
            },
            children,
          )
        }

        /** Color rows for every workspace used by the current canvas. */
        const renderWorkspaceColors = () => {
          if (workspaceInfo.entries.length === 0) {
            return h(
              'div',
              { className: 'wfo-ws-colors' },
              h('div', { className: 'wfo-hint' }, t('画布中还没有使用工作区的任务节点或判断节点')),
            )
          }
          return h(
            'div',
            { className: 'wfo-ws-colors' },
            workspaceInfo.entries.map((entry) =>
              h(
                'div',
                { className: 'wfo-ws-color-row', key: entry.id },
                h('span', { className: 'wfo-ws-color-dot', style: { backgroundColor: entry.color } }),
                h('span', { className: 'wfo-ws-color-name', title: entry.title }, entry.title),
                h('span', { className: 'wfo-ws-count' }, t('{count} 个节点', { count: entry.count })),
                h('input', {
                  className: 'wfo-color-input',
                  type: 'color',
                  value: entry.color,
                  title: t('设置「{name}」的节点卡片背景色', { name: entry.title }),
                  onChange: (event) => setWorkspaceColor(entry.id, event.target.value),
                }),
                entry.overridden
                  ? h(
                      'button',
                      {
                        className: 'wfo-btn small ghost',
                        title: t('恢复正常调色板颜色'),
                        onClick: () => resetWorkspaceColor(entry.id),
                      },
                      t('恢复默认'),
                    )
                  : null,
              ),
            ),
          )
        }

        const renderInspector = () => {
          const node = activeWorkflow?.nodes?.find((entry) => entry.id === selectedNodeId)
          if (node === undefined) {
            const settings = activeWorkflow?.settings ?? {}
            const workspaceRows = (catalogs?.workspaces ?? []).map((workspace) => ({
              value: workspace.id,
              label: workspace.title || workspace.path || workspace.id,
            }))
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-empty' },
                h('div', { className: 'wfo-empty-card' }, t('在画布中选择一个节点，即可在这里编辑它的提示词、工作区、模式、权限与模型。')),
                activeWorkflow === null
                  ? null
                  : h(
                      'div',
                      null,
                      field(
                        t('工作流默认工作区'),
                        h(
                          'select',
                          {
                            className: 'wfo-select',
                            value: settings.defaultWorkspaceId ?? '',
                            onChange: (event) => {
                              const value = event.target.value
                              updateWorkflow((workflow) => {
                                const nextSettings = { ...(workflow.settings ?? {}) }
                                if (value === '') delete nextSettings.defaultWorkspaceId
                                else nextSettings.defaultWorkspaceId = value
                                return { ...workflow, settings: nextSettings }
                              })
                            },
                          },
                          optionRows(workspaceRows, t('未设置')),
                        ),
                        t('节点未单独选择工作区时，使用这里的工作区。'),
                      ),
                      field(
                        t('节点工作区配色'),
                        renderWorkspaceColors(),
                        t('背景色仅用于画布区分，不改变任务会话所属工作区；卡片边框仍表示运行状态。'),
                      ),
                      h(
                        'div',
                        { className: 'wfo-empty-card' },
                        t('当前画布：{tasks} 个任务节点，{judges} 个判断节点，{terminates} 个终止节点，{gateways} 个并行网关，{timers} 个定时节点，{actions} 个动作节点，{waits} 个等待任务节点。', {
                          tasks: taskCount,
                          judges: judgeCount,
                          terminates: terminateCount,
                          gateways: gatewayCount,
                          timers: timerCount,
                          actions: actionCount,
                          waits: waitCount,
                        }),
                        h('br'),
                        t('键盘 Delete 可以删除选中的节点或连线。'),
                      ),
                    ),
              ),
            )
          }

          if (node.type === 'parallel') {
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-head' },
                h('span', { className: 'wfo-node-badge gw' }, t('网关')),
                h('h3', null, node.title || t('并行网关')),
              ),
              field(
                t('节点名称'),
                h('input', {
                  className: 'wfo-input',
                  value: node.title ?? '',
                  onChange: (event) => updateNode(node.id, { title: event.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'wfo-insp-empty' },
                h(
                  'div',
                  { className: 'wfo-empty-card' },
                  t('并行网关不创建任务会话，只负责汇合：所有连入分支都完成后，它才会激活后续节点。'),
                ),
              ),
              h('div', { className: 'wfo-divider' }),
              h(
                'button',
                {
                  className: 'wfo-btn danger',
                  onClick: () => removeNode(node.id),
                },
                t('删除网关'),
              ),
            )
          }

          if (node.type === 'terminate') {
            const control = node.control ?? {}
            const policy = STOP_POLICY_OPTIONS.find((option) => option.value === (control.stopPolicy ?? 'detach'))
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-head' },
                h('span', { className: 'wfo-node-badge stop' }, t('终止')),
                h('h3', null, node.title || t('终止节点')),
              ),
              field(
                t('节点名称'),
                h('input', {
                  className: 'wfo-input',
                  value: node.title ?? '',
                  onChange: (event) => updateNode(node.id, { title: event.target.value }),
                }),
              ),
              field(
                t('终止原因'),
                h('input', {
                  className: 'wfo-input',
                  value: control.reason ?? '',
                  placeholder: t('可选，例如：结果已足够，无需继续'),
                  onChange: (event) => updateControl(node.id, { reason: event.target.value }),
                }),
                t('会写入运行日志和运行记录，便于说明为什么提前结束。'),
              ),
              field(
                t('终止后在途任务'),
                h(
                  'select',
                  {
                    className: 'wfo-select',
                    value: control.stopPolicy ?? 'detach',
                    onChange: (event) => updateControl(node.id, { stopPolicy: event.target.value }),
                  },
                  STOP_POLICY_OPTIONS.map((option) =>
                    h('option', { key: option.value, value: option.value }, t(option.label)),
                  ),
                ),
                policy === undefined ? null : t(policy.hint),
              ),
              h(
                'div',
                { className: 'wfo-insp-empty' },
                h(
                  'div',
                  { className: 'wfo-empty-card' },
                  t('终止节点不创建任务会话。所有前序任务完成后，它会立即提前结束本次工作流：未启动的节点标记为「已跳过」，在途任务按上面的策略处理。'),
                ),
              ),
              h('div', { className: 'wfo-divider' }),
              h(
                'button',
                {
                  className: 'wfo-btn danger',
                  onClick: () => removeNode(node.id),
                },
                t('删除终止节点'),
              ),
            )
          }

          if (node.type === 'timer') {
            const timer = node.timer ?? { mode: 'daily', time: '03:00' }
            const modeValue = TIMER_MODE_OPTIONS.some((option) => option.value === timer.mode) ? timer.mode : 'daily'
            const modeOption = TIMER_MODE_OPTIONS.find((option) => option.value === modeValue)
            const periodic = timerIsPeriodic(timer)
            const isRoot = !(activeWorkflow?.edges ?? []).some((edge) => edge.to === node.id)
            const state = nodeStates[node.id]
            const timerState = state?.timerState
            const status = nodeDisplayStatus(state)
            const weekdays = Array.isArray(timer.weekdays) ? timer.weekdays : []
            let nextAt
            let nextHint = null
            if (modeValue === 'once') {
              nextAt = Number.isFinite(timer.at) ? timer.at : undefined
            } else if (modeValue === 'interval') {
              // An interval is anchored at the host scheduler's last trigger, not
              // at "now": never re-anchor it on every render.
              const hostEntry = (Array.isArray(engine?.periodic?.workflows) ? engine.periodic.workflows : [])
                .find((entry) => entry?.nodeId === node.id && entry?.workflowId === activeWorkflow?.id && entry?.periodic === true)
              nextAt = Number.isFinite(hostEntry?.nextAt) ? hostEntry.nextAt : undefined
              if (nextAt === undefined) {
                const minutes = Number.isFinite(timer.intervalMinutes) ? timer.intervalMinutes : 60
                nextHint = isRoot
                  ? t('由宿主调度器按间隔计算')
                  : t('到达该节点后，等待约 {minutes} 分钟再触发', { minutes })
              }
            } else {
              nextAt = nextTimerAt({ ...timer, mode: modeValue }, now)
            }
            const oncePast = modeValue === 'once' && Number.isFinite(timer.at) && timer.at <= now - 60000
            const weeklyEmpty = modeValue === 'weekly' && weekdays.length === 0
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-head' },
                h('span', { className: 'wfo-node-badge timer' }, t('定时')),
                h('h3', null, node.title || t('定时节点')),
              ),
              field(
                t('节点名称'),
                h('input', {
                  className: 'wfo-input',
                  value: node.title ?? '',
                  onChange: (event) => updateNode(node.id, { title: event.target.value }),
                }),
              ),
              field(
                t('触发方式'),
                h(
                  'select',
                  {
                    className: 'wfo-select',
                    value: modeValue,
                    onChange: (event) => updateNode(node.id, { timer: timerForMode(timer, event.target.value, now) }),
                  },
                  TIMER_MODE_OPTIONS.map((option) => h('option', { key: option.value, value: option.value }, t(option.label))),
                ),
                modeOption === undefined ? null : t(modeOption.hint),
              ),
              modeValue === 'once'
                ? field(
                    t('触发时间'),
                    h('input', {
                      className: 'wfo-input',
                      type: 'datetime-local',
                      value: toDateTimeLocalValue(timer.at),
                      onChange: (event) => {
                        const next = fromDateTimeLocalValue(event.target.value)
                        updateNode(node.id, { timer: { mode: 'once', at: next } })
                      },
                    }),
                    t('使用本机本地时间。作为起始节点时，到点会自动启动整个工作流；手动执行时也会等到设定时间再继续。'),
                  )
                : null,
              oncePast
                ? h('div', { className: 'wfo-warn-card danger' }, h('b', null, t('⚠ 这个时间已经过去')), h('div', null, t('运行前校验会失败，请改为未来的时间。')))
                : null,
              modeValue === 'daily' || modeValue === 'weekly'
                ? field(
                    t('触发时间（本地时间）'),
                    h('input', {
                      className: 'wfo-input',
                      type: 'time',
                      value: typeof timer.time === 'string' ? timer.time : '03:00',
                      onChange: (event) => updateTimer(node.id, { time: event.target.value }),
                    }),
                    modeValue === 'daily' ? t('例如 03:00 表示每天凌晨 3 点触发。') : null,
                  )
                : null,
              modeValue === 'weekly'
                ? field(
                    t('星期几'),
                    h(
                      'div',
                      { className: 'wfo-weekdays' },
                      WEEKDAY_OPTIONS.map((option) =>
                        h(
                          'button',
                          {
                            key: option.value,
                            type: 'button',
                            'aria-pressed': weekdays.includes(option.value),
                            className: `wfo-weekday ${weekdays.includes(option.value) ? 'on' : ''}`,
                            onClick: () => {
                              const next = weekdays.includes(option.value)
                                ? weekdays.filter((day) => day !== option.value)
                                : [...weekdays, option.value].sort((left, right) => left - right)
                              updateTimer(node.id, { weekdays: next })
                            },
                          },
                          t(option.label),
                        ),
                      ),
                    ),
                    t('至少选择一天；如果全部取消，运行前校验会提示。'),
                  )
                : null,
              weeklyEmpty
                ? h('div', { className: 'wfo-warn-card danger' }, h('b', null, t('⚠ 还没有选择星期')), h('div', null, t('每周触发至少需要一天，否则运行前校验会失败。')))
                : null,
              modeValue === 'interval'
                ? field(
                    t('重复间隔（分钟）'),
                    h('input', {
                      className: 'wfo-input',
                      type: 'number',
                      min: 1,
                      max: 10080,
                      value: Number.isFinite(timer.intervalMinutes) ? timer.intervalMinutes : 60,
                      onChange: (event) => {
                        const value = Math.round(Number(event.target.value))
                        updateTimer(node.id, { intervalMinutes: Number.isFinite(value) ? Math.min(10080, Math.max(1, value)) : 60 })
                      },
                    }),
                    t('从本次触发时刻开始计时，例如 30 表示每 30 分钟触发一次（至少 1 分钟）。'),
                  )
                : null,
              h(
                'div',
                { className: 'wfo-timer-next' },
                h(
                  'span',
                  null,
                  h('b', null, t('下次触发：')),
                  Number.isFinite(nextAt) ? formatDateTimeText(nextAt) : (nextHint ?? t('时间未设置')),
                ),
                periodic && Number.isFinite(nextAt)
                  ? h('span', { className: 'wfo-countdown' }, countdownText(nextAt, now))
                  : null,
                h(
                  'span',
                  null,
                  h('b', null, t('节点位置：')),
                  isRoot ? t('起始节点（到点自动启动整个工作流）') : t('流程中间（到达后等待下一次触发时间再继续）'),
                ),
              ),
              periodic
                ? h(
                    'div',
                    { className: 'wfo-warn-card' },
                    h('b', null, t('⚠ 这是周期重复触发')),
                    h(
                      'div',
                      null,
                      isRoot
                        ? t('该定时节点是起始节点：到点会自动启动整个工作流，每次触发都会消耗 token，并在后台反复执行。')
                        : t('该定时节点位于流程中间：每次运行到达这里都会等待下一次触发时间，然后继续执行下游节点。'),
                    ),
                    h(
                      'div',
                      null,
                      isRoot
                        ? t('面板顶部和左侧栏「工作流编排」入口会提醒当前有多少个周期性触发的工作流；如只想触发一次，请把触发方式改成「一次性触发」。')
                        : t('该节点不会自动启动工作流，因此不会计入面板顶部与侧栏的周期提醒；它只在本次运行到达后等待下一次触发。'),
                    ),
                  )
                : null,
              h(
                'div',
                { className: 'wfo-run-card' },
                h(
                  'div',
                  { className: 'wfo-run-row' },
                  h('b', null, t('节点状态')),
                  h(
                    'span',
                    { className: `wfo-node-status ${nodeDisplayStatus(state)}` },
                    t(NODE_STATUS_LABEL[nodeDisplayStatus(state)] ?? nodeDisplayStatus(state)),
                  ),
                ),
                status === 'running' && Number.isFinite(timerState?.waitUntil)
                  ? h(
                      'div',
                      { className: 'wfo-run-row' },
                      h('b', null, t('等待触发')),
                      h('span', { className: 'wfo-countdown' }, t('{countdown}（预计 {time}）', {
                        countdown: countdownText(timerState.waitUntil, now),
                        time: formatDateTimeText(timerState.waitUntil),
                      })),
                    )
                  : null,
                state?.timerState?.firedAt
                  ? h('div', { className: 'wfo-run-row' }, h('b', null, t('触发时间')), h('span', null, formatDateTimeText(state.timerState.firedAt)))
                  : null,
                state?.error ? h('div', { className: 'wfo-run-row' }, h('span', { style: { color: 'var(--dsw-alias-state-error-primary,#d1453b)' } }, pickText(state, 'error'))) : null,
              ),
              h('div', { className: 'wfo-divider' }),
              h('button', { className: 'wfo-btn danger', onClick: () => removeNode(node.id) }, t('删除定时节点')),
            )
          }

          if (node.type === 'action') {
            const action = node.action ?? { kind: 'log', dryRun: true }
            const kindValue = ACTION_OPTIONS.some((option) => option.value === action.kind) ? action.kind : 'log'
            const option = ACTION_OPTIONS.find((entry) => entry.value === kindValue)
            const dryRun = action.dryRun !== false
            const state = nodeStates[node.id]
            const status = nodeDisplayStatus(state)
            const dangerous = ACTION_DANGEROUS.has(kindValue)
            const urlMissing = (kindValue === 'open-url' || kindValue === 'http-request') && !/^https?:\/\/\S+/i.test(String(action.url ?? '').trim())
            const pathMissing = kindValue === 'open-path' && String(action.path ?? '').trim() === ''
            const commandMissing = kindValue === 'run-command' && String(action.command ?? '').trim() === ''
            const getBodyInvalid =
              kindValue === 'http-request' &&
              (ACTION_HTTP_METHODS.includes(action.method) ? action.method : 'GET') === 'GET' &&
              String(action.body ?? '').trim() !== ''
            const configMissing = urlMissing || pathMissing || commandMissing || getBodyInvalid
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-head' },
                h('span', { className: 'wfo-node-badge action' }, t('动作')),
                h('h3', null, node.title || t('动作节点')),
              ),
              field(
                t('节点名称'),
                h('input', {
                  className: 'wfo-input',
                  value: node.title ?? '',
                  onChange: (event) => updateNode(node.id, { title: event.target.value }),
                }),
              ),
              field(
                t('动作类型'),
                h(
                  'select',
                  {
                    className: 'wfo-select',
                    value: kindValue,
                    onChange: (event) => {
                      const nextKind = event.target.value
                      const next = { ...(action ?? {}), kind: nextKind }
                      if ((nextKind === 'shutdown' || nextKind === 'restart') && !Number.isFinite(next.delaySeconds)) next.delaySeconds = 60
                      if (nextKind === 'http-request' && typeof next.method !== 'string') next.method = 'GET'
                      if (nextKind === 'http-request' && !Number.isFinite(next.timeoutSeconds)) next.timeoutSeconds = 60
                      if (nextKind === 'run-command' && !Number.isFinite(next.timeoutSeconds)) next.timeoutSeconds = 60
                      if (nextKind === 'log' && typeof next.text !== 'string') next.text = t('动作节点已执行')
                      updateNode(node.id, { action: next })
                    },
                  },
                  ACTION_OPTIONS.map((entry) => h('option', { key: entry.value, value: entry.value }, t(entry.label))),
                ),
                option === undefined ? null : t(option.hint),
              ),
              h(
                'label',
                { className: 'wfo-checkbox-row' },
                h('input', {
                  type: 'checkbox',
                  checked: dryRun,
                  onChange: (event) => updateAction(node.id, { dryRun: event.target.checked }),
                }),
                h(
                  'span',
                  { className: 'wfo-task-main' },
                  h('b', null, dryRun ? t('试运行（不会产生实际动作）') : t('真实执行（会产生实际动作）')),
                  h('span', { style: { display: 'block' } }, dryRun ? t('默认开启：节点只写日志并显示将要执行的动作，安全地跑通编排。') : t('已关闭试运行：工作流到达这里时会真的执行所选动作。')),
                ),
              ),
              kindValue === 'shutdown' || kindValue === 'restart'
                ? field(
                    t('缓冲时间（秒）'),
                    h('input', {
                      className: 'wfo-input',
                      type: 'number',
                      min: 10,
                      max: 3600,
                      value: Number.isFinite(action.delaySeconds) ? action.delaySeconds : 60,
                      onChange: (event) => {
                        const value = Math.round(Number(event.target.value))
                        updateAction(node.id, { delaySeconds: Number.isFinite(value) ? Math.min(3600, Math.max(10, value)) : 60 })
                      },
                    }),
                    t('至少 10 秒，默认 60 秒。倒计时内可以用「取消已计划的关机/重启」动作或系统命令取消。'),
                  )
                : null,
              kindValue === 'shutdown' || kindValue === 'restart'
                ? field(
                    t('关机提示文字'),
                    h('input', {
                      className: 'wfo-input',
                      value: action.message ?? '',
                      placeholder: t('可选，例如：工作流已完成，即将关机'),
                      onChange: (event) => updateAction(node.id, { message: event.target.value }),
                    }),
                    t('会作为系统关机/重启提示显示（Windows /c 参数，最多 200 字）。'),
                  )
                : null,
              kindValue === 'open-url' || kindValue === 'http-request'
                ? field(
                    t('网址'),
                    h('input', {
                      className: 'wfo-input',
                      value: action.url ?? '',
                      placeholder: 'https://example.com/webhook',
                      onChange: (event) => updateAction(node.id, { url: event.target.value }),
                    }),
                    t('必须是 http:// 或 https:// 开头的地址。'),
                  )
                : null,
              kindValue === 'http-request'
                ? field(
                    t('HTTP 方法'),
                    h(
                      'select',
                      {
                        className: 'wfo-select',
                        value: ACTION_HTTP_METHODS.includes(action.method) ? action.method : 'GET',
                        onChange: (event) => updateAction(node.id, { method: event.target.value }),
                      },
                      ACTION_HTTP_METHODS.map((method) => h('option', { key: method, value: method }, method)),
                    ),
                  )
                : null,
              kindValue === 'http-request'
                ? field(
                    t('请求体（JSON）'),
                    h('textarea', {
                      className: 'wfo-textarea',
                      style: { minHeight: 88 },
                      value: action.body ?? '',
                      placeholder: t('可选；填写后会以 application/json 发送。'),
                      onChange: (event) => updateAction(node.id, { body: event.target.value }),
                    }),
                  )
                : null,
              kindValue === 'open-path'
                ? field(
                    t('文件或文件夹路径'),
                    h('input', {
                      className: 'wfo-input',
                      value: action.path ?? '',
                      placeholder: 'D:\\path\\to\\file',
                      onChange: (event) => updateAction(node.id, { path: event.target.value }),
                    }),
                  )
                : null,
              kindValue === 'run-command'
                ? field(
                    t('命令'),
                    h('textarea', {
                      className: 'wfo-textarea',
                      style: { minHeight: 88 },
                      value: action.command ?? '',
                      placeholder: t('例如：Get-Process | Sort-Object CPU -Descending | Select-Object -First 5'),
                      onChange: (event) => updateAction(node.id, { command: event.target.value }),
                    }),
                    t('Windows 下通过 PowerShell 执行，其它平台通过默认 shell 执行；退出码非 0 会让节点失败。'),
                  )
                : null,
              kindValue === 'run-command'
                ? field(
                    t('工作目录（可选）'),
                    h('input', {
                      className: 'wfo-input',
                      value: action.cwd ?? '',
                      placeholder: t('留空使用 DSH 当前目录'),
                      onChange: (event) => updateAction(node.id, { cwd: event.target.value }),
                    }),
                  )
                : null,
              kindValue === 'run-command' || kindValue === 'http-request'
                ? field(
                    t('超时时间（秒）'),
                    h('input', {
                      className: 'wfo-input',
                      type: 'number',
                      min: 1,
                      max: 600,
                      value: Number.isFinite(action.timeoutSeconds) ? action.timeoutSeconds : 60,
                      onChange: (event) => {
                        const value = Math.round(Number(event.target.value))
                        updateAction(node.id, { timeoutSeconds: Number.isFinite(value) ? Math.min(600, Math.max(1, value)) : 60 })
                      },
                    }),
                  )
                : null,
              kindValue === 'log'
                ? field(
                    t('日志文字'),
                    h('input', {
                      className: 'wfo-input',
                      value: action.text ?? '',
                      placeholder: t('动作节点已执行'),
                      onChange: (event) => updateAction(node.id, { text: event.target.value }),
                    }),
                    t('只会写进运行日志，不做任何系统操作。'),
                  )
                : null,
              configMissing
                ? h(
                    'div',
                    { className: 'wfo-warn-card danger' },
                    h('b', null, t('⚠ 动作配置不完整')),
                    h(
                      'div',
                      null,
                      urlMissing
                        ? t('这个动作需要填写以 http:// 或 https:// 开头的有效网址。')
                        : getBodyInvalid
                          ? t('GET 请求不能带请求体，请改用 POST/PUT/PATCH，或清空请求体。')
                          : pathMissing
                            ? t('这个动作需要填写要打开的文件或文件夹路径。')
                            : t('这个动作需要填写要运行的命令。'),
                    ),
                  )
                : null,
              dangerous && !dryRun
                ? h(
                    'div',
                    { className: 'wfo-warn-card danger' },
                    h('b', null, t('⚠ 这个节点会真的操作你的电脑')),
                    h(
                      'div',
                      null,
                      t('{action}会在工作流到达这里时立即执行。如果工作流由周期性定时节点自动触发，它可能在半夜无人值守时执行。', {
                        action: actionLabel({ kind: kindValue }),
                      }),
                    ),
                  )
                : dangerous
                  ? h(
                      'div',
                      { className: 'wfo-warn-card' },
                      h('b', null, t('当前为试运行')),
                      h('div', null, t('节点不会真的执行系统动作。确认编排无误后，取消上面的「试运行」勾选即可真正启用。')),
                    )
                  : null,
              h(
                'div',
                { className: 'wfo-empty-card' },
                t('动作节点不创建任务会话，也不进入下游上下文。它通常放在最后作为收尾；也可以串在中间，执行完成后继续后续节点。'),
              ),
              h(
                'div',
                { className: 'wfo-run-card' },
                h(
                  'div',
                  { className: 'wfo-run-row' },
                  h('b', null, t('节点状态')),
                  h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
                ),
                state?.output ? h('div', { className: 'wfo-run-row' }, h('b', null, t('执行结果')), h('span', { style: { wordBreak: 'break-all' } }, String(state.output))) : null,
                state?.error ? h('div', { className: 'wfo-run-row' }, h('span', { style: { color: 'var(--dsw-alias-state-error-primary,#d1453b)' } }, pickText(state, 'error'))) : null,
              ),
              h('div', { className: 'wfo-divider' }),
              h('button', { className: 'wfo-btn danger', onClick: () => removeNode(node.id) }, t('删除动作节点')),
            )
          }

          if (node.type === 'wait') {
            const targets = Array.isArray(node.wait?.targets) ? node.wait.targets : []
            const state = nodeStates[node.id]
            const status = nodeDisplayStatus(state)
            const waitState = state?.waitState
            return h(
              'div',
              { className: 'wfo-inspector' },
              h(
                'div',
                { className: 'wfo-insp-head' },
                h('span', { className: 'wfo-node-badge wait' }, t('等待')),
                h('h3', null, node.title || t('等待任务完成')),
              ),
              field(
                t('节点名称'),
                h('input', {
                  className: 'wfo-input',
                  value: node.title ?? '',
                  onChange: (event) => updateNode(node.id, { title: event.target.value }),
                }),
              ),
              field(
                t('选择要等待的任务'),
                h(WaitTaskPicker, {
                  targets,
                  onChange: (nextTargets) => updateWait(node.id, { targets: nextTargets }),
                }),
                null,
              ),
              targets.length === 0
                ? h(
                    'div',
                    { className: 'wfo-warn-card' },
                    h('b', null, t('还没有选择任务')),
                    h('div', null, t('勾选上面的任务后再执行工作流；没有选择任务时运行前校验会阻止启动。')),
                  )
                : h(
                    'div',
                    { className: 'wfo-empty-card' },
                    t('已选择 {count} 个任务：{names}', {
                      count: targets.length,
                      names: targets
                        .map((target) => (uiIsChinese() ? `「${target.title}」` : target.title))
                        .join(uiIsChinese() ? '、' : ', '),
                    }),
                  ),
              h(
                'div',
                { className: 'wfo-empty-card' },
                t('节点会每 10 秒检查一次所选任务是否真正完成：主 Agent 空闲、没有仍在执行的后台子 Agent、也没有待回答的提问，才算完成。被等待的任务失败时本节点失败，下游不会继续。'),
              ),
              h(
                'div',
                { className: 'wfo-run-card' },
                h(
                  'div',
                  { className: 'wfo-run-row' },
                  h('b', null, t('节点状态')),
                  h('span', { className: `wfo-node-status ${status}` }, t(NODE_STATUS_LABEL[status] ?? status)),
                ),
                waitState !== undefined && waitState !== null && Array.isArray(waitState.targets)
                  ? h(
                      'div',
                      { className: 'wfo-wait-progress' },
                      h('div', { className: 'wfo-run-row' }, h('b', null, t('等待进度')), h('span', null, t('剩余 {count} 个', { count: waitState.waiting ?? 0 }))),
                      waitState.targets.map((target) =>
                        h(
                          'div',
                          { className: 'wfo-wait-progress-row', key: target.id, title: pickText(target, 'note') ?? '' },
                          h('span', { className: `wfo-progress-dot ${target.status}` }),
                          h('span', null, t('「{name}」{status}', {
                            name: target.title,
                            status: target.status === 'completed' ? t('已完成') : target.status === 'failed' ? t('失败') : t('等待中'),
                          })),
                        ),
                      ),
                      Number.isFinite(waitState.lastPollAt)
                        ? h('div', { className: 'wfo-hint' }, t('最近一次检查：{time}', { time: formatTime(waitState.lastPollAt) }))
                        : null,
                    )
                  : null,
                state?.output ? h('div', { className: 'wfo-run-row' }, h('b', null, t('结果')), h('span', null, String(state.output))) : null,
                state?.error ? h('div', { className: 'wfo-run-row' }, h('span', { style: { color: 'var(--dsw-alias-state-error-primary,#d1453b)' } }, pickText(state, 'error'))) : null,
              ),
              h('div', { className: 'wfo-divider' }),
              h('button', { className: 'wfo-btn danger', onClick: () => removeNode(node.id) }, t('删除等待节点')),
            )
          }

          const task = node.task ?? {}
          const isJudge = node.type === 'judge'
          const control = node.control ?? {}
          const state = nodeStates[node.id]
          const sessionId = state?.sessionId
          const workspaceRows = (catalogs?.workspaces ?? []).map((workspace) => ({
            value: workspace.id,
            label: workspace.title || workspace.path || workspace.id,
          }))
          const presetRows = (catalogs?.agentPresets ?? []).map((preset) => ({
            value: preset.id,
            label: pickText(preset, 'name') ?? preset.id,
          }))
          const permissionRows = (catalogs?.permissions ?? []).map((option) => ({
            value: option.value,
            label: pickText(option, 'name') ?? option.value,
          }))
          const contextOption = CONTEXT_MODE_OPTIONS.find((option) => option.value === (task.contextMode ?? 'full'))
          const contextHint = contextOption === undefined ? null : t(contextOption.hint)
          const invalidOption = ON_INVALID_OPTIONS.find((option) => option.value === (control.onInvalid ?? 'continue'))
          const stopPolicyOption = STOP_POLICY_OPTIONS.find((option) => option.value === (control.stopPolicy ?? 'detach'))
          const promptText = typeof task.prompt === 'string' ? task.prompt.trim() : ''
          const startFromNodeDisabled = runIsActive || promptText === ''
          const startFromNodeTitle = runIsActive
            ? t('工作流正在运行，先终止后再从节点开始执行')
            : promptText === ''
              ? t('该节点还没有填写提示词，无法从它开始执行')
              : t('跳过该节点之前的所有节点，从该节点及其下游开始执行')
          return h(
            'div',
            { className: 'wfo-inspector' },
            h(
              'div',
              { className: 'wfo-insp-head' },
              h('span', { className: `wfo-node-badge ${isJudge ? 'judge' : ''}` }, isJudge ? t('判断') : t('任务')),
              h('h3', null, node.title || (isJudge ? t('判断节点') : t('任务节点'))),
            ),
            isJudge
              ? null
              : h(
                  'div',
                  { className: 'wfo-start-here' },
                  h(
                    'button',
                    {
                      className: 'wfo-btn primary',
                      disabled: startFromNodeDisabled,
                      title: startFromNodeTitle,
                      onClick: () => {
                        if (startFromNodeDisabled) return
                        void startRun(node.id, node.title)
                      },
                    },
                    t('从此节点开始执行'),
                  ),
                ),
            field(
              t('节点名称'),
              h('input', {
                className: 'wfo-input',
                value: node.title ?? '',
                onChange: (event) => updateNode(node.id, { title: event.target.value }),
              }),
            ),
            field(
              isJudge ? t('判定提示词') : t('提示词'),
              h('textarea', {
                className: 'wfo-textarea',
                value: task.prompt ?? '',
                placeholder: isJudge
                  ? t('写清楚评估标准：什么情况下应该继续、什么情况下应该终止。Enter 只换行；引擎会在末尾自动追加判定输出契约。')
                  : t('输入这个任务会话要执行的提示词。Enter 只换行，不会启动任务；点击顶部「执行」才会按编排启动工作流。'),
                onChange: (event) => updateTask(node.id, { prompt: event.target.value }),
              }),
              isJudge ? t('判断节点会创建一个真实任务会话，按这段指令评估上游输出。') : null,
              'prompt',
            ),
            field(
              t('上游上下文'),
              h(
                'select',
                {
                  className: 'wfo-select',
                  value: task.contextMode ?? 'full',
                  onChange: (event) => updateTask(node.id, { contextMode: event.target.value }),
                },
                CONTEXT_MODE_OPTIONS.map((option) =>
                  h('option', { key: option.value, value: option.value }, t(option.label)),
                ),
              ),
              contextHint,
            ),
            isJudge
              ? field(
                  t('判定输出契约'),
                  h(
                    'div',
                    { className: 'wfo-empty-card' },
                    t('引擎会自动在提示词末尾追加：最后单独一行输出 WOF_DECISION: CONTINUE（继续）或 WOF_DECISION: STOP（终止）。判定 STOP 时工作流提前结束，后续节点不再执行。'),
                  ),
                  t('下游任务仍会收到被判断任务的上游输出；判断节点本身对上下文透明。'),
                )
              : null,
            isJudge
              ? field(
                  t('无效判定处理'),
                  h(
                    'select',
                    {
                      className: 'wfo-select',
                      value: control.onInvalid ?? 'continue',
                      onChange: (event) => updateControl(node.id, { onInvalid: event.target.value }),
                    },
                    ON_INVALID_OPTIONS.map((option) =>
                      h('option', { key: option.value, value: option.value }, t(option.label)),
                    ),
                  ),
                  invalidOption === undefined ? null : t(invalidOption.hint),
                )
              : null,
            field(
              t('工作区'),
              h(
                'select',
                {
                  className: 'wfo-select',
                  value: task.workspaceId ?? '',
                  onChange: (event) => {
                    const value = event.target.value
                    updateTask(node.id, { workspaceId: value === '' ? undefined : value })
                  },
                },
                optionRows(workspaceRows, t('使用工作流默认工作区')),
              ),
              workspaceInfo.multi
                ? t('新建的任务会话会出现在这个工作区的任务列表里。当前工作流涉及 {count} 个工作区，卡片背景色用于区分。', {
                    count: workspaceInfo.entries.length,
                  })
                : t('新建的任务会话会出现在这个工作区的任务列表里。'),
            ),
            field(
              t('模式'),
              h(
                'select',
                {
                  className: 'wfo-select',
                  value: task.agentPreset ?? '',
                  onChange: (event) => {
                    const value = event.target.value
                    updateTask(node.id, { agentPreset: value === '' ? undefined : value })
                  },
                },
                optionRows(presetRows, t('使用默认模式')),
              ),
              t('对应 DSH 新建任务时的 Agent 模式（默认「标准模式」）。'),
            ),
            field(
              t('权限'),
              h(
                'select',
                {
                  className: 'wfo-select',
                  value: task.permissionPreset ?? '',
                  onChange: (event) => {
                    const value = event.target.value
                    updateTask(node.id, { permissionPreset: value === '' ? undefined : value })
                  },
                },
                optionRows(permissionRows, t('使用默认权限')),
              ),
              t('任务会话创建后立即应用该权限预设；默认使用完全权限。'),
            ),
            field(t('模型'), renderModelSelect(), t('默认使用 DSH 当前默认模型，也可以为单个任务覆盖。')),
            isJudge
              ? field(
                  t('判定为终止时'),
                  h(
                    'select',
                    {
                      className: 'wfo-select',
                      value: control.stopPolicy ?? 'detach',
                      onChange: (event) => updateControl(node.id, { stopPolicy: event.target.value }),
                    },
                    STOP_POLICY_OPTIONS.map((option) =>
                      h('option', { key: option.value, value: option.value }, t(option.label)),
                    ),
                  ),
                  stopPolicyOption === undefined ? null : t(stopPolicyOption.hint),
                )
              : null,
            h('div', { className: 'wfo-divider' }),
            h(
              'div',
              { className: 'wfo-run-card' },
              h(
                'div',
                { className: 'wfo-run-row' },
                h('b', null, t('节点状态')),
                h(
                  'span',
                  { className: `wfo-node-status ${nodeDisplayStatus(state)}` },
                  t(NODE_STATUS_LABEL[nodeDisplayStatus(state)] ?? nodeDisplayStatus(state)),
                ),
              ),
              state?.waitingForUser
                ? h(
                    'div',
                    { className: 'wfo-waiting' },
                    h(
                      'div',
                      { className: 'wfo-waiting-head' },
                      h('span', { className: 'wfo-waiting-dot' }),
                      h('b', null, t('任务会话正在等待你的回复')),
                    ),
                    (state.waitingForUser.questions ?? []).length === 0
                      ? h('div', { className: 'wfo-waiting-q' }, t('打开任务会话查看并回答问题。'))
                      : (state.waitingForUser.questions ?? []).map((question, index) =>
                          h(
                            'div',
                            { key: question.id || `q-${index}`, className: 'wfo-waiting-q', title: question.question },
                            question.header ? h('span', { className: 'wfo-waiting-tag' }, question.header) : null,
                            question.question,
                            Array.isArray(question.options) && question.options.length > 0
                              ? h('span', { className: 'wfo-waiting-options' }, t('选项：{options}', { options: question.options.join(' / ') }))
                              : null,
                          ),
                        ),
                    h('div', { className: 'wfo-waiting-hint' }, t('回答后节点会继续执行；不想等了可以点顶部「终止」。')),
                  )
                : null,
              isJudge && state?.decision
                ? h(
                    'div',
                    { className: 'wfo-run-row' },
                    h('b', null, t('判定结果')),
                    h('span', null, state.decision === 'STOP' ? t('终止工作流') : t('继续')),
                  )
                : null,
              h(
                'div',
                { className: 'wfo-run-row' },
                h('b', null, t('执行范围')),
                h(
                  'span',
                  null,
                  runScope === null
                    ? t('全部节点')
                    : t('从「{name}」开始（跳过 {count} 个节点）', { name: runScope.title, count: runScope.skipped }),
                ),
              ),
              sessionId
                ? h(
                    'div',
                    { className: 'wfo-run-row' },
                    h('b', null, t('任务会话')),
                    h('code', { title: sessionId }, sessionId),
                  )
                : h('div', { className: 'wfo-run-row' }, h('span', null, t('启动工作流后，这里会显示新建的任务会话 ID。'))),
              state?.error
                ? h('div', { className: 'wfo-run-row' }, h('span', { style: { color: 'var(--dsw-alias-state-error-primary,#d1453b)' } }, pickText(state, 'error')))
                : null,
              sessionId
                ? h(
                    'div',
                    { className: 'wfo-run-actions' },
                    h(
                      'button',
                      { className: 'wfo-btn small', onClick: () => openTaskSession(sessionId) },
                      t('打开任务会话'),
                    ),
                    h(
                      'button',
                      {
                        className: 'wfo-btn small ghost',
                        onClick: () => {
                          try {
                            void navigator.clipboard?.writeText(sessionId)
                            showNotice('info', t('已复制会话 ID'))
                          } catch {
                            showNotice('info', t('会话 ID：{id}', { id: sessionId }))
                          }
                        },
                      },
                      t('复制 ID'),
                    ),
                  )
                : null,
            ),
            h('div', { className: 'wfo-divider' }),
            h(
              'button',
              {
                className: 'wfo-btn danger',
                onClick: () => removeNode(node.id),
              },
              t('删除节点'),
            ),
          )
        }

        const renderTerminatedPill = () => {
          if (currentRun?.terminated !== true) return null
          const byTitle = currentRun.terminatedBy?.title
          const reason = pickText(currentRun, 'terminatedReason') ?? ''
          return h(
            'span',
            { className: 'wfo-pill terminated', title: reason !== '' ? reason : t('工作流已提前结束') },
            byTitle ? t('提前终止（{name}）', { name: byTitle }) : t('提前终止'),
          )
        }

        const renderLog = () => {
          const entries = (currentRun?.log ?? []).filter((entry) => (entry.time ?? 0) > logClearedAt)
          const status = currentRun?.status ?? (runIsActive ? 'running' : 'idle')
          const elapsedTo = currentRun?.endedAt ?? (runIsActive ? now : null)
          const elapsed =
            currentRun?.startedAt && elapsedTo ? formatDuration(elapsedTo - currentRun.startedAt) : null
          return h(
            'div',
            { className: 'wfo-log' },
            h(
              'div',
              { className: 'wfo-log-head' },
              h('span', null, t('消息窗口')),
              status === 'idle' ? null : statusPill(status),
              renderTerminatedPill(),
              elapsed ? h('span', { className: 'wfo-save-state' }, t('用时 {duration}', { duration: elapsed })) : null,
              h('span', { className: 'wfo-grow' }),
              h(
                'button',
                {
                  className: 'wfo-btn small ghost',
                  onClick: () => setLogClearedAt(Date.now()),
                  disabled: entries.length === 0,
                  title: t('仅清除当前显示的日志，不删除运行记录'),
                },
                t('清空显示'),
              ),
            ),
            h(
              'div',
              { className: 'wfo-log-body', ref: logBodyRef },
              entries.length === 0
                ? h('div', { className: 'wfo-log-empty' }, t('暂无执行日志。点击顶部「执行」后，这里会显示每个节点的启动、完成和错误信息。'))
                : entries.map((entry, index) =>
                    h(
                      'div',
                      { className: 'wfo-log-row', key: `${entry.time}-${index}` },
                      h('span', { className: 'wfo-log-time' }, formatTime(entry.time)),
                      h('span', { className: `wfo-log-level ${entry.level ?? 'info'}` }, (entry.level ?? 'info').toUpperCase()),
                      entry.nodeTitle
                        ? h('span', { className: 'wfo-log-node', title: entry.nodeTitle }, entry.nodeTitle)
                        : null,
                      h('span', { className: 'wfo-log-msg' }, pickText(entry, 'message') ?? ''),
                    ),
                  ),
            ),
          )
        }

        /**
         * Persistent warning about periodic workflows: they auto-start and burn
         * tokens without anyone pressing Run, so this cannot be a transient toast.
         */
        const renderPeriodicBanner = () => {
          if (periodicInfo.count <= 0) return null
          const names = periodicInfo.names
          const shown = names.slice(0, 5).join(uiIsChinese() ? '、' : ', ')
          const more = periodicInfo.count > 5 ? t('，共 {count} 个', { count: periodicInfo.count }) : ''
          const parts = [
            t('当前有 {count} 个周期性触发的工作流会自动启动并消耗 token：{names}。', {
              count: periodicInfo.count,
              names: `${shown}${more}`,
            }),
          ]
          if (Number.isFinite(periodicInfo.nextAt)) {
            parts.push(t('下一次自动触发（计划时间）：{time}。', { time: formatDateTimeText(periodicInfo.nextAt) }))
          }
          if (periodicInfo.invalidWorkflows.length > 0) {
            parts.push(t('其中 {count} 个工作流校验未通过，自动触发会失败。', { count: periodicInfo.invalidWorkflows.length }))
          }
          parts.push(t('如不需要周期执行，请在定时节点属性里改成「一次性触发」，或删除该定时节点。'))
          const workflowIds = Array.isArray(periodicInfo.workflowIds) ? periodicInfo.workflowIds : []
          const otherWorkflowId = workflowIds.find((workflowId) => workflowId !== activeWorkflowId)
          const targetWorkflowId = otherWorkflowId ?? workflowIds[0]
          const alreadyHere = otherWorkflowId === undefined && targetWorkflowId !== undefined
          return h(
            'div',
            { className: 'wfo-banner warn' },
            h('span', { className: 'wfo-grow' }, parts.join(uiIsChinese() ? '' : ' ')),
            targetWorkflowId !== undefined
              ? h(
                  'button',
                  {
                    className: 'wfo-btn small',
                    disabled: alreadyHere,
                    onClick: () => {
                      if (!alreadyHere) switchWorkflow(targetWorkflowId)
                    },
                    title: alreadyHere ? t('当前已经在这个周期性工作流里') : t('切换到周期性触发的工作流'),
                  },
                  t('查看'),
                )
              : null,
          )
        }

        const renderToolbar = () => {
          const workflowOptions = workflows.map((workflow) => ({ value: workflow.id, label: workflow.name }))
          return h(
            'div',
            { className: 'wfo-toolbar' },
            h(
              'div',
              { className: 'wfo-brand' },
              h('span', { className: 'wfo-brand-mark' }, h(PanelIcon, { size: 14 })),
              h('span', null, t('工作流编排')),
            ),
            h(
              'select',
              {
                className: 'wfo-select',
                value: activeWorkflowId ?? '',
                onChange: (event) => switchWorkflow(event.target.value),
                title: t('切换工作流'),
              },
              workflowOptions.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
            ),
            h('input', {
              className: 'wfo-input name',
              value: activeWorkflow?.name ?? '',
              placeholder: t('工作流名称'),
              onChange: (event) => updateWorkflow((workflow) => ({ ...workflow, name: event.target.value })),
              title: t('重命名当前工作流'),
            }),
            h('button', { className: 'wfo-btn', onClick: () => void createWorkflow(), title: t('新建工作流') }, t('新建')),
            h('button', { className: 'wfo-btn ghost', onClick: () => void deleteWorkflow(), title: t('删除当前工作流') }, t('删除')),
            h('span', { className: 'wfo-grow' }),
            h(
              'span',
              { className: 'wfo-save-state' },
              saveState === 'saving' ? t('保存中…') : saveState === 'error' ? t('保存失败') : t('已保存'),
            ),
            currentRun !== null && (runIsActive || currentRun.status !== undefined)
              ? statusPill(runIsActive ? 'running' : currentRun.status)
              : null,
            renderTerminatedPill(),
            h(
              'button',
              {
                className: 'wfo-btn primary',
                onClick: () => void startRun(),
                disabled: activeWorkflow === null || runIsActive || (activeWorkflow?.nodes?.length ?? 0) === 0,
                title: t('按当前编排启动工作流'),
              },
              t('执行'),
            ),
            h(
              'button',
              {
                className: 'wfo-btn danger',
                onClick: () => setStopDialogOpen(true),
                disabled: !runIsActive,
                title: t('终止正在运行的工作流'),
              },
              t('终止'),
            ),
            h(
              'button',
              {
                className: 'wfo-btn ghost',
                title: t('重新读取工作流与选项'),
                onClick: () => {
                  void (async () => {
                    try {
                      await loadState()
                      showNotice('info', t('已刷新'))
                    } catch (error) {
                      showNotice('error', t('刷新失败：{error}', { error: error.message }))
                    }
                  })()
                },
              },
              t('刷新'),
            ),
          )
        }

        if (loading) {
          return h(
            'div',
            { className: 'wfo-root' },
            h('div', { className: 'wfo-loading' }, h('span', { className: 'wfo-spinner' }), t('正在加载工作流…')),
          )
        }

        const catalogProblems = Array.isArray(catalogs?.problems) ? catalogs.problems : []
        return h(
          'div',
          { className: 'wfo-root' },
          renderToolbar(),
          renderPeriodicBanner(),
          notice !== null
            ? h(
                'div',
                { className: `wfo-banner ${notice.kind === 'error' ? 'error' : 'info'}` },
                h('span', { className: 'wfo-grow' }, notice.text),
                h('button', { className: 'wfo-btn small ghost', onClick: () => setNotice(null) }, t('关闭')),
              )
            : null,
          activeWorkflow !== null && workspaceInfo.multi
            ? h(
                'div',
                { className: 'wfo-banner warn' },
                h(
                  'span',
                  { className: 'wfo-grow' },
                  t('当前工作流跨 {count} 个工作区：{names}。节点卡片已用不同背景色区分，可在右侧「节点工作区配色」中调整。', {
                    count: workspaceInfo.entries.length,
                    names: workspaceInfo.entries.map((entry) => entry.title).join(uiIsChinese() ? '、' : ', '),
                  }),
                ),
              )
            : null,
          catalogProblems.length > 0 && (catalogs?.workspaces?.length ?? 0) === 0
            ? h(
                'div',
                { className: 'wfo-banner error' },
                h('span', { className: 'wfo-grow' }, t('当前没有可用工作区：请先在 DSH 左侧栏添加一个工作区，工作流任务才会出现在任务列表中。')),
              )
            : null,
          h(
            'div',
            { className: 'wfo-main' },
            renderPalette(),
            h('div', { className: 'wfo-center' }, renderCanvas(), renderLog()),
            renderInspector(),
          ),
          stopDialogOpen
            ? h(
                'div',
                { className: 'wfo-modal-mask', onClick: () => setStopDialogOpen(false) },
                h(
                  'div',
                  { className: 'wfo-modal', onClick: (event) => event.stopPropagation() },
                  h('h3', null, t('终止工作流')),
                  h('p', null, t('请选择终止方式：')),
                  h(
                    'div',
                    { className: 'wfo-modal-option' },
                    h(
                      'button',
                      { className: 'wfo-modal-btn', onClick: () => void stopRun(false) },
                      h('b', null, t('仅停止工作流')),
                      h('span', null, t('正在运行的任务继续执行完成，后续节点不再启动。')),
                    ),
                    h(
                      'button',
                      { className: 'wfo-modal-btn', onClick: () => void stopRun(true) },
                      h('b', null, t('停止工作流并终止正在运行的任务')),
                      h('span', null, t('同时停止当前正在运行的任务会话（相当于在工作区里点停止）。')),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'wfo-modal-foot' },
                    h('button', { className: 'wfo-btn', onClick: () => setStopDialogOpen(false) }, t('取消')),
                  ),
                ),
              )
            : null,
        )
      }
    }

    // ---------------------------------------------------------------------
    // plugin entry
    // ---------------------------------------------------------------------
    /**
     * Sidebar entry icon with the periodic-workflow badge.
     *
     * The sidebar renders this component inside the panel-list glyph and passes
     * only `size` / `active`; there is no badge API on the slot itself, so the
     * yellow count is drawn by this wrapper (absolutely positioned over the
     * icon). It polls the lightweight `/api/periodic` route so the count stays
     * fresh even while the panel is closed.
     */
    function createSidebarEntry() {
      function SidebarEntryIcon(props) {
        const size = typeof props?.size === 'number' ? props.size : 18
        const [count, setCount] = useState(0)
        useEffect(() => {
          let disposed = false
          const refresh = async () => {
            try {
              const value = await call('GET', 'periodic')
              if (!disposed) setCount(Number(value?.count) || 0)
            } catch {
              /* the badge is best effort; a failed poll keeps the last count */
            }
          }
          void refresh()
          const timer = setInterval(() => {
            void refresh()
          }, 20000)
          return () => {
            disposed = true
            clearInterval(timer)
          }
        }, [])
        const label = t('{count} 个周期性触发的工作流会自动启动并消耗 token', { count })
        return h(
          'span',
          { className: 'wfo-sidebar-entry' },
          h(PanelIcon, { size }),
          count > 0
            ? h(
                'span',
                { className: 'wfo-sidebar-badge', title: label, 'aria-label': label },
                count > 99 ? '99+' : String(count),
              )
            : null,
        )
      }
      return SidebarEntryIcon
    }

    const inject = ['slots', 'locale']

    function apply(ctx) {
      // Bind the panel copy to the Client locale service and register the
      // panel namespace in both baseline languages.
      localeService = ctx.locale
      translate = ctx.locale.bind(I18N_NS)
      ctx.effect(() => {
        const disposeZh = ctx.locale.register(I18N_NS, 'zh', ZH_TEXT)
        const disposeEn = ctx.locale.register(I18N_NS, 'en', EN_TEXT)
        return () => {
          disposeEn()
          disposeZh()
        }
      }, 'workflow-orchestrator: locale')

      let disposeStyle = () => {}
      if (document.getElementById(STYLE_ID) === null) {
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
        disposeStyle = () => style.remove()
      }

      const Panel = createPanel(ctx)
      const SidebarEntry = createSidebarEntry()
      ctx.effect(() => {
        const disposeMain = ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_KEY }, Panel),
        )
        const disposePanel = ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_KEY,
              order: 40,
              label: () => t('工作流编排'),
            },
            SidebarEntry,
          ),
        )
        return () => {
          try {
            disposeMain?.()
          } catch {
            /* declaration already gone */
          }
          try {
            disposePanel?.()
          } catch {
            /* declaration already gone */
          }
          disposeStyle()
        }
      }, 'workflow-orchestrator: slots')
    }

    return { name: 'dsh-workflow-orchestrator', inject, apply }
  },
})
