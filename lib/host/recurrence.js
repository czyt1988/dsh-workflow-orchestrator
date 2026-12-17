/**
 * Recurrence helpers for timer nodes.
 *
 * A timer node carries one of four modes:
 *
 *   - `once`:     one absolute instant (`at`, epoch milliseconds);
 *   - `daily`:    one local wall-clock time per day (`time`, `"HH:mm"`);
 *   - `weekly`:   one local wall-clock time on selected weekdays
 *                 (`weekdays`, ISO 1 = Monday … 7 = Sunday);
 *   - `interval`: a fixed number of minutes after the previous trigger
 *                 (`intervalMinutes`).
 *
 * All computations use the host machine's local time zone, exactly like the
 * user's `datetime-local` inputs in the panel, so a "daily 03:00" timer fires
 * at 03:00 local time across DST changes. Pure functions only, so the engine,
 * the scheduler and the unit tests share one definition of "next trigger".
 */
import { b, renderText } from './text.js'

/** Modes accepted by a timer payload. */
export const TIMER_MODES = Object.freeze(['once', 'daily', 'weekly', 'interval'])

/** Local weekday label used by Chinese descriptions (ISO: 1 = Monday). */
const WEEKDAY_LABELS = Object.freeze(['周一', '周二', '周三', '周四', '周五', '周六', '周日'])

/** Weekday label used by English descriptions (ISO: 1 = Monday). */
const WEEKDAY_LABELS_EN = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])

/** Minutes in one day. */
const MINUTES_PER_DAY = 24 * 60

/** Milliseconds in one day. */
const MS_PER_MINUTE = 60 * 1000

/**
 * Parse one `"HH:mm"` wall-clock value.
 * @param {unknown} value - candidate text.
 * @returns {{ hours: number, minutes: number } | undefined} parsed time.
 */
export function parseClockTime(value) {
  if (typeof value !== 'string') return undefined
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (match === null) return undefined
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

/** Format a wall-clock time as `"HH:mm"`, falling back to `"03:00"`. */
export function formatClockTime(value) {
  const parsed = parseClockTime(value)
  if (parsed === undefined) return '03:00'
  return `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`
}

/** Minutes since local midnight for one parsed clock time. */
function clockMinutes(time) {
  return time.hours * 60 + time.minutes
}

/** Local weekday of one timestamp, ISO style (1 = Monday … 7 = Sunday). */
export function isoWeekday(timestamp) {
  const day = new Date(timestamp).getDay()
  return day === 0 ? 7 : day
}

/**
 * The next local-midnight-based occurrence of a wall clock after `from`.
 * @param {number} from - reference instant (ms).
 * @param {string} time - `"HH:mm"`.
 * @returns {number | undefined} the next instant strictly after `from`.
 */
function nextDailyOccurrence(from, time) {
  const parsed = parseClockTime(time)
  if (parsed === undefined) return undefined
  const candidate = new Date(from)
  candidate.setHours(parsed.hours, parsed.minutes, 0, 0)
  if (candidate.getTime() <= from) candidate.setDate(candidate.getDate() + 1)
  return candidate.getTime()
}

/**
 * The next occurrence of a weekly timer after `from`.
 * @param {number} from - reference instant (ms).
 * @param {string} time - `"HH:mm"`.
 * @param {number[]} weekdays - ISO weekdays, 1 = Monday … 7 = Sunday.
 * @returns {number | undefined} the next instant strictly after `from`.
 */
function nextWeeklyOccurrence(from, time, weekdays) {
  const parsed = parseClockTime(time)
  if (parsed === undefined) return undefined
  const days = Array.isArray(weekdays) && weekdays.length > 0 ? weekdays : [1, 2, 3, 4, 5, 6, 7]
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(from)
    candidate.setDate(candidate.getDate() + offset)
    candidate.setHours(parsed.hours, parsed.minutes, 0, 0)
    if (candidate.getTime() <= from) continue
    if (!days.includes(isoWeekday(candidate.getTime()))) continue
    return candidate.getTime()
  }
  return undefined
}

/**
 * The next trigger instant of one timer payload after `from`.
 *
 * `interval` counts from `from` (the previous trigger or the moment the node
 * started waiting); the other modes are wall-clock aligned.
 * @param {object} timer - sanitized timer payload.
 * @param {number} from - reference instant (ms).
 * @returns {number | undefined} next trigger instant, or undefined when the
 *   payload cannot be scheduled (invalid time, or a one-shot without `at`).
 */
export function nextOccurrence(timer, from) {
  if (timer === null || typeof timer !== 'object') return undefined
  const reference = Number.isFinite(from) ? from : Date.now()
  if (timer.mode === 'once') {
    return Number.isFinite(timer.at) ? timer.at : undefined
  }
  if (timer.mode === 'interval') {
    const minutes = Number(timer.intervalMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) return undefined
    return reference + minutes * MS_PER_MINUTE
  }
  if (timer.mode === 'weekly') {
    return nextWeeklyOccurrence(reference, timer.time, timer.weekdays)
  }
  return nextDailyOccurrence(reference, timer.time)
}

/**
 * One `"YYYY-MM-DD HH:mm"` rendering of a local instant, used by run logs and
 * the panel's "next trigger" hints.
 * @param {number} timestamp - epoch milliseconds.
 * @param {string} [locale] - active locale tag; selects the invalid-time text.
 * @returns {string} local date and time, or the "unknown time" text when invalid.
 */
export function formatDateTime(timestamp, locale = 'zh') {
  if (!Number.isFinite(timestamp)) {
    return typeof locale === 'string' && locale.toLowerCase().startsWith('en') ? 'unknown time' : '未知时间'
  }
  const date = new Date(timestamp)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Whether a timer repeats forever. Periodic timers are the ones the panel
 * warns about: a workflow whose entry timer is periodic starts itself again
 * and again, and each run costs tokens.
 * @param {object} timer - sanitized timer payload.
 * @returns {boolean} true for daily/weekly/interval timers.
 */
export function timerIsPeriodic(timer) {
  return timer !== null && typeof timer === 'object' && timer.mode !== 'once'
}

/**
 * Bilingual timer description used in logs and the node cards.
 * @param {object} timer - sanitized timer payload.
 * @returns {{ zh: string, en: string }} description in both languages.
 */
export function describeTimerText(timer) {
  if (timer === null || typeof timer !== 'object') return b('定时节点', 'timer node')
  if (timer.mode === 'once') {
    return Number.isFinite(timer.at)
      ? b(`一次性 · ${formatDateTime(timer.at)}`, `once · ${formatDateTime(timer.at, 'en')}`)
      : b('一次性 · 时间未设置', 'once · time not set')
  }
  if (timer.mode === 'interval') {
    const minutes = Number(timer.intervalMinutes)
    const value = Number.isFinite(minutes) ? minutes : 60
    if (value >= 60 && value % 60 === 0) {
      const hours = value / 60
      return b(`每 ${hours} 小时`, `every ${hours} hour${hours === 1 ? '' : 's'}`)
    }
    return b(`每 ${value} 分钟`, `every ${value} minute${value === 1 ? '' : 's'}`)
  }
  const clock = formatClockTime(timer.time)
  if (timer.mode === 'weekly') {
    const selected = Array.isArray(timer.weekdays) && timer.weekdays.length > 0
      ? [...timer.weekdays].sort((left, right) => left - right)
      : []
    const days = selected.length > 0 ? selected.map((day) => WEEKDAY_LABELS[day - 1] ?? '').join('、') : '未选择星期'
    const daysEn = selected.length > 0 ? selected.map((day) => WEEKDAY_LABELS_EN[day - 1] ?? '').join(', ') : 'no weekdays selected'
    return b(`每周 ${days} ${clock}`, `weekly on ${daysEn} at ${clock}`)
  }
  return b(`每天 ${clock}`, `daily at ${clock}`)
}

/**
 * Human readable timer description used in logs and the node cards.
 * @param {object} timer - sanitized timer payload.
 * @returns {string} simplified Chinese description.
 */
export function describeTimer(timer) {
  return renderText(describeTimerText(timer), undefined, 'zh')
}

/**
 * Validate one sanitized timer payload; returns bilingual problems.
 * @param {object} timer - sanitized timer payload.
 * @param {number} now - current instant, used to reject a one-shot in the past.
 * @param {{ allowPastOnce?: boolean }} [options] - the scheduler accepts a
 *   one-shot whose instant just passed (it is inside the catch-up window), so
 *   it validates with `allowPastOnce: true`.
 * @returns {Array<{ zh: string, en: string }>} problems for `validateWorkflow`.
 */
export function timerValidationIssues(timer, now = Date.now(), options = {}) {
  const problems = []
  if (timer === null || typeof timer !== 'object') {
    return [b('定时配置缺失', 'the timer configuration is missing')]
  }
  if (timer.mode === 'once') {
    if (!Number.isFinite(timer.at)) {
      problems.push(b('一次性触发时间未设置', 'the one-shot trigger time is not set'))
    } else if (options.allowPastOnce !== true && timer.at <= now - 60 * 1000) {
      problems.push(
        b(
          '一次性触发时间已过去，请改为未来的时间或切换为周期重复',
          'the one-shot trigger time is in the past; pick a future time or switch to a repeating mode',
        ),
      )
    }
  } else if (timer.mode === 'daily') {
    if (parseClockTime(timer.time) === undefined) {
      problems.push(b('每日触发时间格式无效（应为 HH:mm）', 'the daily trigger time is invalid (expected HH:mm)'))
    }
  } else if (timer.mode === 'weekly') {
    if (parseClockTime(timer.time) === undefined) {
      problems.push(b('每周触发时间格式无效（应为 HH:mm）', 'the weekly trigger time is invalid (expected HH:mm)'))
    }
    if (!Array.isArray(timer.weekdays) || timer.weekdays.length === 0) {
      problems.push(b('每周触发需要至少选择一天', 'a weekly trigger needs at least one weekday'))
    }
  } else if (timer.mode === 'interval') {
    const minutes = Number(timer.intervalMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) {
      problems.push(b('重复间隔必须大于 0 分钟', 'the repeat interval must be greater than 0 minutes'))
    } else if (minutes > 7 * MINUTES_PER_DAY) {
      problems.push(b('重复间隔不能超过 7 天', 'the repeat interval cannot exceed 7 days'))
    }
  } else {
    problems.push(b('未知的定时模式', 'unknown timer mode'))
  }
  return problems
}

/**
 * Validate one sanitized timer payload; returns the Chinese problems.
 * @param {object} timer - sanitized timer payload.
 * @param {number} now - current instant, used to reject a one-shot in the past.
 * @param {{ allowPastOnce?: boolean }} [options] - validation options.
 * @returns {string[]} problems for `validateWorkflow`.
 */
export function timerValidationProblems(timer, now = Date.now(), options = {}) {
  return timerValidationIssues(timer, now, options).map((issue) => issue.zh)
}
