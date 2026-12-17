/**
 * Action node catalog and executor.
 *
 * An action node owns no task session. When the run reaches it the engine calls
 * `executeActionReal`, which performs exactly one OS/network side effect:
 *
 *   - shutdown / restart / sleep / lock: power and session control, with a
 *     configurable grace delay so a mistaken run can still be cancelled;
 *   - cancel-shutdown: cancels a pending shutdown/restart (`shutdown /a`);
 *   - open-url / open-path: opens a browser URL or a file/folder;
 *   - run-command: runs a user command through the platform shell;
 *   - http-request: sends one HTTP request and records the response status;
 *   - log: writes the configured line to the run log (a safe placeholder).
 *
 * Every action is `dryRun`-able: when `dryRun` is true the executor performs no
 * side effect at all, only reporting what it would do. New action nodes default
 * to `dryRun: true`, so a user must deliberately disable it before a workflow
 * can shut down the machine.
 */
import { spawn } from 'node:child_process'
import { b, renderText, bilingualError } from './text.js'

/** Kinds the action node understands, in the order the inspector lists them. */
export const ACTION_KINDS = Object.freeze([
  'shutdown',
  'restart',
  'sleep',
  'lock',
  'cancel-shutdown',
  'open-url',
  'open-path',
  'run-command',
  'http-request',
  'log',
])

/** Labels rendered by the inspector select and the node card. */
const ACTION_LABELS = Object.freeze({
  shutdown: '自动关机',
  restart: '自动重启',
  sleep: '进入睡眠',
  lock: '锁定屏幕',
  'cancel-shutdown': '取消已计划的关机/重启',
  'open-url': '打开网址',
  'open-path': '打开文件或文件夹',
  'run-command': '运行自定义命令',
  'http-request': '发送 HTTP 请求',
  log: '只写一条日志（安全占位）',
})

/** English labels rendered by the English panel and run log. */
const ACTION_LABELS_EN = Object.freeze({
  shutdown: 'Shut down the computer',
  restart: 'Restart the computer',
  sleep: 'Sleep',
  lock: 'Lock the screen',
  'cancel-shutdown': 'Cancel a scheduled shutdown/restart',
  'open-url': 'Open a URL',
  'open-path': 'Open a file or folder',
  'run-command': 'Run a custom command',
  'http-request': 'Send an HTTP request',
  log: 'Log one line (safe placeholder)',
})

/** Short bilingual label for one action kind. */
function kindLabelText(kind) {
  return b(ACTION_LABELS[kind] ?? '未知动作', ACTION_LABELS_EN[kind] ?? 'Unknown action')
}

/** Format a millisecond delay as a whole number of seconds. */
function delaySeconds(action) {
  const value = Number(action?.delaySeconds)
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 60
}

/** Clip one text value for display. */
function clip(text, max) {
  const value = typeof text === 'string' ? text.trim() : ''
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

/**
 * Bilingual description used by logs, the node card and the run history
 * summary.
 * @param {object} action - sanitized action payload.
 * @returns {{ zh: string, en: string }} description in both languages.
 */
export function describeActionText(action) {
  const source = action !== null && typeof action === 'object' ? action : {}
  const kind = source.kind
  switch (kind) {
    case 'shutdown':
      return b(`自动关机（${delaySeconds(source)} 秒后）`, `Shut down in ${delaySeconds(source)} seconds`)
    case 'restart':
      return b(`自动重启（${delaySeconds(source)} 秒后）`, `Restart in ${delaySeconds(source)} seconds`)
    case 'sleep':
      return b('进入睡眠', 'Sleep')
    case 'lock':
      return b('锁定屏幕', 'Lock the screen')
    case 'cancel-shutdown':
      return b('取消已计划的关机/重启', 'Cancel a scheduled shutdown/restart')
    case 'open-url':
      return b(
        `打开网址 ${clip(source.url, 80) || '（未填写）'}`,
        `Open the URL ${clip(source.url, 80) || '(not set)'}`,
      )
    case 'open-path':
      return b(
        `打开 ${clip(source.path, 80) || '（未填写路径）'}`,
        `Open ${clip(source.path, 80) || '(path not set)'}`,
      )
    case 'run-command':
      return b(
        `运行命令 ${clip(source.command, 60) || '（未填写）'}`,
        `Run the command ${clip(source.command, 60) || '(not set)'}`,
      )
    case 'http-request':
      return b(
        `发送 ${source.method ?? 'GET'} 请求 ${clip(source.url, 80) || '（未填写）'}`,
        `Send an HTTP ${source.method ?? 'GET'} request to ${clip(source.url, 80) || '(not set)'}`,
      )
    case 'log':
      return b(
        `写入日志：${clip(source.text, 60) || '动作节点已执行'}`,
        `Write to the log: ${clip(source.text, 60) || 'action node executed'}`,
      )
    default:
      return b('未知动作', 'Unknown action')
  }
}

/**
 * One human-readable description used by logs, the node card and the run
 * history summary.
 * @param {object} action - sanitized action payload.
 * @returns {string} simplified Chinese description.
 */
export function describeAction(action) {
  return renderText(describeActionText(action), undefined, 'zh')
}

/** Whether one URL is an absolute http(s) URL. */
function isHttpUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') return false
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Validate one sanitized action payload; returns bilingual problems.
 * @param {object} action - sanitized action payload.
 * @returns {Array<{ zh: string, en: string }>} problems for `validateWorkflow`.
 */
export function actionValidationIssues(action) {
  if (action === null || typeof action !== 'object') {
    return [b('动作配置缺失', 'the action configuration is missing')]
  }
  if (!ACTION_KINDS.includes(action.kind)) return [b('未知的动作类型', 'unknown action kind')]
  const problems = []
  if (action.kind === 'open-url' || action.kind === 'http-request') {
    if (!isHttpUrl(action.url)) {
      problems.push(
        b('需要填写以 http:// 或 https:// 开头的有效网址', 'a valid URL starting with http:// or https:// is required'),
      )
    }
  }
  if (action.kind === 'open-path' && (typeof action.path !== 'string' || action.path.trim() === '')) {
    problems.push(b('需要填写要打开的文件或文件夹路径', 'a file or folder path to open is required'))
  }
  if (action.kind === 'run-command' && (typeof action.command !== 'string' || action.command.trim() === '')) {
    problems.push(b('需要填写要运行的命令', 'a command to run is required'))
  }
  if (action.kind === 'http-request' && !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(action.method)) {
    problems.push(
      b(
        'HTTP 方法只能是 GET / POST / PUT / PATCH / DELETE',
        'the HTTP method must be one of GET / POST / PUT / PATCH / DELETE',
      ),
    )
  }
  if (action.kind === 'http-request' && action.method === 'GET' && typeof action.body === 'string' && action.body.trim() !== '') {
    problems.push(
      b('GET 请求不能带请求体，请改用 POST/PUT/PATCH', 'a GET request cannot carry a body; use POST/PUT/PATCH instead'),
    )
  }
  if ((action.kind === 'shutdown' || action.kind === 'restart') && !(delaySeconds(action) >= 10)) {
    problems.push(b('关机/重启的缓冲时间至少 10 秒', 'the shutdown/restart grace delay must be at least 10 seconds'))
  }
  return problems
}

/**
 * Validate one sanitized action payload; returns the Chinese problems.
 * @param {object} action - sanitized action payload.
 * @returns {string[]} problems for `validateWorkflow`.
 */
export function actionValidationProblems(action) {
  return actionValidationIssues(action).map((problem) => problem.zh)
}

/** One promise-friendly wait that honours an abort signal. */
function wait(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve()
      return
    }
    const timer = setTimeout(finish, Math.max(0, ms))
    if (typeof timer.unref === 'function') timer.unref()
    function finish() {
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', finish)
      resolve()
    }
    signal?.addEventListener?.('abort', finish, { once: true })
  })
}

/**
 * Run one child process, capture its bounded output and settle on exit.
 * @param {string} command - executable name.
 * @param {string[]} args - argv style arguments.
 * @param {{ signal?: AbortSignal, cwd?: string, timeoutMs?: number }} options - execution limits.
 * @returns {Promise<{ code: number | null, stdout: string, stderr: string }>} process outcome.
 */
function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      signal: options.signal,
    })
    let stdout = ''
    let stderr = ''
    const cap = (current, chunk) => (current.length >= 4000 ? current : (current + String(chunk)).slice(0, 4000))
    child.stdout?.on('data', (chunk) => {
      stdout = cap(stdout, chunk)
    })
    child.stderr?.on('data', (chunk) => {
      stderr = cap(stderr, chunk)
    })
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 60_000
    // A timeout of 0 means "no process deadline": power transitions (sleep /
    // lock) can block for as long as the machine is suspended.
    const timer = options.timeoutMs === 0
      ? undefined
      : setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {
            /* already gone */
          }
        }, timeoutMs)
    if (typeof timer?.unref === 'function') timer.unref()
    child.on('error', (error) => {
      if (timer !== undefined) clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      if (timer !== undefined) clearTimeout(timer)
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() })
    })
  })
}

/**
 * Throw when a process failed, carrying its stderr for the run log.
 * @param {{ code: number | null, stdout: string, stderr: string }} result - process outcome.
 * @param {{ zh: string, en: string }} label - bilingual action label.
 */
function ensureSucceeded(result, label) {
  if (result.code === 0) return
  const detail = result.stderr || result.stdout || `退出码 ${result.code}`
  throw bilingualError(b(`${label.zh}失败：${detail}`, `${label.en} failed: ${detail}`))
}

/** Wrap one bilingual summary as the executor result. */
function actionResult(summary) {
  return { summary: summary.zh, summaryEn: summary.en }
}

/** Run one shell command through the platform's default shell. */
async function runShellCommand(action, signal) {
  const command = typeof action.command === 'string' ? action.command.trim() : ''
  const timeoutMs = Number(action.timeoutSeconds) * 1000
  const cwd = typeof action.cwd === 'string' && action.cwd.trim() !== '' ? action.cwd.trim() : undefined
  const result = process.platform === 'win32'
    ? await runProcess('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { cwd, signal, timeoutMs })
    : await runProcess(process.env.SHELL ?? 'bash', ['-lc', command], { cwd, signal, timeoutMs })
  ensureSucceeded(result, b('运行命令', 'Running the command'))
  return result.stdout === ''
    ? b('命令执行成功（无输出）', 'The command succeeded with no output')
    : b(`命令输出：${result.stdout}`, `Command output: ${result.stdout}`)
}

/**
 * Read at most `maxChars` of a response body. The action must never buffer an
 * unbounded response (a misconfigured URL can stream gigabytes) so the body
 * stream is cancelled once enough text is collected.
 * @param {Response} response - fetch response.
 * @param {number} maxChars - stop threshold.
 * @returns {Promise<string>} bounded response text.
 */
async function readBoundedText(response, maxChars = 4000) {
  const body = response.body
  if (body !== null && body !== undefined && typeof body.getReader === 'function') {
    const reader = body.getReader()
    const decoder = typeof TextDecoder === 'function' ? new TextDecoder() : undefined
    let text = ''
    try {
      while (text.length < maxChars) {
        const chunk = await reader.read()
        if (chunk.done === true) break
        const piece = decoder === undefined ? String(chunk.value) : decoder.decode(chunk.value, { stream: true })
        text += piece
      }
    } catch {
      /* a broken stream still yields the text read so far */
    } finally {
      try {
        await reader.cancel()
      } catch {
        /* already closed */
      }
    }
    return text.length > maxChars ? text.slice(0, maxChars) : text
  }
  const text = await response.text().catch(() => '')
  return text.length > maxChars ? text.slice(0, maxChars) : text
}

/** One HTTP request through the built-in fetch. */
async function runHttpRequest(action, signal) {
  const url = typeof action.url === 'string' ? action.url.trim() : ''
  const method = typeof action.method === 'string' ? action.method : 'GET'
  const timeoutMs = Math.max(1, Number(action.timeoutSeconds) || 60) * 1000
  const timeoutSignal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
  const signals = [signal, timeoutSignal].filter((entry) => entry !== undefined)
  const combined = typeof AbortSignal.any === 'function' && signals.length > 0 ? AbortSignal.any(signals) : signals[0]
  const init = { method, signal: combined, headers: {} }
  const canHaveBody = method !== 'GET' && method !== 'HEAD'
  if (canHaveBody && typeof action.body === 'string' && action.body !== '') {
    init.body = action.body
    init.headers['content-type'] = 'application/json; charset=utf-8'
  }
  const response = await fetch(url, init)
  const clipped = clip(await readBoundedText(response), 2000)
  if (!response.ok) {
    throw bilingualError(
      b(
        `HTTP 请求失败：${response.status} ${response.statusText}${clipped === '' ? '' : `：${clipped}`}`,
        `HTTP request failed: ${response.status} ${response.statusText}${clipped === '' ? '' : `: ${clipped}`}`,
      ),
    )
  }
  return b(
    `HTTP ${response.status}${clipped === '' ? '' : `：${clipped}`}`,
    `HTTP ${response.status}${clipped === '' ? '' : `: ${clipped}`}`,
  )
}

/** Platform-specific immediate shutdown/restart/sleep/lock command. */
async function runPowerAction(action, signal) {
  const kind = action.kind
  const seconds = delaySeconds(action)
  const message = typeof action.message === 'string' && action.message.trim() !== ''
    ? clip(action.message, 200)
    : 'DSH 工作流编排：任务已完成'
  const platform = process.platform
  if (platform === 'win32') {
    if (kind === 'shutdown') {
      const result = await runProcess('shutdown.exe', ['/s', '/t', String(seconds), '/c', message], { signal, timeoutMs: 15_000 })
      ensureSucceeded(result, b('计划关机', 'Scheduling the shutdown'))
      return b(
        `已请求在 ${seconds} 秒后关机（可用「取消已计划的关机/重启」动作或 shutdown /a 取消）`,
        `Requested shutdown in ${seconds} seconds (cancel with the "cancel a scheduled shutdown/restart" action or shutdown /a)`,
      )
    }
    if (kind === 'restart') {
      const result = await runProcess('shutdown.exe', ['/r', '/t', String(seconds), '/c', message], { signal, timeoutMs: 15_000 })
      ensureSucceeded(result, b('计划重启', 'Scheduling the restart'))
      return b(
        `已请求在 ${seconds} 秒后重启（可用「取消已计划的关机/重启」动作或 shutdown /a 取消）`,
        `Requested restart in ${seconds} seconds (cancel with the "cancel a scheduled shutdown/restart" action or shutdown /a)`,
      )
    }
    if (kind === 'sleep') {
      const result = await runProcess('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], { signal, timeoutMs: 0 })
      ensureSucceeded(result, b('进入睡眠', 'Entering sleep'))
      return b('已请求进入睡眠', 'Requested sleep')
    }
    const result = await runProcess('rundll32.exe', ['user32.dll,LockWorkStation'], { signal, timeoutMs: 0 })
    ensureSucceeded(result, b('锁定屏幕', 'Locking the screen'))
    return b('已锁定屏幕', 'Screen locked')
  }
  // Non-Windows hosts honour the grace delay locally, then run the immediate command.
  if (kind === 'shutdown' || kind === 'restart') await wait(seconds * 1000, signal)
  if (signal?.aborted === true) throw bilingualError(b('动作已取消', 'The action was cancelled'))
  if (platform === 'darwin') {
    if (kind === 'shutdown') {
      ensureSucceeded(await runProcess('osascript', ['-e', 'tell application "System Events" to shut down'], { signal }), b('关机', 'Shutting down'))
      return b('已请求关机', 'Requested shutdown')
    }
    if (kind === 'restart') {
      ensureSucceeded(await runProcess('osascript', ['-e', 'tell application "System Events" to restart'], { signal }), b('重启', 'Restarting'))
      return b('已请求重启', 'Requested restart')
    }
    if (kind === 'sleep') {
      ensureSucceeded(await runProcess('pmset', ['sleepnow'], { signal, timeoutMs: 0 }), b('进入睡眠', 'Entering sleep'))
      return b('已请求进入睡眠', 'Requested sleep')
    }
    ensureSucceeded(await runProcess('pmset', ['displaysleepnow'], { signal }), b('锁定屏幕', 'Locking the screen'))
    return b('已请求关闭显示器（macOS 的锁屏等价操作）', 'Requested display sleep (the macOS equivalent of locking the screen)')
  }
  if (kind === 'shutdown') {
    ensureSucceeded(await runProcess('systemctl', ['poweroff'], { signal }), b('关机', 'Shutting down'))
    return b('已请求关机', 'Requested shutdown')
  }
  if (kind === 'restart') {
    ensureSucceeded(await runProcess('systemctl', ['reboot'], { signal }), b('重启', 'Restarting'))
    return b('已请求重启', 'Requested restart')
  }
  if (kind === 'sleep') {
    ensureSucceeded(await runProcess('systemctl', ['suspend'], { signal, timeoutMs: 0 }), b('进入睡眠', 'Entering sleep'))
    return b('已请求进入睡眠', 'Requested sleep')
  }
  ensureSucceeded(await runProcess('loginctl', ['lock-session'], { signal }), b('锁定屏幕', 'Locking the screen'))
  return b('已请求锁定屏幕', 'Requested screen lock')
}

/** Cancel a pending shutdown/restart where the platform supports it. */
async function cancelPendingPowerAction(signal) {
  if (process.platform === 'win32') {
    const result = await runProcess('shutdown.exe', ['/a'], { signal, timeoutMs: 15_000 })
    ensureSucceeded(result, b('取消关机', 'Cancelling the shutdown'))
    return b('已取消已计划的关机/重启', 'Cancelled the scheduled shutdown/restart')
  }
  if (process.platform === 'darwin') {
    const result = await runProcess('killall', ['shutdown'], { signal, timeoutMs: 15_000 })
    // No pending shutdown means killall reports "no matching process"; treat it as success.
    return result.code === 0
      ? b('已取消已计划的关机/重启', 'Cancelled the scheduled shutdown/restart')
      : b('没有待取消的关机任务', 'No pending shutdown to cancel')
  }
  const result = await runProcess('shutdown', ['-c'], { signal, timeoutMs: 15_000 })
  return result.code === 0
    ? b('已取消已计划的关机/重启', 'Cancelled the scheduled shutdown/restart')
    : b('没有待取消的关机任务', 'No pending shutdown to cancel')
}

/**
 * Execute one action for real.
 * @param {{ action: object, signal?: AbortSignal }} request - action payload and cancellation signal.
 * @returns {Promise<{ summary: string, summaryEn: string }>} a short result summary for the run log.
 */
export async function executeActionReal({ action, signal }) {
  const source = action !== null && typeof action === 'object' ? action : {}
  const kind = ACTION_KINDS.includes(source.kind) ? source.kind : 'log'
  const description = describeActionText(source)
  if (source.dryRun !== false) {
    return actionResult(b(`试运行，未执行实际动作：${description.zh}`, `Dry run, no real action performed: ${description.en}`))
  }
  if (kind === 'log') {
    const text = typeof source.text === 'string' && source.text.trim() !== '' ? clip(source.text, 500) : ''
    return actionResult(
      text === ''
        ? b('动作节点日志：动作节点已执行', 'Action node log: the action node executed')
        : b(`动作节点日志：${text}`, `Action node log: ${text}`),
    )
  }
  if (kind === 'shutdown' || kind === 'restart' || kind === 'sleep' || kind === 'lock') {
    return actionResult(await runPowerAction(source, signal))
  }
  if (kind === 'cancel-shutdown') return actionResult(await cancelPendingPowerAction(signal))
  if (kind === 'open-url') {
    const url = source.url.trim()
    if (process.platform === 'win32') {
      ensureSucceeded(await runProcess('rundll32.exe', ['url.dll,FileProtocolHandler', url], { signal }), b('打开网址', 'Opening the URL'))
    } else if (process.platform === 'darwin') {
      ensureSucceeded(await runProcess('open', [url], { signal }), b('打开网址', 'Opening the URL'))
    } else {
      ensureSucceeded(await runProcess('xdg-open', [url], { signal }), b('打开网址', 'Opening the URL'))
    }
    return actionResult(b(`已请求打开网址 ${url}`, `Requested to open the URL ${url}`))
  }
  if (kind === 'open-path') {
    const target = source.path.trim()
    if (process.platform === 'win32') {
      // explorer.exe exits non-zero even on success; only spawn failure matters.
      await runProcess('explorer.exe', [target], { signal, timeoutMs: 15_000 }).catch((error) => {
        throw bilingualError(
          b(`打开路径失败：${error?.message ?? error}`, `Failed to open the path: ${error?.message ?? error}`),
        )
      })
    } else if (process.platform === 'darwin') {
      ensureSucceeded(await runProcess('open', [target], { signal }), b('打开路径', 'Opening the path'))
    } else {
      ensureSucceeded(await runProcess('xdg-open', [target], { signal }), b('打开路径', 'Opening the path'))
    }
    return actionResult(b(`已请求打开 ${target}`, `Requested to open ${target}`))
  }
  if (kind === 'run-command') return actionResult(await runShellCommand(source, signal))
  if (kind === 'http-request') return actionResult(await runHttpRequest(source, signal))
  const label = kindLabelText(kind)
  return actionResult(b(`${label.zh}：没有可执行的具体动作`, `${label.en}: there is no concrete action to execute`))
}
