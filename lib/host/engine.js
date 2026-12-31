/**
 * The workflow execution engine.
 *
 * Semantics
 * ---------
 * A workflow is a directed acyclic graph of *task* nodes and *parallel
 * gateways*. A task node owns one real DSH session (one "task" in the
 * workspace) and starts when every incoming edge has settled:
 *
 *   - all predecessors completed  -> the task starts;
 *   - any predecessor did not complete (failed / cancelled / skipped)
 *                                 -> the task is skipped, which keeps cascading
 *                                    down the failing branch only;
 *   - unconnected nodes have no predecessors and therefore start together.
 *
 * A parallel gateway starts no session. It joins every incoming branch: it is
 * activated only after all of them completed, and then its outgoing branches
 * become ready. This is the only gateway kind the UI offers.
 *
 * Two control nodes can end a run early:
 *
 *   - judge:     owns one task session and evaluates its upstream output;
 *   - terminate: owns no session; reaching it terminates the run.
 *
 * Three more control nodes shape *when* a run executes without owning a prompt:
 *
 *   - timer:   waits for its configured instant (or, as the workflow's entry
 *              node, is what the host scheduler auto-starts the whole workflow
 *              for) and then releases its successors;
 *   - action:  performs one OS/network side effect (auto shutdown, open a URL,
 *              run a command, send an HTTP request …) and then completes;
 *   - wait:    polls external DSH tasks until every selected task is really
 *              finished (idle agent, no joinable subagent work, no pending
 *              user question, stable session sequence) and then releases its
 *              successors, or fails when one of them failed.
 *
 * Early termination stops scheduling new nodes, marks every node that never
 * started as `skipped` with a termination reason, and closes the run as
 * `completed` unless a real failure had already happened. In-flight tasks keep
 * running by default; a node can opt into cancelling them instead.
 *
 * A run may also start at one node ("run from this node"): only that node and
 * its downstream descendants execute; every other node is settled as `not-run`
 * up front, is never waited for, and does not count as a failure.
 *
 * A task node is complete only when its session is quiescent: the turn that
 * produced the final answer is closed, the agent is idle, no background
 * subagent work can still join, and the session is not waiting on a human
 * answer (see `waitForTurn`). A preliminary reply that launches background
 * subagents and closes its turn is therefore not treated as the task's final
 * answer, and neither is a turn that closes while an `ask_user_question`
 * call is still pending: the node enters a "waiting for user" sub-state, the
 * machine-side timeouts stay suspended, and the user's later reply opens a
 * new turn whose outcome becomes the task's result.
 *
 * When a run starts, independent branches execute concurrently (bounded by
 * MAX_CONCURRENT_TASKS). A failure stops scheduling on the failing branch but
 * lets unrelated running branches finish. Stopping a run has two modes:
 *
 *   - "detach":      no new node starts; already running task sessions keep
 *                    running to completion (the run is reported cancelled);
 *   - "cancel-tasks": additionally cancel every running task's session.
 */
import { randomUUID } from 'node:crypto'
import { newId, truncate, errorMessage, cloneJson } from './util.js'
import { b, errorText, textPair, bilingualError, joinTexts, isBilingualText } from './text.js'
import {
  describeTimerText,
  formatDateTime,
  nextOccurrence,
  timerIsPeriodic,
  timerValidationIssues,
} from './recurrence.js'
import { actionValidationIssues, describeActionText, executeActionReal } from './actions.js'

const MAX_LOG_LINES = 800
const MAX_CONCURRENT_TASKS = 8
const NODE_TIMEOUT_MS = 6 * 60 * 60 * 1000
const START_GRACE_MS = 8_000
const MAX_CONTEXT_OUTPUT_CHARS = 30_000
const MAX_WAITING_QUESTIONS = 10
const MAX_WAITING_QUESTION_CHARS = 500
const VERDICT_TOKEN = 'WOF_DECISION'
const VERDICT_CONTRACT = `\n\n---\n【判定输出要求】\n完成评估后，最后单独一行只输出 ${VERDICT_TOKEN}: CONTINUE（继续）或 ${VERDICT_TOKEN}: STOP（不再继续），不要输出其他内容。\n`
const TERMINATED_SKIP_REASON = b('工作流已提前终止', 'the workflow ended early')
/** How often the host looks for due timer triggers. */
const SCHEDULER_INTERVAL_MS = 10_000
/** How often a wait node polls the tasks it waits for. */
const WAIT_NODE_POLL_MS = 10_000
/** How often a running workflow re-reads the store so live edits are noticed. */
const LIVE_GRAPH_REFRESH_MS = 1_000
/** A wait node gives up after this long, so a stuck task cannot pin a run forever. */
const WAIT_NODE_TIMEOUT_MS = 12 * 60 * 60 * 1000
/** A one-shot timer still fires when its instant was missed by at most this much. */
const ONE_SHOT_GRACE_MS = 10 * 60 * 1000
/** Long timer waits are re-evaluated in chunks so system clock changes apply. */
const TIMER_WAIT_CHUNK_MS = 60 * 60 * 1000
/** How many wait candidates the panel receives. */
const MAX_WAIT_CANDIDATES = 100

/** Bilingual user-facing label for a node kind. */
function nodeKind(node) {
  if (node?.type === 'judge') return b('判断节点', 'Judge node')
  if (node?.type === 'terminate') return b('终止节点', 'Terminate node')
  if (node?.type === 'parallel') return b('并行网关', 'Parallel gateway')
  if (node?.type === 'timer') return b('定时节点', 'Timer node')
  if (node?.type === 'action') return b('动作节点', 'Action node')
  if (node?.type === 'wait') return b('等待任务完成节点', 'Wait node')
  return b('任务', 'Task')
}

/** Parse the last `WOF_DECISION: CONTINUE|STOP` verdict from model output. */
export function parseJudgeDecision(output) {
  if (typeof output !== 'string') return undefined
  let decision
  for (const match of output.matchAll(/WOF_DECISION\s*[:：]\s*(CONTINUE|STOP)\b/gi)) {
    decision = match[1].toUpperCase()
  }
  return decision
}

/** Build the adjacency maps of one workflow definition. */
export function buildGraph(workflow) {
  const nodeById = new Map()
  const predecessors = new Map()
  const successors = new Map()
  for (const node of workflow.nodes ?? []) {
    nodeById.set(node.id, node)
    predecessors.set(node.id, [])
    successors.set(node.id, [])
  }
  for (const edge of workflow.edges ?? []) {
    if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) continue
    successors.get(edge.from).push(edge.to)
    predecessors.get(edge.to).push(edge.from)
  }
  return { nodeById, predecessors, successors }
}

/** Every node reachable from `startNodeId` through outgoing edges, including itself. */
export function executionScope(workflow, startNodeId) {
  const graph = buildGraph(workflow)
  const scope = new Set()
  if (!graph.nodeById.has(startNodeId)) return scope
  scope.add(startNodeId)
  const queue = [startNodeId]
  while (queue.length > 0) {
    const id = queue.shift()
    for (const next of graph.successors.get(id) ?? []) {
      if (scope.has(next)) continue
      scope.add(next)
      queue.push(next)
    }
  }
  return scope
}

/**
 * Entry timer nodes: the timers the host scheduler may start the whole
 * workflow for. A timer deeper in the graph never starts a run by itself; it
 * only delays an already running one.
 * @param {object} workflow - workflow definition.
 * @returns {object[]} timer nodes with no incoming edges, in document order.
 */
export function rootTimerNodes(workflow) {
  const graph = buildGraph(workflow)
  return (workflow?.nodes ?? []).filter(
    (node) => node.type === 'timer' && (graph.predecessors.get(node.id) ?? []).length === 0,
  )
}

/**
 * Ask the optional host subagent service whether one agent's child work was
 * joined. Supports both the documented legacy `waitForChildren` name (returns
 * "child work still pending") and the current host's `waitForTreeWork` (which
 * awaits the join and returns "something was joined; re-check the root").
 * Either way a true result means the caller must re-check the session instead
 * of treating it as quiescent. A missing or throwing service degrades to
 * "nothing joined" and is reported so the caller can log once.
 * @param {object | undefined} service - `subagents` host service, when mounted.
 * @param {object | undefined} agent - exact live agent.
 * @returns {Promise<{ joinedWork: boolean, degraded?: string }>} join state.
 */
async function checkChildWork(service, agent) {
  if (service === null || service === undefined || agent === undefined) {
    return { joinedWork: false, degraded: b('subagents 服务不可用', 'the subagents service is unavailable') }
  }
  const fn =
    typeof service.waitForChildren === 'function'
      ? service.waitForChildren
      : typeof service.waitForTreeWork === 'function'
        ? service.waitForTreeWork
        : undefined
  if (fn === undefined) {
    return {
      joinedWork: false,
      degraded: b('waitForChildren / waitForTreeWork 缺失', 'waitForChildren / waitForTreeWork is missing'),
    }
  }
  try {
    return { joinedWork: Boolean(await fn.call(service, agent)) }
  } catch (error) {
    return { joinedWork: false, degraded: errorText(error) }
  }
}

/** Resolve one optional service without letting a broken getter break the caller. */
function optionalService(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

/** Read one live session without letting a broken store break the caller. */
function liveSession(ctx, sessionId) {
  try {
    return ctx?.sessions?.get?.(sessionId)
  } catch {
    return undefined
  }
}

/** Read one live agent without letting a broken registry break the caller. */
function liveAgent(ctx, sessionId) {
  try {
    return ctx?.agents?.get?.(sessionId)
  } catch {
    return undefined
  }
}

/**
 * Validate one workflow before a run exists; returns bilingual problems.
 *
 * The pairs are pre-interpolated, so `issue.zh` is exactly the text the panel
 * has always shown while `issue.en` carries the same statement in English.
 * @param {object} workflow - workflow definition.
 * @param {{ startNodeId?: string, now?: number, allowPastOnce?: boolean, allowPastOnceNodeIds?: Set<string> }} [options] - validation options.
 * @returns {Array<{ zh: string, en: string }>} problems in authoring order.
 */
export function workflowIssues(workflow, options = {}) {
  const problems = []
  if (!Array.isArray(workflow?.nodes) || workflow.nodes.length === 0) {
    problems.push(b('至少需要一个节点', 'at least one node is required'))
    return problems
  }
  const graph = buildGraph(workflow)
  const requestedStartNodeId = options?.startNodeId
  const startNodeId =
    typeof requestedStartNodeId === 'string' && requestedStartNodeId !== '' ? requestedStartNodeId : undefined
  if (startNodeId !== undefined && !graph.nodeById.has(startNodeId)) {
    problems.push(b(`起始节点不存在：${startNodeId}`, `Start node not found: ${startNodeId}`))
    return problems
  }
  // A "run from this node" run only validates and executes the reachable subgraph.
  const scope = startNodeId === undefined ? undefined : executionScope(workflow, startNodeId)
  const inScope = (nodeId) => scope === undefined || scope.has(nodeId)
  const now = typeof options?.now === 'number' ? options.now : Date.now()
  const allowPastOnce = options?.allowPastOnce === true
  const allowPastOnceNodeIds = options?.allowPastOnceNodeIds
  for (const node of workflow.nodes) {
    if (!inScope(node.id)) continue
    const kind = nodeKind(node)
    const allowPastOnceHere = allowPastOnce || (allowPastOnceNodeIds instanceof Set && allowPastOnceNodeIds.has(node.id))
    const predecessors = (graph.predecessors.get(node.id) ?? []).filter((id) => inScope(id))
    const hasInput = startNodeId === node.id || predecessors.length > 0
    const hasOutput = (graph.successors.get(node.id) ?? []).some((id) => inScope(id))
    if (node.type === 'parallel') {
      if (!hasInput) {
        problems.push(b(`并行网关「${node.title}」缺少输入连线`, `Parallel gateway "${node.title}" has no incoming connection`))
      }
      if (!hasOutput) {
        problems.push(b(`并行网关「${node.title}」缺少输出连线`, `Parallel gateway "${node.title}" has no outgoing connection`))
      }
    } else if (node.type === 'terminate') {
      if (!hasInput) {
        problems.push(b(`终止节点「${node.title}」缺少输入连线`, `Terminate node "${node.title}" has no incoming connection`))
      }
      if ((graph.successors.get(node.id) ?? []).length > 0) {
        problems.push(
          b(`终止节点「${node.title}」不应有输出连线`, `Terminate node "${node.title}" must not have outgoing connections`),
        )
      }
    } else if (node.type === 'timer') {
      for (const problem of timerValidationIssues(node.timer, now, { allowPastOnce: allowPastOnceHere })) {
        problems.push(b(`定时节点「${node.title}」${problem.zh}`, `Timer node "${node.title}": ${problem.en}`))
      }
      if (!hasOutput) {
        problems.push(b(`定时节点「${node.title}」缺少输出连线`, `Timer node "${node.title}" has no outgoing connection`))
      }
    } else if (node.type === 'wait') {
      if (!Array.isArray(node.wait?.targets) || node.wait.targets.length === 0) {
        problems.push(
          b(
            `等待任务完成节点「${node.title}」还没有选择要等待的任务`,
            `Wait node "${node.title}" has no tasks selected to wait for`,
          ),
        )
      }
      if (!hasOutput) {
        problems.push(b(`等待任务完成节点「${node.title}」缺少输出连线`, `Wait node "${node.title}" has no outgoing connection`))
      }
    } else if (node.type === 'action') {
      for (const problem of actionValidationIssues(node.action)) {
        problems.push(b(`动作节点「${node.title}」${problem.zh}`, `Action node "${node.title}": ${problem.en}`))
      }
    } else if (node.type === 'judge') {
      if (typeof node.task?.prompt !== 'string' || node.task.prompt.trim() === '') {
        problems.push(b(`判断节点「${node.title}」还没有填写提示词`, `Judge node "${node.title}" has no prompt yet`))
      }
      if ((node.task?.contextMode ?? 'full') === 'none') {
        problems.push(
          b(
            `判断节点「${node.title}」的上游上下文不能选择「完全不传」`,
            `Judge node "${node.title}" cannot use "no upstream context"`,
          ),
        )
      }
      if (!hasInput) {
        problems.push(b(`判断节点「${node.title}」缺少输入连线`, `Judge node "${node.title}" has no incoming connection`))
      } else if (
        node.id !== startNodeId &&
        !upstreamTaskNodes(workflow, node.id).some((upstream) => inScope(upstream.id))
      ) {
        problems.push(
          b(
            `判断节点「${node.title}」的上游没有可评估的任务`,
            `Judge node "${node.title}" has no upstream task to evaluate`,
          ),
        )
      }
    } else if (typeof node.task?.prompt !== 'string' || node.task.prompt.trim() === '') {
      problems.push(b(`任务「${node.title}」还没有填写提示词`, `Task "${node.title}" has no prompt yet`))
    }
  }
  // Kahn topological pass over the in-scope subgraph: a leftover node means a cycle.
  const indegree = new Map()
  for (const node of workflow.nodes) {
    if (!inScope(node.id)) continue
    let degree = 0
    for (const previous of graph.predecessors.get(node.id) ?? []) if (inScope(previous)) degree += 1
    indegree.set(node.id, degree)
  }
  const queue = []
  for (const [id, degree] of indegree) if (degree === 0) queue.push(id)
  let visited = 0
  while (queue.length > 0) {
    const id = queue.shift()
    visited += 1
    for (const next of graph.successors.get(id) ?? []) {
      if (!inScope(next)) continue
      const degree = (indegree.get(next) ?? 1) - 1
      indegree.set(next, degree)
      if (degree === 0) queue.push(next)
    }
  }
  if (visited !== indegree.size) {
    problems.push(b('工作流中存在环路，无法执行', 'the workflow contains a cycle and cannot run'))
  }
  return problems
}

/** Validate one workflow before a run exists; returns the Chinese problems. */
export function validateWorkflow(workflow, options = {}) {
  return workflowIssues(workflow, options).map((issue) => issue.zh)
}

/** Node kinds that shape execution without contributing prompt context. */
const TRANSPARENT_CONTROL_TYPES = new Set(['parallel', 'judge', 'terminate', 'timer', 'action', 'wait'])

/** Nearest task ancestors, walking backwards through gateways and control nodes. */
export function upstreamTaskNodes(workflow, nodeId) {
  const graph = buildGraph(workflow)
  const found = new Set()
  const visitedControls = new Set()
  const visit = (id) => {
    for (const previous of graph.predecessors.get(id) ?? []) {
      const node = graph.nodeById.get(previous)
      if (node === undefined) continue
      if (TRANSPARENT_CONTROL_TYPES.has(node.type)) {
        if (visitedControls.has(node.id)) continue
        visitedControls.add(node.id)
        visit(node.id)
      } else {
        found.add(node.id)
      }
    }
  }
  visit(nodeId)
  return (workflow.nodes ?? []).filter((node) => found.has(node.id))
}

/** Compose the prompt a task session receives from its own prompt + upstream context. */
export function composePrompt(node, upstreamStates, mode) {
  const own = typeof node.task?.prompt === 'string' ? node.task.prompt.trim() : ''
  const contextMode = mode ?? node.task?.contextMode ?? 'full'
  if (contextMode === 'none' || upstreamStates.length === 0) return own
  const blocks = []
  for (const { node: upstreamNode, state } of upstreamStates) {
    const output = typeof state?.output === 'string' ? state.output : ''
    if (output.trim() === '') continue
    const sessionTag = state?.sessionId ? `（会话 ${state.sessionId}）` : ''
    if (contextMode === 'summary') {
      blocks.push(`- 任务「${upstreamNode.title}」已完成${sessionTag}。摘要：${truncate(output.trim(), 800)}`)
    } else {
      blocks.push(
        `### 任务「${upstreamNode.title}」${sessionTag}\n${truncate(output.trim(), MAX_CONTEXT_OUTPUT_CHARS)}`,
      )
    }
  }
  if (blocks.length === 0) return own
  const heading = contextMode === 'summary' ? '【上游任务会话摘要】' : '【上游任务输出】'
  return `${own}\n\n---\n${heading}\n${blocks.join('\n\n')}\n---\n`
}

/** Extract the final assistant text from a live session's derived history. */
export function lastAssistantText(session) {
  try {
    const messages = session.deriveMessages()
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]
      if (message?.role !== 'assistant' || !Array.isArray(message.content)) continue
      const parts = []
      for (const block of message.content) {
        if (block?.type === 'text' && typeof block.text === 'string' && block.text !== '') parts.push(block.text)
      }
      if (parts.length > 0) return parts.join('\n')
    }
  } catch {
    /* a session mid-replacement may fail to derive; treat as no output */
  }
  return ''
}

/** Whether any turn closed after `startSeq`, without deriving messages. */
function hasClosedTurn(session, startSeq) {
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return false
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq !== 'number' || event.seq <= startSeq) break
    if (event.type === 'turn/end') return true
  }
  return false
}

/** Normalize one model-supplied question into the bounded waiting payload. */
function summarizeQuestion(question) {
  const result = {
    id: typeof question?.id === 'string' ? question.id : '',
    question: truncate(typeof question?.question === 'string' ? question.question : '', MAX_WAITING_QUESTION_CHARS),
  }
  if (typeof question?.header === 'string' && question.header !== '') result.header = truncate(question.header, 80)
  const options = Array.isArray(question?.options)
    ? question.options
        .map((option) => (typeof option?.label === 'string' ? option.label : ''))
        .filter((label) => label !== '')
    : []
  if (options.length > 0) result.options = options.slice(0, 8)
  if (question?.multi_select === true) result.multiSelect = true
  return result
}

/** Parse the question batch of one `ask_user_question` call's arguments. */
function parseAskQuestions(argumentsText) {
  let parsed
  try {
    parsed = JSON.parse(typeof argumentsText === 'string' ? argumentsText : '')
  } catch {
    return []
  }
  const questions = Array.isArray(parsed?.questions) ? parsed.questions : []
  return questions.slice(0, MAX_WAITING_QUESTIONS).map(summarizeQuestion)
}

/**
 * Active rows of the host `userQuestions` session projection, when the
 * optional `sessionProjections` service and the projection are available.
 */
function projectedUserQuestions(projections, session) {
  try {
    let value
    if (typeof projections?.getProjections === 'function') {
      // DSH 0.3+ exposes projections through getProjections(); older hosts
      // offered the stateOf(session, key) shortcut.
      value = projections.getProjections(session, ['userQuestions'])?.values?.userQuestions
    } else if (typeof projections?.stateOf === 'function') {
      value = projections.stateOf(session, 'userQuestions')
    }
    const active = value?.questions?.active
    if (!Array.isArray(active)) return []
    return active
      .filter((row) => row !== null && typeof row === 'object' && typeof row.callId === 'string' && Array.isArray(row.questions))
      .slice(0, MAX_WAITING_QUESTIONS)
      .map((row) => ({
        callId: row.callId,
        state: row.state === 'continued' ? 'continued' : 'open',
        questions: row.questions.slice(0, MAX_WAITING_QUESTIONS).map(summarizeQuestion),
      }))
  } catch {
    return []
  }
}

/**
 * One backward pass over the session log tail after `startSeq`: whether a
 * turn closed, whether any `ask_user_question` call ever happened, and which
 * of those calls are still waiting for their tool result (the foreground
 * wait of a blocking or timed question).
 */
function scanTaskEvents(session, startSeq) {
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return { hasClosedTurn: false, sawAskCall: false, openAskCalls: new Map() }
  }
  let ended = false
  let sawAskCall = false
  const settled = new Set()
  const openAskCalls = new Map()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq !== 'number' || event.seq <= startSeq) break
    if (event.type === 'turn/end') ended = true
    if (event.type === 'tool/result') {
      const callId = event.data?.message?.toolCallId ?? event.data?.message?.source?.callId
      if (typeof callId === 'string') settled.add(callId)
    } else if (event.type === 'tool/ptc-dispatch' && event.data?.name === 'ask_user_question') {
      if (typeof event.data.rootCallId === 'string') settled.add(event.data.rootCallId)
    } else if (event.type === 'tool/call' && event.data?.name === 'ask_user_question') {
      sawAskCall = true
      const callId = event.data.callId
      if (typeof callId === 'string' && !settled.has(callId) && !openAskCalls.has(callId)) {
        openAskCalls.set(callId, parseAskQuestions(event.data.arguments))
      }
    }
  }
  return { hasClosedTurn: ended, sawAskCall, openAskCalls }
}

/**
 * Questions a task session is currently waiting on, if any.
 *
 * Two independent signals cover both host ask modes:
 *
 *  1. an `ask_user_question` call after `startSeq` without its tool result —
 *     the foreground wait, blocking (legacy) or timed;
 *  2. the host `userQuestions` session projection, which keeps timed
 *     questions answerable after their foreground wait expired.
 */
export function pendingUserQuestions(session, startSeq, projections) {
  return combineWaiting(scanTaskEvents(session, startSeq), projections, session)
}

/** Merge the scan's open ask calls with the projection's answerable rows. */
function combineWaiting(scan, projections, session) {
  const waiting = []
  for (const [callId, questions] of scan.openAskCalls) {
    waiting.push({ callId, state: 'open', questions })
  }
  for (const row of projectedUserQuestions(projections, session)) {
    if (scan.openAskCalls.has(row.callId)) continue
    waiting.push(row)
  }
  return waiting.slice(0, MAX_WAITING_QUESTIONS)
}

/**
 * Whether a turn started after `startSeq` has not closed yet. Used by the wait
 * node so a session closing mid-turn is never treated as completed.
 * @param {object} session - live session.
 * @param {number} startSeq - exclusive lower event bound.
 * @returns {boolean} true when the newest relevant turn boundary is a start.
 */
function hasOpenTurn(session, startSeq) {
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return false
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq !== 'number' || event.seq <= startSeq) break
    if (event.type === 'turn/end') return false
    if (event.type === 'turn/start') return true
  }
  return false
}

/**
 * The reason kind of the last closed turn after `startSeq`, without deriving
 * messages. Cheap enough for the wait node's per-poll bookkeeping.
 * @param {object} session - live session.
 * @param {number} startSeq - exclusive lower event bound.
 * @returns {string | undefined} `turn/end` reason kind, or undefined.
 */
function lastTurnEndKind(session, startSeq) {
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return undefined
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq !== 'number' || event.seq <= startSeq) break
    if (event.type === 'turn/end') return event.data?.reason?.kind ?? 'unknown'
  }
  return undefined
}

/** Read the last closed turn after `startSeq`, with its reason and final output. */
export function readTurnOutcome(session, startSeq) {
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return undefined
  }
  let endEvent
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq !== 'number' || event.seq <= startSeq) break
    if (event.type === 'turn/end') {
      endEvent = event
      break
    }
  }
  if (endEvent === undefined) return undefined
  const reason = endEvent.data?.reason ?? { kind: 'unknown' }
  let message = ''
  let messageEn = ''
  if (reason.kind === 'error') {
    const failure = reason.error
    message = typeof failure?.message === 'string' ? failure.message : JSON.stringify(failure ?? {})
    if (typeof failure?.code === 'string' && failure.code !== 'UNKNOWN') message = `${failure.code}: ${message}`
    messageEn = message
  } else if (reason.kind === 'aborted') {
    message = `已中止（${reason.reason?.kind ?? 'unknown'}）`
    messageEn = `Aborted (${reason.reason?.kind ?? 'unknown'})`
  } else if (reason.kind === 'blocked') {
    message = '该轮被拦截（会话已归档或未通过准入）'
    messageEn = 'The turn was blocked (the session is archived or failed admission)'
  } else if (reason.kind !== 'completed') {
    message = `轮次结束原因：${reason.kind}`
    messageEn = `The turn ended with: ${reason.kind}`
  }
  return { reasonKind: reason.kind, message, messageEn, output: lastAssistantText(session) }
}

/** The size-capped public view of one run. */
function publicRun(run, logLimit = MAX_LOG_LINES) {
  const copy = cloneJson({ ...run, log: (run.log ?? []).slice(-logLimit) })
  copy.active = run.status === 'running'
  return copy
}

/** The mutable per-node record one run keeps for the panel and its history. */
function newNodeState(node) {
  return {
    id: node.id,
    title: node.title,
    type: node.type,
    status: 'pending',
    sessionId: null,
    startedAt: null,
    endedAt: null,
    error: null,
    errorEn: null,
    output: null,
    summary: null,
    decision: null,
    waitingForUser: null,
  }
}

/**
 * The execution-relevant signature of one node. Canvas coordinates are
 * excluded on purpose: dragging a card around is not a change of behavior, so a
 * drag never produces an "edit applied" line during a run.
 * @param {object} node - one node of a workflow definition.
 * @returns {string} stable JSON signature.
 */
function nodeSignature(node) {
  return JSON.stringify([
    node?.type ?? null,
    node?.title ?? null,
    node?.task ?? null,
    node?.control ?? null,
    node?.timer ?? null,
    node?.action ?? null,
    node?.wait ?? null,
  ])
}

/** The set of `from->to` connections of one definition. */
function edgeKeys(workflow) {
  const keys = new Set()
  for (const edge of workflow?.edges ?? []) {
    if (typeof edge?.from !== 'string' || typeof edge?.to !== 'string') continue
    keys.add(`${edge.from}->${edge.to}`)
  }
  return keys
}

/**
 * What changed between two definitions of the same workflow at the level that
 * affects execution: added / removed / changed nodes, rewired connections and
 * the workflow name.
 * @param {object} previous - definition currently driving the run.
 * @param {object} next - definition just read from the store.
 * @returns {{ added: object[], removed: object[], changed: object[], edgesChanged: boolean, nameChanged: boolean, changedAnything: boolean }} diff.
 */
function workflowDiff(previous, next) {
  const before = new Map((previous?.nodes ?? []).map((node) => [node.id, node]))
  const after = new Map((next?.nodes ?? []).map((node) => [node.id, node]))
  const added = []
  const removed = []
  const changed = []
  for (const [id, node] of after) {
    const old = before.get(id)
    if (old === undefined) added.push(node)
    else if (nodeSignature(old) !== nodeSignature(node)) changed.push({ previous: old, node })
  }
  for (const [id, node] of before) if (!after.has(id)) removed.push(node)
  const beforeEdges = edgeKeys(previous)
  const afterEdges = edgeKeys(next)
  let edgesChanged = beforeEdges.size !== afterEdges.size
  if (!edgesChanged) {
    for (const key of beforeEdges) {
      if (!afterEdges.has(key)) {
        edgesChanged = true
        break
      }
    }
  }
  return {
    added,
    removed,
    changed,
    edgesChanged,
    nameChanged: (previous?.name ?? '') !== (next?.name ?? ''),
    changedAnything: added.length > 0 || removed.length > 0 || changed.length > 0 || edgesChanged,
  }
}

/** `「A」「B」等 4 个` / `"A", "B" and 2 more` — bounded node titles for one log line. */
function describeNodes(nodes, limit = 3) {
  if (!Array.isArray(nodes) || nodes.length === 0) return b('', '')
  const titles = nodes.slice(0, limit).map((node) => `「${node?.title ?? node?.id ?? '节点'}」`)
  const english = nodes.slice(0, limit).map((node) => `"${node?.title ?? node?.id ?? 'node'}"`)
  const rest = nodes.length - titles.length
  if (rest <= 0) return b(titles.join(''), english.join(', '))
  return b(`${titles.join('')}等 ${nodes.length} 个`, `${english.join(', ')} and ${rest} more`)
}

/** Create one engine owned by the plugin fiber. */
export class WorkflowEngine {
  constructor(ctx, store, catalogs, options = {}) {
    this.ctx = ctx
    this.store = store
    this.catalogs = catalogs
    /** Test seam: replace the real DSH task executor. */
    this.executeTask = typeof options.executeTask === 'function' ? options.executeTask : (args) => this.executeTaskReal(args)
    /** Test seam: replace the real action executor (never shut down the test host). */
    this.executeAction = typeof options.executeAction === 'function' ? options.executeAction : (args) => executeActionReal(args)
    /** Test seam: injected clock, defaults to the system clock. */
    this.now = typeof options.now === 'function' ? options.now : () => Date.now()
    /** Wait-node poll interval; tests shorten it. */
    this.waitPollMs = Number.isFinite(options.waitPollMs) && options.waitPollMs > 0 ? options.waitPollMs : WAIT_NODE_POLL_MS
    /**
     * How often a running workflow probes the store for live edits (`0`
     * disables the probe; scheduling boundaries still re-read the definition).
     */
    this.liveGraphRefreshMs =
      Number.isFinite(options.liveGraphRefreshMs) && options.liveGraphRefreshMs >= 0
        ? options.liveGraphRefreshMs
        : LIVE_GRAPH_REFRESH_MS
    this.active = new Map()
    this.latestByWorkflow = new Map()
    /** Per-node prompt-admission cancellation, keyed by node id. */
    this.promptSignals = new Map()
    /** Async control-node cancellation callbacks, keyed by run id then node id. */
    this.controlCancels = new Map()
    /** Last trigger instant per `workflowId::nodeId` for periodic timers. */
    this.lastFired = new Map()
    /** Workflow ids with an auto-start in flight. */
    this.startingWorkflows = new Set()
    /** One-shot timers already reported as missed, to avoid repeating the log. */
    this.missedOnceLogged = new Set()
    /** `key@scheduledAt` of due-but-skipped triggers already reported once. */
    this.schedulerSkipLogged = new Set()
    /** Wait nodes that already warned about a degraded subagent service. */
    this.missingSubagentsLogged = new Set()
    this.periodicSummary = { count: 0, onceCount: 0, workflows: [] }
    this.schedulerBase = this.now()
    this.ticking = false
    this.disposed = false
    this.schedulerTimer = null
    if (options.schedulerEnabled !== false) {
      const interval = Number.isFinite(options.schedulerIntervalMs) && options.schedulerIntervalMs > 0
        ? options.schedulerIntervalMs
        : SCHEDULER_INTERVAL_MS
      this.schedulerTimer = setInterval(() => {
        void this.tickSchedules()
      }, interval)
      if (typeof this.schedulerTimer.unref === 'function') this.schedulerTimer.unref()
      void this.tickSchedules()
    }
  }

  /** Every run the panel may show: active ones plus each workflow's latest. */
  snapshotRuns() {
    const merged = new Map()
    for (const stored of this.store.runs()) merged.set(stored.id, stored)
    for (const run of this.latestByWorkflow.values()) merged.set(run.id, publicRun(run))
    for (const run of this.active.values()) merged.set(run.id, publicRun(run))
    return [...merged.values()]
      .sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0))
      .slice(-10)
  }

  /** Lightweight engine status for the toolbar. */
  snapshot() {
    return {
      running: [...this.active.values()].map((run) => ({
        runId: run.id,
        workflowId: run.workflowId,
        workflowName: run.workflowName,
        startedAt: run.startedAt,
        status: run.status,
      })),
      runs: this.snapshotRuns(),
      periodic: this.periodicSummary,
    }
  }

  /** The cached scheduler summary refreshed by every scheduler tick. */
  schedulerSnapshot() {
    return this.periodicSummary
  }

  /** Recompute the scheduler summary without starting anything (panel banner route). */
  async refreshSchedulerSummary() {
    try {
      await this.store.ready()
      this.periodicSummary = this.buildScheduleState(this.now()).summary
    } catch {
      /* keep the previous summary on a transient store failure */
    }
  }

  /**
   * Whether one one-shot timer instant was already consumed by a recorded run.
   *
   * `lastFired` lives in memory; after a host restart it is empty. The durable
   * run history keeps `trigger.scheduledAt`, so a one-shot that already fired
   * just before a restart is not replayed inside the 10-minute catch-up window.
   * @param {string} workflowId - workflow owning the timer.
   * @param {string} nodeId - timer node id.
   * @param {number} scheduledAt - the planned instant.
   * @returns {boolean} true when history proves this instant already ran.
   */
  onceTriggeredInHistory(workflowId, nodeId, scheduledAt) {
    try {
      return this.store.runs().some(
        (run) => {
          if (run?.workflowId !== workflowId) return false
          if (
            run?.trigger?.kind === 'timer' &&
            run.trigger.nodeId === nodeId &&
            run.trigger.scheduledAt === scheduledAt
          ) {
            return true
          }
          // A manually started (or other-timer started) run can consume an
          // entry one-shot by waiting until its instant; keep that durable too.
          return (
            Array.isArray(run?.consumedOnce) &&
            run.consumedOnce.some(
              (entry) => entry?.nodeId === nodeId && entry?.scheduledAt === scheduledAt,
            )
          )
        },
      )
    } catch {
      return false
    }
  }

  /**
   * Record that an entry one-shot fired inside a run. The in-memory `lastFired`
   * table stops the scheduler while this process lives; `run.consumedOnce` is
   * persisted with the run so a restart inside the catch-up window cannot
   * replay the same instant.
   * @param {object} run - active run that fired the timer.
   * @param {object} node - timer node.
   * @param {number} scheduledAt - the planned instant.
   */
  recordTimerFire(run, node, scheduledAt) {
    if (typeof scheduledAt !== 'number' || !Number.isFinite(scheduledAt)) return
    this.lastFired.set(`${run.workflowId}::${node.id}`, scheduledAt)
    // The scheduler-triggered run already carries this instant in `trigger`.
    if (
      run.trigger?.kind === 'timer' &&
      run.trigger.nodeId === node.id &&
      run.trigger.scheduledAt === scheduledAt
    ) {
      return
    }
    const consumed = Array.isArray(run.consumedOnce) ? run.consumedOnce : (run.consumedOnce = [])
    if (!consumed.some((entry) => entry?.nodeId === node.id && entry?.scheduledAt === scheduledAt)) {
      consumed.push({ nodeId: node.id, scheduledAt })
    }
  }

  /**
   * Compute the current timer schedule: which workflows auto-start, when their
   * next trigger is, and which triggers are due right now.
   *
   * Pure read of the store plus the in-memory last-fired table; the scheduler
   * tick performs the mutation (starting runs and recording fired instants).
   * @param {number} now - reference instant, normally the injected clock.
   * @returns {{ summary: object, due: object[] }} schedule state.
   */
  buildScheduleState(now = this.now()) {
    const summary = { count: 0, onceCount: 0, workflows: [], checkedAt: now }
    const due = []
    let workflows = []
    try {
      workflows = typeof this.store?.workflows === 'function' ? this.store.workflows() : []
    } catch {
      workflows = []
    }
    for (const workflow of workflows) {
      let roots
      try {
        roots = rootTimerNodes(workflow)
      } catch {
        continue
      }
      if (roots.length === 0) continue
      // The scheduler accepts a one-shot whose instant just passed, but only
      // for entry timers that are actually inside their catch-up window (and
      // not already consumed by a recorded run).
      const allowPastOnceNodeIds = new Set()
      for (const node of roots) {
        const timer = node.timer ?? {}
        if (timer.mode !== 'once' || !Number.isFinite(timer.at)) continue
        const key = `${workflow.id}::${node.id}`
        const last = this.lastFired.get(key)
        if (Number.isFinite(last) && last >= timer.at) continue
        if (this.onceTriggeredInHistory(workflow.id, node.id, timer.at)) continue
        const late = now - timer.at
        if (late > ONE_SHOT_GRACE_MS || timer.at < this.schedulerBase - ONE_SHOT_GRACE_MS) continue
        allowPastOnceNodeIds.add(node.id)
      }
      let problems = []
      try {
        problems = validateWorkflow(workflow, { now, allowPastOnceNodeIds })
      } catch {
        problems = ['工作流校验异常']
      }
      const valid = problems.length === 0
      let periodicWorkflow = false
      let onceArmed = false
      for (const node of roots) {
        const timer = node.timer ?? {}
        const key = `${workflow.id}::${node.id}`
        const entryBase = {
          workflowId: workflow.id,
          workflowName: workflow.name,
          nodeId: node.id,
          nodeTitle: node.title,
          mode: timer.mode ?? null,
          valid,
          problems: problems.slice(0, 3),
        }
        const last = this.lastFired.get(key)
        if (timerIsPeriodic(timer)) {
          periodicWorkflow = true
          const nextAt = nextOccurrence(timer, Number.isFinite(last) ? last : this.schedulerBase)
          summary.workflows.push({ ...entryBase, periodic: true, nextAt: Number.isFinite(nextAt) ? nextAt : null })
          if (Number.isFinite(nextAt) && nextAt <= now) {
            due.push({ key, workflow, node, mode: timer.mode, scheduledAt: nextAt, periodic: true, missed: false, valid, problems })
          }
          continue
        }
        const at = Number.isFinite(timer.at) ? timer.at : undefined
        if (at === undefined) {
          summary.workflows.push({ ...entryBase, periodic: false, nextAt: null })
          continue
        }
        if ((Number.isFinite(last) && last >= at) || this.onceTriggeredInHistory(workflow.id, node.id, at)) {
          summary.workflows.push({ ...entryBase, periodic: false, nextAt: null, fired: true })
          this.lastFired.set(key, at)
          continue
        }
        const late = now - at
        if (late > ONE_SHOT_GRACE_MS || at < this.schedulerBase - ONE_SHOT_GRACE_MS) {
          summary.workflows.push({ ...entryBase, periodic: false, nextAt: null, missed: true })
          due.push({ key, workflow, node, mode: 'once', scheduledAt: at, periodic: false, missed: true, valid, problems })
          continue
        }
        if (at > now) {
          onceArmed = true
          summary.workflows.push({ ...entryBase, periodic: false, nextAt: at })
          continue
        }
        summary.workflows.push({ ...entryBase, periodic: false, nextAt: at, due: true })
        due.push({ key, workflow, node, mode: 'once', scheduledAt: at, periodic: false, missed: false, valid, problems })
      }
      if (periodicWorkflow) summary.count += 1
      if (onceArmed) summary.onceCount += 1
    }
    summary.workflows = summary.workflows.slice(0, 30)
    return { summary, due }
  }

  /**
   * One scheduler tick: refresh the summary, then start one run per due timer.
   * A workflow already running keeps its single-run invariant; a periodic
   * occurrence that lands in that window is skipped (and recorded) instead of
   * queued, and a one-shot keeps retrying inside its 10-minute grace window.
   */
  async tickSchedules() {
    if (this.disposed || this.ticking) return
    this.ticking = true
    try {
      await this.store.ready()
      if (typeof this.store?.workflows !== 'function') return
      const now = this.now()
      // Bound the once-per-occurrence bookkeeping; it only exists to avoid
      // repeating a log line, so a full reset is harmless.
      if (this.schedulerSkipLogged.size > 600) this.schedulerSkipLogged.clear()
      if (this.missedOnceLogged.size > 600) this.missedOnceLogged.clear()
      const state = this.buildScheduleState(now)
      this.periodicSummary = state.summary
      const startedThisTick = new Set()
      for (const entry of state.due) {
        if (this.disposed) break
        const workflow = entry.workflow
        const key = entry.key
        if (entry.missed) {
          if (!this.missedOnceLogged.has(key)) {
            this.missedOnceLogged.add(key)
            this.ctx.logger?.warn?.(
              `workflow-orchestrator: 定时节点「${entry.node.title}」的一次性触发时间 ${formatDateTime(entry.scheduledAt)} 已错过，未自动触发（可在面板中改到未来时间，或从该定时节点的下游节点开始执行）`,
            )
          }
          this.lastFired.set(key, entry.scheduledAt)
          continue
        }
        if (!entry.valid) {
          // A workflow that cannot pass validation would fail its start every
          // period; advance the schedule and report the problem once instead.
          const marker = `${key}@${entry.scheduledAt}`
          if (!this.schedulerSkipLogged.has(marker)) {
            this.schedulerSkipLogged.add(marker)
            const detail = Array.isArray(entry.problems) && entry.problems.length > 0 ? `：${entry.problems.join('；')}` : ''
            this.ctx.logger?.warn?.(
              `workflow-orchestrator: 定时节点「${entry.node.title}」到点了，但工作流「${workflow.name}」校验未通过，本次未自动触发${detail}`,
            )
          }
          this.lastFired.set(key, entry.periodic ? Math.max(entry.scheduledAt, now) : entry.scheduledAt)
          continue
        }
        const running = this.runningFor(workflow.id) !== undefined || this.startingWorkflows.has(workflow.id)
        if (running) {
          // Another entry timer of this workflow already started a run in this
          // tick: every entry timer fired immediately inside that run, so this
          // one-shot occurrence is consumed too.
          if (!entry.periodic && startedThisTick.has(workflow.id)) {
            this.lastFired.set(key, entry.scheduledAt)
            continue
          }
          const marker = `${key}@${entry.scheduledAt}`
          if (!this.schedulerSkipLogged.has(marker)) {
            this.schedulerSkipLogged.add(marker)
            this.ctx.logger?.warn?.(
              `workflow-orchestrator: 定时节点「${entry.node.title}」到点了，但工作流「${workflow.name}」正在运行，本次触发已跳过`,
            )
          }
          // A periodic timer that was missed several times only catches up
          // once: jump its anchor to "now" so the next tick computes a future
          // instant instead of replaying every missed period.
          if (entry.periodic) this.lastFired.set(key, Math.max(entry.scheduledAt, now))
          continue
        }
        if (entry.periodic) this.lastFired.set(key, Math.max(entry.scheduledAt, now))
        const trigger = {
          kind: 'timer',
          nodeId: entry.node.id,
          nodeTitle: entry.node.title,
          mode: entry.mode,
          scheduledAt: entry.scheduledAt,
        }
        this.startingWorkflows.add(workflow.id)
        startedThisTick.add(workflow.id)
        void this.start(workflow.id, undefined, { trigger })
          .then(() => {
            // A one-shot is consumed only after a successful start; a failed
            // start keeps it retryable inside the catch-up window.
            if (!entry.periodic) this.lastFired.set(key, entry.scheduledAt)
            this.ctx.logger?.info?.(
              `workflow-orchestrator: 定时节点「${entry.node.title}」自动启动工作流「${workflow.name}」`,
            )
          })
          .catch((error) => {
            this.ctx.logger?.warn?.(
              `workflow-orchestrator: 定时启动工作流「${workflow.name}」失败（${
                entry.periodic ? '下个周期重试' : '将在宽限期内重试'
              }）：${errorMessage(error)}`,
            )
          })
          .finally(() => {
            this.startingWorkflows.delete(workflow.id)
          })
      }
    } catch (error) {
      this.ctx.logger?.warn?.(`workflow-orchestrator: 定时调度失败：${errorMessage(error)}`)
    } finally {
      this.ticking = false
    }
  }

  /**
   * Running DSH tasks the wait node may target, for the inspector's checkbox
   * list. Live agents are the source of truth; the plugin's own task sessions
   * contribute their workflow/node titles, and subagent sessions are excluded.
   * @returns {Promise<object[]>} candidate tasks, running ones first.
   */
  async listWaitCandidates() {
    const candidates = new Map()
    const titleService = optionalService(this.ctx, 'sessionTitle')
    // Workflow-owned sessions get a human title from their node.
    const workflowTitles = new Map()
    for (const run of this.active.values()) {
      for (const state of Object.values(run.nodes ?? {})) {
        if (typeof state.sessionId !== 'string' || state.sessionId === '') continue
        if (state.status !== 'running' && state.status !== 'completed') continue
        workflowTitles.set(state.sessionId, `${run.workflowName} / ${state.title}`)
      }
    }
    let agents = []
    try {
      agents = typeof this.ctx?.agents?.list === 'function' ? this.ctx.agents.list() : []
    } catch {
      agents = []
    }
    for (const agent of Array.isArray(agents) ? agents : []) {
      if (agent === null || typeof agent !== 'object' || typeof agent.id !== 'string') continue
      const session = agent.session
      const header = session?.header
      if (header !== null && typeof header === 'object') {
        if (header.origin === 'subagent') continue
        if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) continue
      }
      const sessionId = agent.id
      let title = workflowTitles.get(sessionId)
      if (title === undefined) {
        try {
          const snapshot = titleService?.get?.(session)
          if (typeof snapshot?.title === 'string' && snapshot.title !== '') title = snapshot.title
        } catch {
          /* optional service */
        }
      }
      if (title === undefined) title = sessionId
      const questions = session !== undefined ? pendingUserQuestions(session, -1, optionalService(this.ctx, 'sessionProjections')) : []
      const status = questions.length > 0 ? 'waiting-user' : agent.status === 'running' ? 'running' : 'idle'
      const cwd = typeof header?.cwd === 'string' ? header.cwd : undefined
      candidates.set(sessionId, {
        sessionId,
        title: truncate(String(title), 120),
        status,
        waitingQuestions: questions.length,
        cwd,
      })
    }
    // Fall back to workflow run nodes when the agents registry is unavailable.
    if (candidates.size === 0) {
      for (const run of this.active.values()) {
        for (const state of Object.values(run.nodes ?? {})) {
          if (state.status !== 'running' || typeof state.sessionId !== 'string' || state.sessionId === '') continue
          candidates.set(state.sessionId, {
            sessionId: state.sessionId,
            title: truncate(`${run.workflowName} / ${state.title}`, 120),
            status: 'running',
            waitingQuestions: 0,
            cwd: undefined,
            updatedAt: 0,
          })
        }
      }
    }
    const order = { running: 0, 'waiting-user': 1, idle: 2 }
    return [...candidates.values()]
      .sort((left, right) => (order[left.status] ?? 9) - (order[right.status] ?? 9) || left.title.localeCompare(right.title))
      .slice(0, MAX_WAIT_CANDIDATES)
  }

  /**
   * Cancel every async control node waiting in one run. Timer and wait nodes
   * always abort (they would otherwise pin the run for hours after a stop);
   * an action node only aborts when the cancel-tasks policy is in effect.
   * @param {object} run - active run.
   * @param {'stop-detach'|'stop-cancel'|'terminate-detach'|'terminate-cancel'} reason - lifecycle cause.
   */
  cancelControlWaits(run, reason) {
    const map = this.controlCancels.get(run.id)
    if (map === undefined) return
    for (const [, entry] of [...map]) {
      try {
        entry.cancel(reason)
      } catch (error) {
        this.log(
          run,
          'warn',
          b('取消控制节点等待失败：{error}', 'Failed to cancel the control node wait: {error}'),
          { error: errorText(error) },
        )
      }
    }
  }

  /** Drop per-run bookkeeping once the run closes. */
  cleanupRunBookkeeping(run) {
    this.controlCancels.delete(run.id)
    const prefix = `${run.id}::`
    for (const marker of this.missingSubagentsLogged) {
      if (marker.startsWith(prefix)) this.missingSubagentsLogged.delete(marker)
    }
  }

  /** Register one cancellable control-node wait. */
  registerControlCancel(run, nodeId, cancel) {
    let map = this.controlCancels.get(run.id)
    if (map === undefined) {
      map = new Map()
      this.controlCancels.set(run.id, map)
    }
    map.set(nodeId, { cancel })
  }

  /** Remove one control-node wait registration. */
  unregisterControlCancel(run, nodeId) {
    const map = this.controlCancels.get(run.id)
    if (map === undefined) return
    map.delete(nodeId)
    if (map.size === 0) this.controlCancels.delete(run.id)
  }

  /**
   * The store's definition revision, when it exposes one. A run uses it as a
   * cheap probe: only a moved revision is worth re-reading (and cloning) the
   * workflow definition.
   * @returns {number | undefined} revision counter, or undefined for a store
   *   that does not track one.
   */
  storeRevision() {
    const value = this.store?.revision
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  }

  /** Whether this workflow already has a live run. */
  runningFor(workflowId) {
    for (const run of this.active.values()) if (run.workflowId === workflowId) return run
    return undefined
  }

  /**
   * Append one bounded log line to a run.
   * @param {object} run - active run.
   * @param {'info'|'warn'|'error'} level - log level.
   * @param {string | { zh: string, en: string }} text - bilingual message.
   * @param {Record<string, unknown>} [params] - `{name}` placeholder values.
   * @param {string} [nodeId] - owning node id.
   * @param {string} [nodeTitle] - owning node title.
   */
  log(run, level, text, params, nodeId, nodeTitle) {
    const { message, messageEn } = textPair(text, params)
    const entry = { time: Date.now(), level, message, messageEn }
    if (nodeId !== undefined && nodeId !== null) {
      entry.nodeId = nodeId
      entry.nodeTitle = nodeTitle
    }
    run.log.push(entry)
    if (run.log.length > MAX_LOG_LINES) run.log.splice(0, run.log.length - MAX_LOG_LINES)
    const prefix = nodeTitle ? `[${run.workflowName}/${nodeTitle}] ` : `[${run.workflowName}] `
    if (level === 'error') this.ctx.logger?.warn?.(`workflow-orchestrator: ${prefix}${message}`)
    else this.ctx.logger?.info?.(`workflow-orchestrator: ${prefix}${message}`)
  }

  /** One awaited delay that also resolves early when the signal aborts. */
  delay(ms, signal) {
    return new Promise((resolve) => {
      if (signal?.aborted === true) {
        resolve()
        return
      }
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener?.('abort', finish)
        resolve()
      }
      const timer = setTimeout(finish, Math.max(0, ms))
      if (typeof timer.unref === 'function') timer.unref()
      signal?.addEventListener?.('abort', finish, { once: true })
    })
  }

  /** Sleep until one wall-clock instant, re-reading the clock every hour. */
  async sleepUntil(target, signal) {
    for (;;) {
      if (signal?.aborted === true) throw bilingualError(b('等待已取消', 'The wait was cancelled'))
      const remaining = target - this.now()
      if (remaining <= 0) return
      await this.delay(Math.min(remaining, TIMER_WAIT_CHUNK_MS), signal)
    }
  }

  /**
   * Probe every not-yet-settled wait target exactly once.
   *
   * A target counts as finished only after two consecutive quiet polls with an
   * unchanged session sequence, mirroring the task-completion contract: the
   * agent must be idle, the optional subagent service must not find joinable
   * child work, and the session must not be waiting on a user answer. A failed
   * or aborted last turn fails the whole node immediately.
   * @param {object} run - active run.
   * @param {object} node - wait node definition.
   * @param {object[]} targets - mutable per-target state rows.
   * @param {Map<string, object>} quiet - per-target stability bookkeeping.
   * @param {AbortSignal} signal - wait cancellation signal.
   * @returns {Promise<object>} `{ allDone, failure? }`.
   */
  async evaluateWaitTargets(run, node, targets, quiet, signal) {
    if (signal?.aborted === true) return { allDone: false }
    const projections = optionalService(this.ctx, 'sessionProjections')
    const subagents = optionalService(this.ctx, 'subagents')
    for (const target of targets) {
      if (target.status !== 'waiting') continue
      if (signal?.aborted === true) return { allDone: false }
      const track = quiet.get(target.id) ?? {
        quiet: 0,
        seq: undefined,
        missing: 0,
        startSeq: undefined,
        lastTurnKind: undefined,
        everSeen: false,
      }
      const session = liveSession(this.ctx, target.id)
      const agent = liveAgent(this.ctx, target.id)
      if (session === undefined && agent === undefined) {
        track.missing += 1
        quiet.set(target.id, track)
        if (track.missing >= 2) {
          if (track.lastTurnKind === 'completed' && track.openTurn !== true) {
            target.status = 'completed'
            target.note = '任务会话已关闭（最后一次观测为完成）'
            target.noteEn = 'the session closed (last observed as completed)'
            this.log(
              run,
              'info',
              b(
                '等待的任务「{title}」已结束（会话已关闭，最后一次观测为完成）',
                'Waited task "{title}" ended (the session closed; last observed as completed)',
              ),
              { title: target.title },
              node.id,
              node.title,
            )
            continue
          }
          target.status = 'failed'
          target.note = '任务会话已关闭，无法确认任务已完成'
          target.noteEn = 'the session closed and completion cannot be confirmed'
          return {
            allDone: false,
            failure: { title: target.title, message: target.note, messageEn: target.noteEn },
          }
        }
        continue
      }
      track.everSeen = true
      track.missing = 0
      if (track.startSeq === undefined) {
        // Watermark: only events after the moment this node first observed the
        // task decide its completion. This keeps the poll cheap on long logs
        // and ignores questions that were opened (and maybe expired) earlier.
        track.startSeq = typeof session?.seq === 'number' ? session.seq : -1
        // Seed the last observed outcome from history so a session that closes
        // before the first quiet poll can still be classified correctly.
        if (session !== undefined) {
          const history = readTurnOutcome(session, -1)
          if (history !== undefined) track.lastTurnKind = history.reasonKind
        }
      }
      if (session !== undefined) track.openTurn = hasOpenTurn(session, track.startSeq)
      const waitingQuestions = session !== undefined
        ? pendingUserQuestions(session, -1, projections).filter((row) => row.state === 'open')
        : []
      if (waitingQuestions.length > 0) {
        track.quiet = 0
        quiet.set(target.id, track)
        continue
      }
      if (agent !== undefined && agent.status !== 'idle') {
        track.quiet = 0
        quiet.set(target.id, track)
        continue
      }
      const child = agent === undefined ? { joinedWork: false } : await checkChildWork(subagents, agent)
      if (child.degraded !== undefined) {
        const marker = `${run.id}::${node.id}`
        if (!this.missingSubagentsLogged.has(marker)) {
          this.missingSubagentsLogged.add(marker)
          this.log(
            run,
            'warn',
            b(
              '宿主子代理服务不可用，等待任务完成节点无法确认任务是否仍在等待子 Agent：{detail}',
              'The host subagents service is unavailable, so the wait node cannot tell whether the task still waits for child agents: {detail}',
            ),
            { detail: child.degraded },
            node.id,
            node.title,
          )
        }
      }
      if (child.joinedWork) {
        // `waitForTreeWork()` returns true after it joined child work; the host
        // (and this poll) must re-check the session on the next round.
        track.quiet = 0
        quiet.set(target.id, track)
        continue
      }
      if (session !== undefined) {
        const kind = lastTurnEndKind(session, track.startSeq)
        if (kind !== undefined) track.lastTurnKind = kind
      }
      const seq = typeof session?.seq === 'number' ? session.seq : -1
      if (track.seq !== seq) {
        track.seq = seq
        track.quiet = 1
        quiet.set(target.id, track)
        continue
      }
      track.quiet += 1
      quiet.set(target.id, track)
      if (track.quiet < 2) continue
      const outcome = session !== undefined
        ? (readTurnOutcome(session, track.startSeq) ?? readTurnOutcome(session, -1))
        : undefined
      if (outcome === undefined) {
        // A selected task that never produced a closed turn cannot be proven
        // finished; fail after a bounded number of quiet polls instead of
        // silently releasing downstream nodes.
        if (track.quiet >= 6) {
          target.status = 'failed'
          target.note = '任务没有产生可确认的运行轮次'
          target.noteEn = 'the task produced no run that can be confirmed'
          return {
            allDone: false,
            failure: { title: target.title, message: target.note, messageEn: target.noteEn },
          }
        }
        continue
      }
      if (outcome.reasonKind !== 'completed') {
        target.status = 'failed'
        target.note = outcome.message || outcome.reasonKind
        target.noteEn = outcome.messageEn || target.note
        return {
          allDone: false,
          failure: { title: target.title, message: target.note, messageEn: target.noteEn },
        }
      }
      track.lastTurnKind = 'completed'
      target.status = 'completed'
      target.note = '已完成'
      target.noteEn = 'completed'
      this.log(
        run,
        'info',
        b('等待的任务「{title}」已完成', 'Waited task "{title}" completed'),
        { title: target.title },
        node.id,
        node.title,
      )
    }
    const allDone = targets.every((target) => target.status !== 'waiting')
    if (!allDone) return { allDone: false }
    const failed = targets.find((target) => target.status === 'failed')
    return failed === undefined
      ? { allDone: true }
      : { allDone: false, failure: { title: failed.title, message: failed.note, messageEn: failed.noteEn } }
  }

  /** Normalize the trigger metadata of an automatically started run. */
  normalizeTrigger(trigger) {
    if (trigger === null || typeof trigger !== 'object') return null
    if (trigger.kind !== 'timer' || typeof trigger.nodeId !== 'string' || trigger.nodeId === '') return null
    return {
      kind: 'timer',
      nodeId: trigger.nodeId,
      nodeTitle: typeof trigger.nodeTitle === 'string' && trigger.nodeTitle !== '' ? trigger.nodeTitle : trigger.nodeId,
      mode: typeof trigger.mode === 'string' ? trigger.mode : null,
      scheduledAt: Number.isFinite(trigger.scheduledAt) ? trigger.scheduledAt : null,
    }
  }

  /** Start one run of a workflow (or of the submitted definition). */
  async start(workflowId, workflowOverride, options = {}) {
    await this.store.ready()
    let workflow = workflowOverride !== undefined ? this.store.save(workflowOverride) : this.store.get(workflowId)
    if (workflow === undefined) throw bilingualError(b('工作流不存在', 'The workflow does not exist'))
    const existing = this.runningFor(workflow.id)
    if (existing !== undefined) {
      throw bilingualError(
        b(`该工作流正在运行（run ${existing.id}）`, `The workflow is already running (run ${existing.id})`),
      )
    }
    const requestedStartNodeId = options?.startNodeId
    const startNodeId =
      typeof requestedStartNodeId === 'string' && requestedStartNodeId !== '' ? requestedStartNodeId : undefined
    const issues = workflowIssues(workflow, {
      startNodeId,
      now: this.now(),
      // A scheduler-triggered run may execute entry one-shot timers that just
      // entered their catch-up window; anything further in the past still
      // fails validation (manual runs always validate strictly).
      allowPastOnceNodeIds:
        options?.trigger?.kind === 'timer'
          ? new Set(
              rootTimerNodes(workflow)
                .filter((node) => Number.isFinite(node.timer?.at))
                .filter((node) => node.timer.at >= this.now() - ONE_SHOT_GRACE_MS)
                .map((node) => node.id),
            )
          : undefined,
    })
    if (issues.length > 0) {
      throw bilingualError(b('工作流校验失败：{problems}', 'Workflow validation failed: {problems}'), {
        problems: b(joinTexts(issues, 'zh'), joinTexts(issues, 'en')),
      })
    }

    const run = {
      id: newId('run'),
      workflowId: workflow.id,
      workflowName: workflow.name,
      startNodeId: startNodeId ?? null,
      trigger: this.normalizeTrigger(options?.trigger),
      consumedOnce: [],
      status: 'running',
      stopRequested: false,
      stopMode: null,
      startedAt: Date.now(),
      endedAt: null,
      error: null,
      errorEn: null,
      failureSeen: false,
      terminated: false,
      terminatedBy: null,
      terminatedReason: null,
      terminatedReasonEn: null,
      terminatedAt: null,
      terminatedHadFailure: false,
      terminatedPolicy: null,
      nodes: {},
      log: [],
    }
    for (const node of workflow.nodes) {
      run.nodes[node.id] = newNodeState(node)
    }
    this.active.set(run.id, run)
    this.latestByWorkflow.set(workflow.id, run)
    if (startNodeId === undefined) {
      this.log(
        run,
        'info',
        b('工作流「{name}」开始执行（{count} 个节点）', 'Workflow "{name}" started ({count} nodes)'),
        { name: workflow.name, count: workflow.nodes.length },
      )
    } else {
      const scope = executionScope(workflow, startNodeId)
      const startNode = workflow.nodes.find((node) => node.id === startNodeId)
      this.log(
        run,
        'info',
        b(
          '从节点「{title}」开始执行：跳过 {skipped} 个不在下游范围内的节点',
          'Starting from node "{title}": skipping {skipped} nodes outside the downstream scope',
        ),
        { title: startNode?.title ?? startNodeId, skipped: workflow.nodes.length - scope.size },
      )
    }
    if (run.trigger !== null) {
      this.log(
        run,
        'info',
        b(
          '本次运行由定时节点「{title}」自动触发（计划时间 {at}）',
          'This run was triggered by timer node "{title}" (scheduled for {at})',
        ),
        {
          title: run.trigger.nodeTitle,
          at:
            run.trigger.scheduledAt === null
              ? b('未知', 'unknown')
              : formatDateTime(run.trigger.scheduledAt),
        },
      )
    }

    const catalogs = await this.catalogs.get().catch(() => undefined)
    this.schedule(run, workflow, catalogs, startNodeId).catch((error) => this.abortRun(run, error))
    return publicRun(run)
  }

  /** Request a stop. Returns the run snapshot. */
  stop(runId, { cancelTasks = false } = {}) {
    const run = runId === undefined || runId === null ? [...this.active.values()][0] : this.active.get(runId)
    if (run === undefined) throw bilingualError(b('没有正在运行的工作流', 'No workflow is running'))
    if (run.stopRequested) {
      return publicRun(run)
    }
    run.stopRequested = true
    run.stopMode = cancelTasks ? 'cancel-tasks' : 'detach'
    this.log(
      run,
      'warn',
      cancelTasks
        ? b(
            '收到终止请求：停止后续编排，并终止正在运行的任务会话',
            'Stop requested: scheduling stops and running task sessions are cancelled',
          )
        : b(
            '收到终止请求：停止后续编排，正在运行的任务继续执行',
            'Stop requested: scheduling stops and running tasks keep going',
          ),
    )
    // Async control waits cannot outlive the stop: a timer would otherwise pin
    // the run until its next instant, and a wait node would keep polling.
    this.cancelControlWaits(run, cancelTasks ? 'stop-cancel' : 'stop-detach')
    if (cancelTasks) {
      for (const state of Object.values(run.nodes)) {
        if (state.status !== 'running') continue
        const controller = this.promptSignals.get(`${run.id}::${state.id}`)
        if (controller !== undefined) controller.abort()
        if (typeof state.sessionId !== 'string') continue
        try {
          this.ctx.sessionController.cancel({ sessionId: state.sessionId })
          this.log(
            run,
            'warn',
            b(
              '已请求终止任务「{title}」的会话 {sessionId}',
              'Requested cancellation of task "{title}" (session {sessionId})',
            ),
            { title: state.title, sessionId: state.sessionId },
            state.id,
            state.title,
          )
        } catch (error) {
          this.log(
            run,
            'error',
            b('终止任务「{title}」失败：{error}', 'Failed to cancel task "{title}": {error}'),
            { title: state.title, error: errorText(error) },
            state.id,
            state.title,
          )
        }
      }
    }
    return publicRun(run)
  }

  /** Best-effort cancellation during plugin unload. */
  dispose() {
    this.disposed = true
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer)
      this.schedulerTimer = null
    }
    for (const run of this.active.values()) {
      if (!run.stopRequested) {
        try {
          this.stop(run.id, { cancelTasks: true })
        } catch {
          /* the host is winding down */
        }
      }
    }
  }

  /** One run by id, from memory or durable history. */
  getRun(runId) {
    for (const run of this.active.values()) if (run.id === runId) return publicRun(run)
    for (const run of this.latestByWorkflow.values()) if (run.id === runId) return publicRun(run)
    const stored = this.store.runs().find((run) => run.id === runId)
    return stored === undefined ? undefined : { ...stored, active: false }
  }

  /** Unexpected scheduling failure: close the run as failed. */
  abortRun(run, error) {
    if (run.status !== 'running') return
    run.status = 'failed'
    run.endedAt = Date.now()
    const failure = errorText(error)
    run.error = failure.zh
    run.errorEn = failure.en
    this.log(run, 'error', b('工作流执行异常：{error}', 'The workflow run failed: {error}'), { error: failure })
    try {
      this.store.recordRun(run)
    } catch {
      /* storage is best effort here */
    }
    this.cleanupRunBookkeeping(run)
    this.active.delete(run.id)
  }

  /**
   * Terminate one run early: stop scheduling, skip unstarted nodes and,
   * according to the node policy, optionally cancel in-flight task sessions.
   */
  terminateRun(run, node, reason) {
    if (run.terminated) return
    run.terminated = true
    run.terminatedBy = { nodeId: node.id, title: node.title }
    if (isBilingualText(reason)) {
      run.terminatedReason = reason.zh !== '' ? reason.zh : null
      run.terminatedReasonEn = reason.en !== '' ? reason.en : null
    } else {
      const text = typeof reason === 'string' && reason !== '' ? reason : null
      run.terminatedReason = text
      run.terminatedReasonEn = text
    }
    run.terminatedAt = Date.now()
    run.terminatedHadFailure = run.failureSeen === true
    run.terminatedPolicy = node.control?.stopPolicy === 'cancel-tasks' ? 'cancel-tasks' : 'detach'
    const reasonText =
      run.terminatedReason === null
        ? null
        : b(run.terminatedReason, run.terminatedReasonEn ?? run.terminatedReason)
    this.log(
      run,
      'warn',
      reasonText === null
        ? b('{kind}「{title}」提前结束工作流', '{kind} "{title}" ended the workflow early')
        : b('{kind}「{title}」提前结束工作流：{reason}', '{kind} "{title}" ended the workflow early: {reason}'),
      { kind: nodeKind(node), title: node.title, reason: reasonText },
      node.id,
      node.title,
    )
    // Pending timer/wait control nodes are settled as skipped so the run can
    // close right away instead of waiting for a future instant.
    this.cancelControlWaits(run, run.terminatedPolicy === 'cancel-tasks' ? 'terminate-cancel' : 'terminate-detach')
    if (run.terminatedPolicy !== 'cancel-tasks') return
    for (const state of Object.values(run.nodes)) {
      if (state.status !== 'running') continue
      const controller = this.promptSignals.get(`${run.id}::${state.id}`)
      if (controller !== undefined) controller.abort()
      if (typeof state.sessionId !== 'string') continue
      try {
        this.ctx.sessionController.cancel({ sessionId: state.sessionId })
        this.log(
          run,
          'warn',
          b('已请求终止任务「{title}」的会话 {sessionId}', 'Requested cancellation of task "{title}" (session {sessionId})'),
          { title: state.title, sessionId: state.sessionId },
          state.id,
          state.title,
        )
      } catch (error) {
        this.log(
          run,
          'error',
          b('终止任务「{title}」失败：{error}', 'Failed to cancel task "{title}": {error}'),
          { title: state.title, error: errorText(error) },
          state.id,
          state.title,
        )
      }
    }
  }

  /** Interpret one judge verdict, log it and terminate the run on STOP. */
  applyJudgeDecision(run, node, output) {
    const decision = parseJudgeDecision(output)
    const state = run.nodes[node.id]
    if (state !== undefined) state.decision = decision ?? null
    const fallback = node.control?.onInvalid === 'stop' ? 'STOP' : 'CONTINUE'
    const effective = decision ?? fallback
    if (decision === undefined) {
      this.log(
        run,
        'warn',
        b(
          '判断节点「{title}」输出中没有识别到 {token} 判定，按默认「{action}」处理',
          'Judge node "{title}": no {token} verdict found, using the default "{action}"',
        ),
        {
          title: node.title,
          token: VERDICT_TOKEN,
          action: effective === 'STOP' ? b('终止', 'stop') : b('继续', 'continue'),
        },
        node.id,
        node.title,
      )
    }
    this.log(
      run,
      'info',
      b('判断节点「{title}」判定：{decision}', 'Judge node "{title}" decided: {decision}'),
      {
        title: node.title,
        decision: effective === 'STOP' ? b('终止工作流', 'end the workflow') : b('继续', 'continue'),
      },
      node.id,
      node.title,
    )
    if (effective === 'STOP') {
      this.terminateRun(
        run,
        node,
        b(`判断节点「${node.title}」判定不再继续`, `Judge node "${node.title}" decided not to continue`),
      )
    }
  }

  /**
   * Scheduling core: resolves after every node settled and the run is closed.
   *
   * The definition is *live*: `current` is re-read from the store before every
   * scheduling pass — after each node settles, and once a second while the run
   * just waits — so edits made in the panel take effect mid-run. A node that
   * already started keeps the definition it started with (nothing is restarted
   * or re-prompted), while a pending node runs with the latest prompt, model,
   * connections and workspace. New nodes join as soon as their incoming edges
   * have settled; a pending node deleted from the canvas leaves the run
   * (recorded as `not-run`) instead of blocking it.
   */
  async schedule(run, initialWorkflow, catalogs, startNodeId) {
    /** The definition currently driving this run; a live edit replaces it. */
    let current = initialWorkflow
    let graph = buildGraph(current)
    let scope = startNodeId === undefined ? undefined : executionScope(current, startNodeId)
    /** Set once the start node was deleted: keep the original execution scope. */
    let scopeFrozen = false
    /** Last store revision this run looked at; a match means "nothing to do". */
    let lastRevision = this.storeRevision()
    /** Whether the definition was ever read back successfully (deletion check). */
    let definitionRead = false
    let deletionLogged = false
    /** Last rejected validation result, so an invalid edit is logged once. */
    let rejectedSignature = null
    const inScope = (id) => scope === undefined || scope.has(id)

    /**
     * Settled nodes: id -> final status. A node may start once every one of its
     * current predecessors is in here. A deleted predecessor disappears from
     * the graph instead, so no in-degree counter can leak across a live edit.
     */
    const statuses = new Map()
    /** Nodes whose execution (task, control wait or gateway) has begun. */
    const started = new Set()
    /** Task nodes whose session is still awaited (the concurrency bound). */
    const running = new Set()
    let pumping = false
    let resolveDone
    const completion = new Promise((resolve) => {
      resolveDone = resolve
    })
    const checkDone = () => {
      if (pumping || running.size > 0) return
      for (const node of current.nodes) {
        if (!inScope(node.id)) continue
        if (!statuses.has(node.id)) return
      }
      resolveDone()
    }

    /** Read or create the run record of one node of the live definition. */
    const ensureNodeState = (node) => {
      let state = run.nodes[node.id]
      if (state === undefined) {
        state = newNodeState(node)
        run.nodes[node.id] = state
        return state
      }
      // A rename or a type change is visible only until the node starts; after
      // that the record is history and must not be rewritten.
      if (!started.has(node.id) && !statuses.has(node.id)) {
        state.title = node.title
        state.type = node.type
      }
      return state
    }

    /** Out-of-scope nodes of a "run from this node" run are never executed. */
    const markOutOfScope = () => {
      if (scope === undefined) return
      for (const node of current.nodes) {
        if (inScope(node.id)) continue
        if (started.has(node.id) || statuses.has(node.id)) continue
        ensureNodeState(node).status = 'not-run'
      }
    }

    const finishNode = (node, status, extra = {}) => {
      statuses.set(node.id, status)
      const state = ensureNodeState(node)
      state.status = status
      state.endedAt = Date.now()
      const { error, errorEn, ...rest } = extra
      Object.assign(state, rest)
      if (error !== undefined) {
        // Callers pass either one bilingual pair or a plain string plus an
        // optional English sibling; both end up as `error` + `errorEn`.
        if (isBilingualText(error)) {
          state.error = error.zh
          state.errorEn = error.en
        } else {
          state.error = error
          state.errorEn = typeof errorEn === 'string' && errorEn !== '' ? errorEn : null
        }
      }
    }

    const settleSkipped = (node, reason) => {
      finishNode(node, 'skipped', { error: reason })
      const skipped = isBilingualText(reason) ? reason : b(String(reason), String(reason))
      this.log(
        run,
        'warn',
        b('{kind}「{title}」已跳过：{reason}', '{kind} "{title}" was skipped: {reason}'),
        { kind: nodeKind(node), title: node.title, reason: skipped },
        node.id,
        node.title,
      )
    }

    /** Report one adopted definition change; silent when nothing behavioral moved. */
    const logWorkflowDiff = (diff) => {
      if (!diff.changedAnything) {
        if (diff.nameChanged) {
          this.log(
            run,
            'info',
            b('工作流名称已更新为「{name}」，本次运行继续', 'The workflow name is now "{name}"; this run continues'),
            { name: current.name },
          )
        }
        return
      }
      const parts = []
      if (diff.added.length > 0) {
        const nodes = describeNodes(diff.added)
        parts.push(b(`新增 ${diff.added.length} 个节点（${nodes.zh}）`, `added ${diff.added.length} nodes (${nodes.en})`))
      }
      if (diff.changed.length > 0) {
        const nodes = describeNodes(diff.changed.map((entry) => entry.node))
        parts.push(
          b(`修改 ${diff.changed.length} 个节点（${nodes.zh}）`, `changed ${diff.changed.length} nodes (${nodes.en})`),
        )
      }
      if (diff.removed.length > 0) {
        const nodes = describeNodes(diff.removed)
        parts.push(
          b(`删除 ${diff.removed.length} 个节点（${nodes.zh}）`, `removed ${diff.removed.length} nodes (${nodes.en})`),
        )
      }
      if (diff.edgesChanged) parts.push(b('连线有调整', 'connections were rewired'))
      this.log(
        run,
        'info',
        b(
          '运行中检测到工作流修改，已按最新定义继续：{parts}。修改只对尚未开始的节点生效，正在运行或已完成的节点不会重跑',
          'Detected an edit while running and continued with the latest definition: {parts}. Edits apply only to nodes that have not started; running or completed nodes are not rerun',
        ),
        { parts: b(parts.map((part) => part.zh).join('、'), parts.map((part) => part.en).join(', ')) },
      )
      const touched = [...diff.removed, ...diff.changed.map((entry) => entry.previous)].filter(
        (node) => started.has(node.id) || statuses.has(node.id),
      )
      if (touched.length > 0) {
        this.log(
          run,
          'warn',
          b(
            '已开始的节点保持原有设置（{nodes}），新的修改将在下次运行时生效',
            'Nodes that already started keep their original settings ({nodes}); edits take effect on the next run',
          ),
          { nodes: describeNodes(touched) },
        )
      }
      if (diff.nameChanged) {
        this.log(
          run,
          'info',
          b('工作流名称已更新为「{name}」', 'The workflow name is now "{name}"'),
          { name: current.name },
        )
      }
    }

    /** Adopt one validated definition read back from the store. */
    const adoptWorkflow = (next, diff) => {
      current = next
      graph = buildGraph(current)
      if (startNodeId !== undefined) {
        if (graph.nodeById.has(startNodeId)) {
          scope = executionScope(current, startNodeId)
        } else if (!scopeFrozen) {
          scopeFrozen = true
          this.log(
            run,
            'warn',
            b(
              '起始节点已在运行中被删除，本次运行继续使用原来的执行范围',
              'The start node was deleted during the run; this run keeps its original execution scope',
            ),
          )
        }
      }
      run.workflowName = current.name
      for (const node of current.nodes) ensureNodeState(node)
      // A node re-added after a live deletion becomes schedulable again; a node
      // that was `not-run` only because it was out of scope does too when it
      // re-enters the scope. Both are "never executed", so no result is lost.
      for (const node of current.nodes) {
        const state = run.nodes[node.id]
        if (state === undefined || state.status !== 'not-run') continue
        statuses.delete(node.id)
        started.delete(node.id)
        state.status = 'pending'
        state.endedAt = null
        state.error = null
      }
      for (const node of diff.removed) {
        if (statuses.has(node.id)) continue
        if (started.has(node.id)) {
          // A running task keeps running, but a waiting timer/wait node must not
          // pin the run until its instant: cancel that wait instead. An action
          // is aborted so its result cannot land after the run closed.
          const entry = this.controlCancels.get(run.id)?.get(node.id)
          if (entry !== undefined) {
            try {
              entry.cancel(node.type === 'action' ? 'removed-cancel' : 'removed')
            } catch (error) {
              this.log(
                run,
                'warn',
                b(
                  '取消已删除节点「{title}」的等待失败：{error}',
                  'Failed to cancel the wait of deleted node "{title}": {error}',
                ),
                { title: node.title, error: errorText(error) },
              )
            }
          }
          continue
        }
        const state = run.nodes[node.id]
        if (state === undefined) continue
        state.status = 'not-run'
        state.endedAt = Date.now()
        state.error = '运行中已从工作流删除，未执行'
        state.errorEn = 'deleted from the workflow while running; not executed'
      }
      markOutOfScope()
      logWorkflowDiff(diff)
    }

    /**
     * Re-read the workflow from the store and adopt it when it changed.
     *
     * Cheap when nothing happened: one revision comparison. A definition that
     * fails validation is *not* adopted — the run keeps its previous graph —
     * and is reported once, so half-finished edits never break a live run. The
     * rejected revision is remembered, so an invalid definition is validated
     * again only after the next save.
     * @returns {boolean} whether a new definition was adopted.
     */
    const refreshWorkflow = () => {
      if (typeof this.store?.get !== 'function') return false
      const revision = this.storeRevision()
      if (revision !== undefined && revision === lastRevision) return false
      let next
      try {
        next = this.store.get(run.workflowId)
      } catch {
        return false
      }
      if (next === undefined || next === null) {
        if (definitionRead && !deletionLogged) {
          deletionLogged = true
          this.log(
            run,
            'warn',
            b(
              '工作流已从存储中移除，本次运行继续使用最后读取到的定义',
              'The workflow was removed from storage; this run keeps using the last definition it read',
            ),
          )
        }
        return false
      }
      if (revision !== undefined) lastRevision = revision
      definitionRead = true
      const diff = workflowDiff(current, next)
      if (!diff.changedAnything && !diff.nameChanged) {
        // A flush of an untouched canvas: adopt silently, nothing to report.
        current = next
        graph = buildGraph(current)
        return false
      }
      let issues
      try {
        // Once the start node is gone the original scope is kept, so validation
        // falls back to the whole definition instead of rejecting every edit
        // with "起始节点不存在".
        const validationStartNodeId =
          startNodeId === undefined || next.nodes.some((node) => node.id === startNodeId) ? startNodeId : undefined
        issues = workflowIssues(next, {
          startNodeId: validationStartNodeId,
          now: this.now(),
          // A running workflow never re-triggers an entry timer, and a timer
          // whose instant already passed fires immediately inside the run, so
          // "past one-shot" must not reject an otherwise valid live edit.
          allowPastOnce: true,
        })
      } catch (error) {
        issues = [
          b(
            `工作流校验异常：${errorMessage(error)}`,
            `Workflow validation failed unexpectedly: ${errorMessage(error)}`,
          ),
        ]
      }
      if (issues.length > 0) {
        const signature = joinTexts(issues, 'zh')
        if (signature !== rejectedSignature) {
          rejectedSignature = signature
          this.log(
            run,
            'warn',
            b(
              '运行中检测到工作流修改，但当前定义未通过校验，暂未生效：{problems}',
              'Detected an edit while running, but the new definition failed validation and was not applied: {problems}',
            ),
            { problems: b(joinTexts(issues, 'zh'), joinTexts(issues, 'en')) },
          )
        }
        return false
      }
      rejectedSignature = null
      adoptWorkflow(next, diff)
      return true
    }

    /**
     * Register one async control node (timer / wait / action) and return its
     * guarded settle function. The guard makes the settle and the cancellation
     * path mutually exclusive, so a stop that lands while an async completion
     * is resolving still closes the node exactly once.
     */
    const registerControlWait = (node, onCancel) => {
      let done = false
      const settle = (status, extra = {}) => {
        if (done) return false
        done = true
        this.unregisterControlCancel(run, node.id)
        finishNode(node, status, extra)
        pump()
        checkDone()
        return true
      }
      this.registerControlCancel(run, node.id, (reason) => {
        if (done) return
        onCancel(reason, settle)
      })
      return settle
    }

    /** Start one timer node; returns true when it completed synchronously. */
    const startTimerNode = (node) => {
      const timer = node.timer ?? {}
      const state = run.nodes[node.id]
      const now = this.now()
      const root = (graph.predecessors.get(node.id) ?? []).length === 0
      const scheduledTrigger =
        root && run.trigger?.kind === 'timer' && run.trigger.nodeId === node.id
      // An entry one-shot is a delayed start too: a manual run (or a run
      // started by another timer) must wait for its instant instead of passing
      // straight through. Periodic entry timers keep their historical manual
      // "start now" behavior.
      const waitsForOneShot =
        root &&
        timer.mode === 'once' &&
        !scheduledTrigger &&
        Number.isFinite(timer.at) &&
        timer.at > now
      const nextAt = root && !waitsForOneShot ? now : nextOccurrence(timer, now)
      const fireAt = Number.isFinite(nextAt) ? Math.max(now, nextAt) : now
      state.status = 'running'
      state.startedAt = Date.now()
      if ((root && !waitsForOneShot) || fireAt <= now) {
        const reason = root
          ? run.trigger?.kind === 'timer'
            ? run.trigger.nodeId === node.id
              ? b(
                  `由计划时间 ${run.trigger.scheduledAt === null ? '' : formatDateTime(run.trigger.scheduledAt)} 自动触发`,
                  `triggered by the schedule at ${run.trigger.scheduledAt === null ? '' : formatDateTime(run.trigger.scheduledAt, 'en')}`,
                )
              : b('同一次定时调度中的其它入口定时节点，立即触发', 'another entry timer of the same schedule fired immediately')
            : b('起始节点立即触发（手动执行）', 'entry node fired immediately (manual run)')
          : b('计划的触发时间已到', 'the scheduled trigger time arrived')
        if (root && timer.mode === 'once' && Number.isFinite(timer.at)) {
          this.recordTimerFire(run, node, timer.at)
        }
        state.timerState = { mode: timer.mode ?? 'once', waitUntil: null, firedAt: now }
        finishNode(node, 'completed', { timerState: state.timerState })
        this.log(
          run,
          'info',
          b('定时节点「{title}」触发：{reason}（{timer}）', 'Timer node "{title}" fired: {reason} ({timer})'),
          { title: node.title, reason, timer: describeTimerText(timer) },
          node.id,
          node.title,
        )
        return true
      }
      const controller = new AbortController()
      const settle = registerControlWait(node, (reason, done) => {
        controller.abort()
        const stopped = reason.startsWith('stop')
        const removed = reason === 'removed'
        const status = removed ? 'not-run' : stopped ? 'cancelled' : 'skipped'
        const error = removed
          ? b('运行中已从工作流删除，未执行', 'deleted from the workflow while running; not executed')
          : stopped
            ? b('工作流已终止，定时等待已取消', 'the workflow ended, so the timer wait was cancelled')
            : TERMINATED_SKIP_REASON
        state.timerState = { mode: timer.mode ?? 'once', waitUntil: fireAt, firedAt: null }
        done(status, { error, timerState: state.timerState })
        this.log(
          run,
          'warn',
          b('定时节点「{title}」{action}', 'Timer node "{title}" {action}'),
          {
            title: node.title,
            action: removed
              ? b('已从工作流删除，等待已取消', 'was deleted from the workflow; its wait was cancelled')
              : b('的等待已取消', 'wait was cancelled'),
          },
          node.id,
          node.title,
        )
      })
      state.timerState = { mode: timer.mode ?? 'once', waitUntil: fireAt, firedAt: null }
      this.log(
        run,
        'info',
        b(
          '定时节点「{title}」开始等待：将在 {at} 触发（{timer}）',
          'Timer node "{title}" is waiting; it fires at {at} ({timer})',
        ),
        { title: node.title, at: b(formatDateTime(fireAt, 'zh'), formatDateTime(fireAt, 'en')), timer: describeTimerText(timer) },
        node.id,
        node.title,
      )
      void (async () => {
        try {
          await this.sleepUntil(fireAt, controller.signal)
        } catch {
          return
        }
        if (controller.signal.aborted) return
        const firedAt = this.now()
        const closed = settle('completed', {
          timerState: { mode: timer.mode ?? 'once', waitUntil: fireAt, firedAt },
        })
        if (closed && root && timer.mode === 'once' && Number.isFinite(timer.at)) {
          this.recordTimerFire(run, node, timer.at)
        }
        if (closed) {
          this.log(
            run,
            'info',
            b('定时节点「{title}」触发：已到计划时间（{timer}）', 'Timer node "{title}" fired at its scheduled time ({timer})'),
            { title: node.title, timer: describeTimerText(timer) },
            node.id,
            node.title,
          )
        }
      })()
      return false
    }

    /** Start one action node; the injected executor owns the real side effect. */
    const startActionNode = (node) => {
      const action = node.action ?? {}
      const state = run.nodes[node.id]
      state.status = 'running'
      state.startedAt = Date.now()
      state.actionState = { kind: action.kind ?? 'log', dryRun: action.dryRun !== false }
      const controller = new AbortController()
      const settle = registerControlWait(node, (reason, done) => {
        // A "detach" stop lets an in-flight action finish; only cancel-tasks (or
        // the node being deleted from the canvas) aborts it.
        if (!reason.endsWith('cancel')) return
        const removed = reason.startsWith('removed')
        controller.abort()
        done(removed ? 'not-run' : 'cancelled', {
          error: removed
            ? b('运行中已从工作流删除，动作已取消', 'deleted from the workflow while running; the action was cancelled')
            : b('工作流已终止，动作执行已取消', 'the workflow ended, so the action was cancelled'),
        })
        this.log(
          run,
          'warn',
          b('动作节点「{title}」{action}', 'Action node "{title}" {action}'),
          {
            title: node.title,
            action: removed
              ? b('已从工作流删除，动作已取消', 'was deleted from the workflow; its action was cancelled')
              : b('的动作已取消', 'action was cancelled'),
          },
          node.id,
          node.title,
        )
      })
      this.log(
        run,
        'info',
        b('动作节点「{title}」开始执行：{action}{dryRun}', 'Action node "{title}" started: {action}{dryRun}'),
        {
          title: node.title,
          action: describeActionText(action),
          dryRun:
            action.dryRun !== false
              ? b('（试运行，不会产生实际动作）', ' (dry run; no real action is performed)')
              : b('', ''),
        },
        node.id,
        node.title,
      )
      Promise.resolve()
        .then(() => this.executeAction({ run, workflow: current, node, action, signal: controller.signal }))
        .then(
          (result) => {
            const summary =
              typeof result?.summary === 'string' && result.summary !== ''
                ? b(
                    result.summary,
                    typeof result.summaryEn === 'string' && result.summaryEn !== '' ? result.summaryEn : result.summary,
                  )
                : b('动作已执行', 'the action executed')
            const closed = settle('completed', {
              output: summary.zh,
              summary: truncate(summary.zh, 600),
              actionState: { ...state.actionState, result: summary.zh },
            })
            if (closed) {
              this.log(
                run,
                'info',
                b('动作节点「{title}」执行完成：{summary}', 'Action node "{title}" completed: {summary}'),
                { title: node.title, summary },
                node.id,
                node.title,
              )
            }
          },
          (error) => {
            const cancelled =
              controller.signal.aborted ||
              (run.stopRequested === true && run.stopMode === 'cancel-tasks') ||
              (run.terminated === true && run.terminatedPolicy === 'cancel-tasks')
            if (!cancelled && !run.terminated) run.failureSeen = true
            const failure = errorText(error)
            const closed = settle(cancelled ? 'cancelled' : 'failed', { error: failure })
            if (closed) {
              this.log(
                run,
                cancelled ? 'warn' : 'error',
                b('动作节点「{title}」{outcome}：{error}', 'Action node "{title}" {outcome}: {error}'),
                {
                  title: node.title,
                  outcome: cancelled ? b('已取消', 'was cancelled') : b('执行失败', 'failed'),
                  error: failure,
                },
                node.id,
                node.title,
              )
            }
          },
        )
    }

    /** Start one wait node: it polls external DSH tasks until they really finished. */
    const startWaitNode = (node) => {
      const configured = Array.isArray(node.wait?.targets) ? node.wait.targets : []
      const targets = configured.map((target) => ({
        id: String(target.id),
        title: typeof target.title === 'string' && target.title !== '' ? target.title : String(target.id),
        status: 'waiting',
        note: null,
        noteEn: null,
      }))
      /** Bilingual `「A」「B」` / `"A", "B"` list of waited task titles. */
      const targetNames = (list) =>
        b(
          list.map((target) => `「${target.title}」`).join('、'),
          list.map((target) => `"${target.title}"`).join(', '),
        )
      const state = run.nodes[node.id]
      state.status = 'running'
      state.startedAt = Date.now()
      state.waitState = { targets: targets.map((target) => ({ ...target })), waiting: targets.length, lastPollAt: null, polls: 0 }
      const quiet = new Map()
      const controller = new AbortController()
      const settle = registerControlWait(node, (reason, done) => {
        controller.abort()
        const stopped = reason.startsWith('stop')
        const removed = reason === 'removed'
        done(removed ? 'not-run' : stopped ? 'cancelled' : 'skipped', {
          error: removed
            ? b('运行中已从工作流删除，未执行', 'deleted from the workflow while running; not executed')
            : stopped
              ? b('工作流已终止，等待任务已取消', 'the workflow ended, so the task wait was cancelled')
              : TERMINATED_SKIP_REASON,
          waitState: { ...state.waitState, lastPollAt: this.now() },
        })
        this.log(
          run,
          'warn',
          b('等待任务完成节点「{title}」{action}', 'Wait node "{title}" {action}'),
          {
            title: node.title,
            action: removed
              ? b('已从工作流删除，等待已取消', 'was deleted from the workflow; its wait was cancelled')
              : b('已取消等待', 'wait was cancelled'),
          },
          node.id,
          node.title,
        )
      })
      this.log(
        run,
        'info',
        b(
          '等待任务完成节点「{title}」开始等待 {count} 个任务：{targets}（每 {seconds} 秒检查一次）',
          'Wait node "{title}" is waiting for {count} tasks: {targets} (checked every {seconds} seconds)',
        ),
        {
          title: node.title,
          count: targets.length,
          targets: targetNames(targets),
          seconds: Math.round(this.waitPollMs / 1000),
        },
        node.id,
        node.title,
      )
      void (async () => {
        const startedAt = this.now()
        let polls = 0
        try {
          while (!controller.signal.aborted) {
            polls += 1
            const verdict = await this.evaluateWaitTargets(run, node, targets, quiet, controller.signal)
            if (controller.signal.aborted) return
            state.waitState = {
              targets: targets.map((target) => ({ ...target })),
              waiting: targets.filter((target) => target.status === 'waiting').length,
              lastPollAt: this.now(),
              polls,
            }
            if (verdict.failure !== undefined) {
              if (!run.terminated) run.failureSeen = true
              const failure = verdict.failure
              settle('failed', {
                error: b(
                  `等待的任务「${failure.title}」未成功完成：${failure.message}`,
                  `Waited task "${failure.title}" did not complete successfully: ${failure.messageEn ?? failure.message}`,
                ),
                waitState: state.waitState,
              })
              this.log(
                run,
                'error',
                b(
                  '等待任务完成节点「{title}」失败：等待的任务「{task}」未成功完成',
                  'Wait node "{title}" failed: waited task "{task}" did not complete successfully',
                ),
                { title: node.title, task: failure.title },
                node.id,
                node.title,
              )
              return
            }
            if (verdict.allDone) {
              const names = targetNames(targets)
              const output = b(`等待的任务均已完成：${names.zh}`, `All waited tasks completed: ${names.en}`)
              settle('completed', { output: output.zh, summary: truncate(output.zh, 600), waitState: state.waitState })
              this.log(
                run,
                'info',
                b('等待任务完成节点「{title}」完成：{tasks}均已结束', 'Wait node "{title}" completed: {tasks} ended'),
                { title: node.title, tasks: names },
                node.id,
                node.title,
              )
              return
            }
            if (this.now() - startedAt > WAIT_NODE_TIMEOUT_MS) {
              if (!run.terminated) run.failureSeen = true
              const hours = Math.round(WAIT_NODE_TIMEOUT_MS / 3600000)
              settle('failed', {
                error: b(
                  `等待超时（超过 ${hours} 小时），等待的任务仍未完成`,
                  `The wait timed out after ${hours} hours and the waited tasks are still not done`,
                ),
                waitState: state.waitState,
              })
              this.log(
                run,
                'error',
                b('等待任务完成节点「{title}」等待超时', 'Wait node "{title}" timed out'),
                { title: node.title },
                node.id,
                node.title,
              )
              return
            }
            if (polls > 1 && polls % 30 === 0) {
              const waiting = targets.filter((target) => target.status === 'waiting')
              this.log(
                run,
                'info',
                b(
                  '等待任务完成节点「{title}」仍在等待 {count} 个任务：{targets}',
                  'Wait node "{title}" is still waiting for {count} tasks: {targets}',
                ),
                { title: node.title, count: waiting.length, targets: targetNames(waiting) },
                node.id,
                node.title,
              )
            }
            await this.delay(this.waitPollMs, controller.signal)
          }
        } catch (error) {
          if (controller.signal.aborted) return
          if (!run.terminated) run.failureSeen = true
          const failure = errorText(error)
          settle('failed', { error: b(`等待任务时出错：${failure.zh}`, `Waiting for the tasks failed: ${failure.en}`) })
          this.log(
            run,
            'error',
            b('等待任务完成节点「{title}」出错：{error}', 'Wait node "{title}" failed: {error}'),
            { title: node.title, error: failure },
            node.id,
            node.title,
          )
        }
      })()
    }

    const pump = () => {
      if (pumping) return
      pumping = true
      try {
        // Pick up panel edits *before* anything new is scheduled, so every node
        // this pass starts uses the definition the user currently sees.
        refreshWorkflow()
        markOutOfScope()
        let progressed = true
        while (progressed) {
          progressed = false
          for (const node of current.nodes) {
            if (started.has(node.id)) continue
            // A "run from this node" run never executes nodes outside its scope.
            if (!inScope(node.id)) continue
            const predecessors = (graph.predecessors.get(node.id) ?? []).filter((id) => inScope(id))
            // Every incoming edge must have settled. A predecessor deleted by a
            // live edit is gone from the graph, so it no longer holds this node.
            if (predecessors.some((id) => !statuses.has(id))) continue
            const predecessorStatuses = predecessors.map((id) => statuses.get(id))

            if (node.type === 'parallel') {
              started.add(node.id)
              if (predecessorStatuses.some((status) => status !== 'completed')) {
                finishNode(node, 'skipped', {
                  error: b('前序分支未成功，网关未激活', 'an upstream branch did not succeed, so the gateway stayed inactive'),
                })
                this.log(
                  run,
                  'warn',
                  b(
                    '并行网关「{title}」未激活：存在未完成的前序分支',
                    'Parallel gateway "{title}" stayed inactive: an upstream branch did not complete',
                  ),
                  { title: node.title },
                  node.id,
                  node.title,
                )
              } else {
                finishNode(node, 'completed')
                this.log(
                  run,
                  'info',
                  b(
                    '并行网关「{title}」已汇合（{count} 条分支）',
                    'Parallel gateway "{title}" joined ({count} branches)',
                  ),
                  { title: node.title, count: predecessors.length },
                  node.id,
                  node.title,
                )
              }
              progressed = true
              continue
            }

            if (run.stopRequested) {
              started.add(node.id)
              finishNode(node, 'cancelled', {
                error: b('工作流已终止，节点未启动', 'the workflow was stopped before this node started'),
              })
              this.log(
                run,
                'warn',
                b('{kind}「{title}」未启动：工作流已终止', '{kind} "{title}" did not start: the workflow was stopped'),
                { kind: nodeKind(node), title: node.title },
                node.id,
                node.title,
              )
              progressed = true
              continue
            }
            if (run.terminated) {
              started.add(node.id)
              finishNode(node, 'skipped', { error: TERMINATED_SKIP_REASON })
              this.log(
                run,
                'info',
                b('{kind}「{title}」未执行：{reason}', '{kind} "{title}" was not executed: {reason}'),
                { kind: nodeKind(node), title: node.title, reason: TERMINATED_SKIP_REASON },
                node.id,
                node.title,
              )
              progressed = true
              continue
            }
            if (node.type === 'terminate') {
              started.add(node.id)
              if (predecessorStatuses.some((status) => status !== 'completed')) {
                finishNode(node, 'skipped', {
                  error: b('前序任务未成功完成', 'an upstream task did not complete successfully'),
                })
                this.log(
                  run,
                  'warn',
                  b(
                    '终止节点「{title}」未激活：存在未完成的前序任务',
                    'Terminate node "{title}" stayed inactive: an upstream task did not complete',
                  ),
                  { title: node.title },
                  node.id,
                  node.title,
                )
              } else {
                finishNode(node, 'completed')
                this.terminateRun(run, node, node.control?.reason)
              }
              progressed = true
              continue
            }
            if (predecessorStatuses.some((status) => status !== 'completed')) {
              started.add(node.id)
              settleSkipped(node, b('前序任务未成功完成', 'an upstream task did not complete successfully'))
              progressed = true
              continue
            }
            if (node.type === 'timer' || node.type === 'action' || node.type === 'wait') {
              started.add(node.id)
              if (node.type === 'timer') {
                startTimerNode(node)
              } else if (node.type === 'action') {
                startActionNode(node)
              } else {
                startWaitNode(node)
              }
              progressed = true
              continue
            }
            if (running.size >= MAX_CONCURRENT_TASKS) continue

            started.add(node.id)
            running.add(node.id)
            ensureNodeState(node).status = 'running'
            run.nodes[node.id].startedAt = Date.now()
            const upstream = this.upstreamStates(run, current, node)
            const kind = nodeKind(node)
            this.log(
              run,
              'info',
              b('{kind}「{title}」开始执行', '{kind} "{title}" started'),
              { kind, title: node.title },
              node.id,
              node.title,
            )
            Promise.resolve()
              .then(() => this.executeTask({ run, workflow: current, node, upstream, catalogs }))
              .then(
                (result) => {
                  running.delete(node.id)
                  const output = typeof result?.output === 'string' ? result.output : ''
                  finishNode(node, 'completed', {
                    sessionId: result?.sessionId ?? null,
                    output,
                    summary: typeof result?.summary === 'string' ? result.summary : truncate(output, 600),
                  })
                  if (node.type === 'judge') {
                    this.applyJudgeDecision(run, node, output)
                  } else if (result?.sessionId) {
                    this.log(
                      run,
                      'info',
                      b('{kind}「{title}」完成（会话 {sessionId}）', '{kind} "{title}" completed (session {sessionId})'),
                      { kind, title: node.title, sessionId: result.sessionId },
                      node.id,
                      node.title,
                    )
                  } else {
                    this.log(
                      run,
                      'info',
                      b('{kind}「{title}」完成', '{kind} "{title}" completed'),
                      { kind, title: node.title },
                      node.id,
                      node.title,
                    )
                  }
                },
                (error) => {
                  running.delete(node.id)
                  const cancelled =
                    (run.stopRequested && run.stopMode === 'cancel-tasks') ||
                    (run.terminated && run.terminatedPolicy === 'cancel-tasks')
                  if (!cancelled && !run.terminated) run.failureSeen = true
                  const failure = errorText(error)
                  finishNode(node, cancelled ? 'cancelled' : 'failed', {
                    sessionId: error?.sessionId ?? run.nodes[node.id].sessionId ?? null,
                    error: failure,
                  })
                  this.log(
                    run,
                    cancelled ? 'warn' : 'error',
                    b('{kind}「{title}」{outcome}：{error}', '{kind} "{title}" {outcome}: {error}'),
                    {
                      kind,
                      title: node.title,
                      outcome: cancelled ? b('已取消', 'was cancelled') : b('执行失败', 'failed'),
                      error: failure,
                    },
                    node.id,
                    node.title,
                  )
                },
              )
              .then(() => {
                pump()
                checkDone()
              })
            progressed = true
          }
        }
      } finally {
        pumping = false
      }
      checkDone()
    }

    // A run that is merely waiting (one long task, a timer instant) still has
    // to notice panel edits. The probe is a single integer comparison until the
    // store revision moves, so it costs nothing while the canvas is untouched.
    const probeMs = this.liveGraphRefreshMs
    let probeTimer = null
    if (probeMs > 0) {
      probeTimer = setInterval(() => {
        if (this.disposed) return
        const revision = this.storeRevision()
        if (revision !== undefined && revision === lastRevision) return
        // A broken definition must never take the host down from a timer
        // callback; the next node boundary retries the same pass.
        try {
          pump()
        } catch (error) {
          this.log(
            run,
            'warn',
            b(
              '运行中刷新工作流定义失败：{error}',
              'Failed to refresh the workflow definition while running: {error}',
            ),
            { error: errorText(error) },
          )
        }
      }, probeMs)
      if (typeof probeTimer.unref === 'function') probeTimer.unref()
    }
    try {
      pump()
      await completion
    } finally {
      if (probeTimer !== null) clearInterval(probeTimer)
    }
    this.cleanupRunBookkeeping(run)

    const states = Object.values(run.nodes)
    const failed = states.filter((state) => state.status === 'failed')
    const hasFailure = failed.length > 0 || run.failureSeen === true
    let status
    if (run.stopRequested) status = 'cancelled'
    else if (run.terminated) status = run.terminatedHadFailure ? 'failed' : 'completed'
    else if (hasFailure || states.some((state) => state.status === 'skipped')) status = 'failed'
    else status = 'completed'
    run.status = status
    run.endedAt = Date.now()
    if (status === 'failed') {
      run.error =
        failed.length > 0 ? failed.map((state) => `${state.title}: ${state.error ?? '失败'}`).join('；') : '工作流未完成'
      run.errorEn =
        failed.length > 0
          ? failed.map((state) => `${state.title}: ${state.errorEn ?? state.error ?? 'failed'}`).join('; ')
          : 'the workflow did not finish'
    } else if (status === 'cancelled') {
      run.error = run.stopMode === 'cancel-tasks' ? '已终止（正在运行的任务已停止）' : '已停止（正在运行的任务继续执行）'
      run.errorEn =
        run.stopMode === 'cancel-tasks'
          ? 'Stopped (the running tasks were cancelled)'
          : 'Stopped (running tasks keep going)'
    } else if (run.terminated) {
      run.error = null
      run.errorEn = null
    }
    const finishedBy = run.terminatedBy?.title ?? '节点'
    const finishedByEn = run.terminatedBy?.title ?? 'node'
    const endReason =
      run.terminatedReason === null ? null : b(run.terminatedReason, run.terminatedReasonEn ?? run.terminatedReason)
    const finalText =
      status === 'completed'
        ? run.terminated
          ? endReason === null
            ? b(`工作流提前结束：由「${finishedBy}」触发`, `The workflow ended early: triggered by "${finishedByEn}"`)
            : b(
                `工作流提前结束：由「${finishedBy}」触发（${endReason.zh}）`,
                `The workflow ended early: triggered by "${finishedByEn}" (${endReason.en})`,
              )
          : b('工作流执行完成', 'The workflow completed')
        : status === 'failed'
          ? endReason === null
            ? b(`工作流执行失败：${run.error}`, `The workflow failed: ${run.errorEn ?? run.error}`)
            : b(
                `工作流执行失败：${run.error}；已由「${finishedBy}」提前结束（${endReason.zh}）`,
                `The workflow failed: ${run.errorEn ?? run.error}; ended early by "${finishedByEn}" (${endReason.en})`,
              )
          : b(`工作流已停止：${run.error}`, `The workflow was stopped: ${run.errorEn ?? run.error}`)
    this.log(run, status === 'completed' ? 'info' : status === 'failed' ? 'error' : 'warn', finalText)
    try {
      this.store.recordRun(run)
    } catch {
      /* history is best effort */
    }
    this.active.delete(run.id)
  }

  /** Nearest completed task ancestors, for the downstream prompt context. */
  upstreamStates(run, workflow, node) {
    return upstreamTaskNodes(workflow, node.id)
      .map((upstream) => ({ node: upstream, state: run.nodes[upstream.id] }))
      .filter(({ state }) => state?.status === 'completed')
  }

  /**
   * The real task execution: create a session, apply permission/model, send the
   * prompt, then wait for its first turn to close and report the outcome.
   */
  async executeTaskReal({ run, workflow, node, upstream, catalogs }) {
    const ctx = this.ctx
    const task = node.task ?? {}
    const kind = nodeKind(node)
    const optionCatalog = catalogs ?? (await this.catalogs.get().catch(() => undefined))
    const defaults = optionCatalog?.defaults ?? {}

    const createRequest = {}
    const workspaceId = task.workspaceId ?? workflow.settings?.defaultWorkspaceId ?? defaults.workspaceId
    if (typeof workspaceId === 'string' && workspaceId !== '') createRequest.workspaceId = workspaceId
    const agentPreset = task.agentPreset ?? defaults.agentPreset
    if (typeof agentPreset === 'string' && agentPreset !== '') createRequest.agentPreset = agentPreset

    const created = await ctx.sessionController.create(createRequest)
    const sessionId = created?.sessionId
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw bilingualError(b('创建任务会话失败：未返回会话 ID', 'Creating the task session failed: no session ID was returned'))
    }
    const state = run.nodes[node.id]
    if (state !== undefined) state.sessionId = sessionId
    this.log(
      run,
      'info',
      b('已为{kind}「{title}」创建会话 {sessionId}', '{kind} "{title}": created session {sessionId}'),
      { kind, title: node.title, sessionId },
      node.id,
      node.title,
    )

    const session = ctx.sessions.get(sessionId)
    if (session === undefined) {
      throw bilingualError(b(`会话 ${sessionId} 未就绪`, `Session ${sessionId} is not ready`))
    }

    const permissionPreset = task.permissionPreset ?? defaults.permissionPreset
    if (typeof permissionPreset === 'string' && permissionPreset !== '') {
      try {
        const permissions = ctx.get('permissionPresets')
        if (typeof permissions?.set === 'function' && typeof permissions.resolve === 'function') {
          permissions.resolve(permissionPreset)
          permissions.set(session, permissionPreset)
        }
      } catch (error) {
        this.log(
          run,
          'warn',
          b(
            '权限预设「{preset}」应用失败，沿用会话默认权限：{error}',
            'Failed to apply permission preset "{preset}"; the session default is used: {error}',
          ),
          { preset: permissionPreset, error: errorText(error) },
          node.id,
          node.title,
        )
      }
    }

    const model = task.model ?? defaults.model
    if (model !== undefined && typeof model.provider === 'string' && typeof model.model === 'string') {
      try {
        const selection = { sessionId, provider: model.provider, model: model.model }
        if (typeof model.reasoningEffort === 'string' && model.reasoningEffort !== '') selection.reasoningEffort = model.reasoningEffort
        await ctx.sessionController.selectModel(selection)
      } catch (error) {
        this.log(
          run,
          'warn',
          b('模型选择失败，沿用默认模型：{error}', 'Model selection failed; the default model is used: {error}'),
          { error: errorText(error) },
          node.id,
          node.title,
        )
      }
    }

    const prompt = composePrompt(node, upstream) + (node.type === 'judge' ? VERDICT_CONTRACT : '')
    const startSeq = typeof session.seq === 'number' ? session.seq : 0
    // `prompt` requires an admission signal; aborting it only stops a prompt that
    // has not been admitted yet, and lets a cancel-tasks stop withdraw queued work.
    const promptController = new AbortController()
    this.promptSignals.set(`${run.id}::${node.id}`, promptController)
    try {
      await ctx.sessionController.prompt(
        {
          requestId: randomUUID(),
          sessionId,
          mode: 'queue',
          content: [{ type: 'text', text: prompt }],
        },
        promptController.signal,
      )
    } finally {
      this.promptSignals.delete(`${run.id}::${node.id}`)
    }
    this.log(
      run,
      'info',
      b('{kind}「{title}」提示词已发送（{count} 字）', '{kind} "{title}": prompt sent ({count} characters)'),
      { kind, title: node.title, count: prompt.length },
      node.id,
      node.title,
    )

    const outcome = await this.waitForTurn(session, sessionId, startSeq, run, node)
    if (outcome.reasonKind !== 'completed') {
      const failure = bilingualError(
        b(
          `${kind.zh}未成功完成：${outcome.message || outcome.reasonKind}`,
          `${kind.en} did not finish successfully: ${outcome.messageEn || outcome.reasonKind}`,
        ),
      )
      failure.sessionId = sessionId
      throw failure
    }
    return { sessionId, output: outcome.output, summary: truncate(outcome.output, 600) }
  }

  /**
   * Wait until the task session reaches a stable, quiescent outcome.
   *
   * The first closed turn after `startSeq` does not prove the task finished: an
   * agent may launch background subagents, answer with a preliminary summary
   * and close its turn while those children still run. DSH then delivers a
   * settlement notice that opens a new turn, so completion follows the same
   * quiescence contract the headless host uses: the session must be idle,
   * `subagents.waitForChildren(agent)` must find no child work to join, and the
   * session sequence must not move while checking. The last closed turn after
   * `startSeq` then decides the outcome and supplies the final output.
   *
   * A closed turn is equally not final while the session waits on a human
   * answer: an `ask_user_question` call blocks its turn until answered, and a
   * timed question stays answerable after its foreground wait expired. While
   * any question is pending the node carries a `waitingForUser` payload, the
   * machine-side timeouts stay suspended, and the wait only settles after the
   * user's reply opened (and closed) a fresh turn.
   *
   * `subagents` and `sessionProjections` are optional host services: without
   * the former the wait degrades to the previous "first closed turn"
   * behavior, without the latter only the foreground wait of a question is
   * detected (a timed question that already expired its wait is not).
   */
  async waitForTurn(session, sessionId, startSeq, run, node) {
    return new Promise((resolve, reject) => {
      let finished = false
      let sawTurnStart = false
      let turnStartedAt = 0
      let checking = false
      let degradedLogged = false
      let projectionsLogged = false
      let waitingLogged = false
      let waitingSince = 0
      let off
      let timer
      const startedAt = Date.now()
      const outcomeNow = () => readTurnOutcome(session, startSeq)
      const subagents = () => (typeof this.ctx.get === 'function' ? this.ctx.get('subagents') : undefined)
      const projections = () => (typeof this.ctx.get === 'function' ? this.ctx.get('sessionProjections') : undefined)
      const hasNode = () => run !== undefined && run !== null && node !== undefined && node !== null
      /** Report once when child-work detection degrades; silence would hide the bug. */
      const logDegraded = (detail) => {
        if (degradedLogged) return
        degradedLogged = true
        if (run === undefined) return
        this.log(
          run,
          'warn',
          b(
            '宿主子代理服务不可用，任务完成判定退回「第一个结束回合」：{detail}',
            'The host subagents service is unavailable, so completion falls back to the first closed turn: {detail}',
          ),
          { detail },
        )
      }
      /** Report once when a question was asked but the projection service is missing. */
      const logProjectionsDegraded = () => {
        if (projectionsLogged) return
        projectionsLogged = true
        if (!hasNode()) return
        this.log(
          run,
          'warn',
          b(
            '宿主会话投影服务不可用，{kind}「{title}」无法感知超时后仍可回答的提问，可能在用户回答前结束',
            '{kind} "{title}": the host session projection service is unavailable, so questions that stay answerable after their wait expires are invisible and the node may finish before the user answers',
          ),
          { kind: nodeKind(node), title: node.title },
          node.id,
          node.title,
        )
      }
      /**
       * Refresh this node's waiting-for-user view: the pending question batch
       * on the run node state plus one log line per waiting episode.
       * @returns the questions the session is currently waiting on.
       */
      const refreshWaiting = () => {
        const scan = scanTaskEvents(session, startSeq)
        if (scan.sawAskCall && projections() === undefined) logProjectionsDegraded()
        const waiting = combineWaiting(scan, projections(), session)
        if (!hasNode()) return waiting
        const state = run.nodes[node.id]
        if (waiting.length > 0) {
          if (!waitingLogged) {
            waitingLogged = true
            waitingSince = Date.now()
            const first = waiting[0]?.questions?.[0]
            this.log(
              run,
              'info',
              first?.question
                ? b(
                    '{kind}「{title}」等待用户回复：{question}',
                    '{kind} "{title}" is waiting for the user to reply: {question}',
                  )
                : b('{kind}「{title}」等待用户回复', '{kind} "{title}" is waiting for the user to reply'),
              { kind: nodeKind(node), title: node.title, question: first?.question },
              node.id,
              node.title,
            )
          }
          if (state !== undefined) {
            state.waitingForUser = {
              since: waitingSince,
              questions: waiting.flatMap((row) => row.questions ?? []).slice(0, MAX_WAITING_QUESTIONS),
            }
          }
        } else if (waitingLogged) {
          waitingLogged = false
          if (state !== undefined) state.waitingForUser = null
          this.log(
            run,
            'info',
            b('{kind}「{title}」的用户已回复，继续执行', '{kind} "{title}": the user replied, continuing'),
            { kind: nodeKind(node), title: node.title },
            node.id,
            node.title,
          )
        }
        return waiting
      }
      // Seed the per-turn clock from a turn/start that fired before this wait
      // registered its listener, so a fast first turn still gets the documented
      // per-turn timeout instead of only the global cap.
      try {
        for (const event of session.snapshotEvents()) {
          if (typeof event?.seq !== 'number' || event.seq <= startSeq) continue
          if (event.type !== 'turn/start') continue
          sawTurnStart = true
          turnStartedAt = typeof event.time === 'number' ? event.time : Date.now()
        }
      } catch {
        /* the poll fallback seeds the clock instead */
      }
      const finish = (callback, value) => {
        if (finished) return
        finished = true
        clearInterval(timer)
        if (hasNode()) {
          const state = run.nodes[node.id]
          if (state !== undefined) state.waitingForUser = null
        }
        try {
          off?.()
        } catch {
          /* listener already gone */
        }
        callback(value)
      }
      const lifecycleCancelled = () =>
        run !== undefined &&
        ((run.stopRequested === true && run.stopMode === 'cancel-tasks') ||
          (run.terminated === true && run.terminatedPolicy === 'cancel-tasks'))
      const stopSession = () => {
        const agent = this.ctx.agents.get(sessionId)
        try {
          this.ctx.sessionController.cancel({ sessionId })
        } catch {
          /* best effort */
        }
        const service = subagents()
        if (agent !== undefined && typeof service?.drainDescendants === 'function') {
          Promise.resolve()
            .then(() => service.drainDescendants([agent]))
            .catch(() => {})
        }
      }
      const cancelWait = () => {
        stopSession()
        finish(reject, bilingualError(b('任务已被终止', 'The task was terminated')))
      }
      const checkCompletion = async () => {
        if (finished || checking) return
        const agent = this.ctx.agents.get(sessionId)
        if (agent !== undefined && agent.status !== 'idle') return
        const outcome = outcomeNow()
        if (outcome === undefined) return
        // A failed/aborted turn is final; do not keep waiting for child work
        // that the closed turn will no longer consume. Stop whatever it left
        // running so the failed node does not orphan background descendants.
        if (outcome.reasonKind !== 'completed') {
          stopSession()
          finish(resolve, outcome)
          return
        }
        // A completed turn is not final while the session still waits on the
        // user: the reply opens a new turn whose outcome must replace this
        // one, so keep waiting instead of settling with the interim reply.
        if (refreshWaiting().length > 0) return
        if (agent === undefined) {
          finish(resolve, outcome)
          return
        }
        const observedSeq = session.seq
        checking = true
        let joined = false
        try {
          // Accept both host APIs: the documented waitForChildren() and the
          // current host's waitForTreeWork(). A blocking waitForTreeWork returns
          // only after the children settle, so one extra completion check follows.
          const child = await checkChildWork(subagents(), agent)
          joined = child.joinedWork
          if (child.degraded !== undefined) logDegraded(child.degraded)
        } finally {
          checking = false
        }
        if (finished) return
        // A cancel that landed while waitForChildren was pending must win over
        // a child settlement that happens to complete in the same poll window.
        if (lifecycleCancelled()) {
          cancelWait()
          return
        }
        const latest = outcomeNow()
        if (latest === undefined) return
        const live = this.ctx.agents.get(sessionId)
        if (live === undefined || (!joined && live.status === 'idle' && session.seq === observedSeq)) {
          finish(resolve, latest)
        }
      }
      off = this.ctx.on?.('session/event', (eventSession, event) => {
        if (eventSession?.id !== sessionId) return
        if (event?.type === 'turn/start') {
          sawTurnStart = true
          turnStartedAt = Date.now()
        }
        if (event?.type === 'turn/end' && typeof event.seq === 'number' && event.seq > startSeq) {
          void checkCompletion()
        }
      })
      timer = setInterval(() => {
        if (finished) return
        if (lifecycleCancelled()) {
          cancelWait()
          return
        }
        const agent = this.ctx.agents.get(sessionId)
        const idle = agent === undefined || agent.status !== 'running'
        if (!sawTurnStart && agent?.status === 'running') {
          sawTurnStart = true
          turnStartedAt = Date.now()
        }
        const waiting = refreshWaiting()
        const ended = hasClosedTurn(session, startSeq)
        if (!ended && !sawTurnStart && idle && Date.now() - startedAt > START_GRACE_MS) {
          finish(
            reject,
            bilingualError(
              b(
                '任务未能开始执行：会话处于空闲状态且没有新的轮次',
                'The task never started: the session is idle and no new turn appeared',
              ),
            ),
          )
          return
        }
        if (ended) void checkCompletion()
        // While the session waits on the human, the machine-side timeouts
        // stay suspended: only an explicit stop can end the wait.
        if (waiting.length > 0) return
        if (sawTurnStart && idle && turnStartedAt > 0 && Date.now() - turnStartedAt > NODE_TIMEOUT_MS) {
          stopSession()
          const minutes = Math.round(NODE_TIMEOUT_MS / 60000)
          finish(
            reject,
            bilingualError(
              b(`任务超时（超过 ${minutes} 分钟），已请求终止`, `The task timed out after ${minutes} minutes; cancellation was requested`),
            ),
          )
          return
        }
        if (Date.now() - startedAt > NODE_TIMEOUT_MS + START_GRACE_MS) {
          finish(reject, bilingualError(b('任务等待超时', 'Waiting for the task timed out')))
        }
      }, 250)
      if (typeof timer.unref === 'function') timer.unref()
    })
  }
}
