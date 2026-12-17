/**
 * Bilingual text tests.
 *
 * Two halves are covered:
 *
 *   - the host's bilingual text helpers plus the messages the engine writes
 *     into a run (`message` stays the Simplified-Chinese canonical value, every
 *     host-authored string also carries its English variant);
 *   - the browser half's translation table: every `t('…')` key in `lib/client.js`
 *     must have an English entry, and no Chinese source copy may survive outside
 *     the table (which is what makes the panel English-complete).
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { b, renderText, textPair, bilingualError, errorText, joinTexts } from '../lib/host/text.js'
import { WorkflowEngine, validateWorkflow, workflowIssues } from '../lib/host/engine.js'
import { timerValidationIssues } from '../lib/host/recurrence.js'
import { actionValidationIssues } from '../lib/host/actions.js'

const CLIENT_FILE = 'lib/client.js'

// ---------------------------------------------------------------------------
// host text helpers
// ---------------------------------------------------------------------------

test('renderText fills placeholders per language and resolves nested pairs', () => {
  const text = b('{kind}「{title}」开始执行', '{kind} "{title}" started')
  assert.equal(renderText(text, { kind: b('任务', 'Task'), title: 'A' }, 'zh'), '任务「A」开始执行')
  assert.equal(renderText(text, { kind: b('任务', 'Task'), title: 'A' }, 'en'), 'Task "A" started')
  // An unknown key stays visible instead of becoming an empty string.
  assert.equal(renderText(b('{missing}', '{missing}'), {}, 'en'), '{missing}')
})

test('textPair returns the Chinese canonical text beside its English variant', () => {
  assert.deepEqual(textPair(b('共 {count} 个节点', '{count} nodes'), { count: 3 }), {
    message: '共 3 个节点',
    messageEn: '3 nodes',
  })
})

test('bilingualError keeps the Chinese message and attaches the English one', () => {
  const error = bilingualError(b('工作流不存在', 'The workflow does not exist'))
  assert.equal(error.message, '工作流不存在')
  assert.equal(error.messageEn, 'The workflow does not exist')
})

test('errorText preserves an English variant and mirrors anything else', () => {
  const bilingual = errorText(bilingualError(b('任务失败', 'The task failed')))
  assert.deepEqual({ zh: bilingual.zh, en: bilingual.en }, { zh: '任务失败', en: 'The task failed' })

  const plain = errorText(new Error('boom'))
  assert.deepEqual({ zh: plain.zh, en: plain.en }, { zh: 'boom', en: 'boom' })
})

test('joinTexts uses the separator of the active language', () => {
  const issues = [b('甲', 'alpha'), b('乙', 'beta')]
  assert.equal(joinTexts(issues, 'zh'), '甲；乙')
  assert.equal(joinTexts(issues, 'en'), 'alpha; beta')
})

// ---------------------------------------------------------------------------
// validation issues
// ---------------------------------------------------------------------------

function cyclicWorkflow() {
  return {
    id: 'wf-cycle',
    name: '环路',
    nodes: [
      { id: 'a', type: 'task', title: 'A', x: 0, y: 0, task: { prompt: 'a' } },
      { id: 'b', type: 'task', title: 'B', x: 0, y: 0, task: { prompt: 'b' } },
    ],
    edges: [
      { id: 'e1', from: 'a', to: 'b' },
      { id: 'e2', from: 'b', to: 'a' },
    ],
    settings: {},
  }
}

test('workflow issues carry both languages while validateWorkflow keeps the Chinese text', () => {
  const issues = workflowIssues(cyclicWorkflow())
  assert.equal(issues.length, 1)
  assert.match(issues[0].zh, /环路/)
  assert.match(issues[0].en, /cycle/)
  assert.deepEqual(validateWorkflow(cyclicWorkflow()).length, 1)
  assert.match(validateWorkflow(cyclicWorkflow()).join(';'), /环路/)
})

test('timer and action validation expose English problems', () => {
  const timer = timerValidationIssues({ mode: 'interval', intervalMinutes: 0 })
  assert.match(timer[0].en, /greater than 0/)

  const action = actionValidationIssues({ kind: 'run-command', command: '  ' })
  assert.match(action[0].en, /command to run is required/)
})

// ---------------------------------------------------------------------------
// engine run log
// ---------------------------------------------------------------------------

function createHarness() {
  const recorded = []
  const ctx = {
    logger: { info() {}, warn() {} },
    on() {
      return () => {}
    },
    get() {
      return undefined
    },
    sessionController: { cancel() {} },
  }
  const store = {
    runs: () => recorded.slice(),
    recordRun(run) {
      recorded.push(run)
    },
    ready: () => Promise.resolve(),
    get: () => undefined,
    save: (workflow) => workflow,
  }
  const catalogs = { get: async () => ({ defaults: {} }) }
  const engine = new WorkflowEngine(ctx, store, catalogs, {
    executeTask: async ({ node }) => ({ sessionId: `s-${node.id}`, output: `${node.id} done` }),
    schedulerEnabled: false,
  })
  return { engine, recorded }
}

test('every host-authored run log line carries an English variant', async () => {
  const { engine, recorded } = createHarness()
  const workflow = {
    id: 'wf-locale',
    name: 'Localized run',
    nodes: [{ id: 'a', type: 'task', title: 'Task A', x: 0, y: 0, task: { prompt: 'run A' } }],
    edges: [],
    settings: {},
  }
  await engine.start(undefined, workflow)
  for (let attempt = 0; attempt < 200 && recorded.length === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.equal(recorded.length, 1)
  const run = recorded[0]
  assert.ok(run.log.length > 0)
  for (const entry of run.log) {
    assert.equal(typeof entry.message, 'string')
    assert.equal(typeof entry.messageEn, 'string')
    assert.notEqual(entry.messageEn, '')
  }
  const english = run.log.map((entry) => entry.messageEn).join('\n')
  assert.doesNotMatch(english, /[\u4e00-\u9fff]/)
  assert.match(english, /started/)
  assert.match(english, /completed/)
})

// ---------------------------------------------------------------------------
// browser translation table
// ---------------------------------------------------------------------------

/** The `EN_TEXT` object literal, which must stay valid JSON. */
function clientTable() {
  const source = readFileSync(CLIENT_FILE, 'utf8')
  const start = source.indexOf('/* i18n:en:start */')
  const end = source.indexOf('/* i18n:en:end */')
  assert.ok(start >= 0 && end > start, 'the client keeps the i18n:en markers')
  const block = source.slice(start, end)
  const open = block.indexOf('{')
  const close = block.lastIndexOf('}')
  assert.ok(open >= 0 && close > open, 'the client keeps one JSON translation object')
  const text = block.slice(open, close + 1)
  let parsed
  assert.doesNotThrow(() => {
    parsed = JSON.parse(text)
  }, 'the translation table is valid JSON (double quotes, no comments, no trailing commas)')
  return { source, table: parsed }
}

/** Index range of every `/* i18n:source:start *\/ … end *\/` table region. */
function sourceBlocks(source) {
  const blocks = []
  const pattern = /\/\* i18n:source:start \*\/[\s\S]*?\/\* i18n:source:end \*\//g
  for (const match of source.matchAll(pattern)) blocks.push(match[0])
  return blocks
}

test('the client translation table is complete for every visible string', () => {
  const { source, table } = clientTable()
  const keys = Object.keys(table)
  assert.ok(keys.length > 100, `expected a substantial table, saw ${keys.length}`)
  for (const [key, value] of Object.entries(table)) {
    assert.equal(typeof value, 'string', `${key} has a string translation`)
    assert.ok(key.trim() !== '', 'translation keys are not empty')
    assert.notEqual(value.trim(), '', `${key} has a non-empty translation`)
  }
  assert.ok(keys.some((key) => /[\u4e00-\u9fff]/.test(key)), 'the table is keyed by the Chinese source copy')
  assert.ok(!keys.some((key) => /[\u4e00-\u9fff]/.test(table[key])), 'translations are English')
  // Every translated key is still reachable from the source: either a direct
  // `t('…')` call or a value in one of the documented source label tables.
  const unused = keys.filter((key) => !source.includes(`'${key.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`))
  assert.deepEqual(unused, [], `translations without a source string: ${unused.slice(0, 5).join(' | ')}`)
})

test('every t() key resolves to a translation entry', () => {
  const { source, table } = clientTable()
  const pattern = /(?<![A-Za-z0-9_$.])t\('((?:[^'\\]|\\.)*)'/g
  const missing = []
  for (const match of source.matchAll(pattern)) {
    const key = match[1].replaceAll("\\'", "'")
    if (!(key in table)) missing.push(key)
  }
  assert.deepEqual(missing, [], `untranslated t() keys: ${missing.slice(0, 5).join(' | ')}`)

  // A translated template must keep exactly the placeholders of its source.
  const broken = []
  for (const [key, value] of Object.entries(table)) {
    const wanted = [...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
    const seen = [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
    if (wanted.join(',') !== seen.join(',')) broken.push(`${key} -> ${value}`)
  }
  assert.deepEqual(broken, [], `placeholder mismatches: ${broken.slice(0, 3).join(' | ')}`)

  // A key with placeholders must never be called without params.
  const strict = /(?<![A-Za-z0-9_$.])t\('((?:[^'\\]|\\.)*)'\s*\)/g
  const bare = []
  for (const match of source.matchAll(strict)) {
    if (/\{\w+\}/.test(match[1])) bare.push(match[1])
  }
  assert.deepEqual(bare, [], `t() calls missing their params: ${bare.slice(0, 5).join(' | ')}`)
})

test('every Chinese source-label value has a translation', () => {
  const { source, table } = clientTable()
  const blocks = sourceBlocks(source)
  assert.ok(blocks.length > 0, 'the client marks its source label tables')
  const pattern = /'((?:[^'\\]|\\.)*[\u4e00-\u9fff](?:[^'\\]|\\.)*)'/g
  const missing = []
  for (const block of blocks) {
    for (const match of block.matchAll(pattern)) {
      const key = match[1].replaceAll("\\'", "'")
      if (!(key in table)) missing.push(key)
    }
  }
  assert.deepEqual(missing, [], `source labels without a translation: ${missing.slice(0, 5).join(' | ')}`)
})

test('no Chinese copy survives outside the translation table', () => {
  const { source } = clientTable()
  const withoutTable = source.replace(/\/\* i18n:en:start \*\/[\s\S]*?\/\* i18n:en:end \*\//, '')
  const withoutTables = withoutTable.replace(/\/\* i18n:source:start \*\/[\s\S]*?\/\* i18n:source:end \*\//g, '')
  // A `t('中文原文', …)` call is the translation entry point, not leftover copy.
  const withoutCalls = withoutTables.replace(/(?<![A-Za-z0-9_$.])t\(\s*'(?:[^'\\]|\\.)*'/g, 't(')
  const withoutComments = withoutCalls.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const leftovers = withoutComments
    .split('\n')
    .map((line, index) => ({ line: line.trim(), number: index + 1 }))
    .filter((entry) => /[\u4e00-\u9fff]/.test(entry.line))
  assert.deepEqual(leftovers, [], `untranslated source copy: ${JSON.stringify(leftovers.slice(0, 3))}`)
})

test('the client module loads and registers both baseline dictionaries', () => {
  const source = readFileSync(CLIENT_FILE, 'utf8')
  const captured = { module: undefined }
  const registrations = []
  const fakeWindow = {
    __ModuleLoader__: {
      load(entry) {
        captured.module = entry
      },
    },
  }
  const fakeDocument = {
    getElementById: () => null,
    createElement: () => ({ style: {}, remove() {} }),
    head: { appendChild() {} },
  }
  // Load the browser module the way the shell does: a classic script that
  // registers one lazy factory. No framing, bundler or DOM is involved.
  const runScript = new Function('window', 'document', source)
  runScript(fakeWindow, fakeDocument)
  assert.ok(captured.module !== undefined, 'the module registers through __ModuleLoader__')
  assert.equal(captured.module.id, 'dsh-workflow-orchestrator')

  const React = {
    createElement: () => null,
    useCallback: (fn) => fn,
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
  }
  const ctx = {
    effect(fn) {
      fn()
    },
    slots: { inject: () => () => {}, register: () => () => {} },
    locale: {
      register(ns, locale, dict) {
        registrations.push({ ns, locale, dict })
        return () => {}
      },
      bind: () => (key) => key,
      getSnapshot: () => ({ active: 'zh', locales: [], revision: 0 }),
      subscribe: () => () => {},
    },
  }
  const plugin = captured.module.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected module request: ${name}`)
  })
  assert.equal(plugin.name, 'dsh-workflow-orchestrator')
  assert.deepEqual(plugin.inject, ['slots', 'locale'])
  plugin.apply(ctx)

  const byLocale = new Map(registrations.map((entry) => [entry.locale, entry]))
  assert.deepEqual([...byLocale.keys()].sort(), ['en', 'zh'])
  const english = byLocale.get('en').dict
  const chinese = byLocale.get('zh').dict
  assert.deepEqual(Object.keys(chinese).sort(), Object.keys(english).sort(), 'both locales cover the same keys')
  for (const [key, value] of Object.entries(chinese)) {
    assert.equal(value, key, 'the Chinese dictionary is the identity map of the source text')
  }
  for (const value of Object.values(english)) {
    assert.doesNotMatch(value, /[\u4e00-\u9fff]/, 'English values contain no Chinese')
  }
})
