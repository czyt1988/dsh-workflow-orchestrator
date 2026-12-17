/**
 * Bilingual host text.
 *
 * Every user-visible string the host authors is written as one pair — the
 * Simplified-Chinese source and its English translation — so the panel can
 * render the same run in whichever language the user picked under
 * Settings → General → Language. The Chinese text stays the canonical value
 * stored in the run state (`message`, `error`, `note`, …); the English variant
 * is stored beside it as `<field>En` and only read when the panel needs it.
 *
 * A text value is either:
 *
 *   - a plain string, for text that is already interpolated elsewhere;
 *   - a pair built by {@link b}, whose `{name}` placeholders are filled from the
 *     call-site params. A param may itself be a pair (a node kind, a timer
 *     description), in which case it resolves to the same locale.
 */
import { errorMessage } from './util.js'

/**
 * Build one bilingual text pair.
 * @param {string} zh - Simplified-Chinese source text.
 * @param {string} en - English translation of the same text.
 * @returns {{ zh: string, en: string }} frozen pair.
 */
export function b(zh, en) {
  return Object.freeze({ zh: String(zh), en: String(en) })
}

/** Whether one value is a bilingual text pair. */
export function isBilingualText(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.zh === 'string' &&
    typeof value.en === 'string'
  )
}

/** Normalize a locale tag to one of the two languages this plugin authors. */
function languageOf(locale) {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('en') ? 'en' : 'zh'
}

/** Resolve one param to text in the requested language. */
function paramText(value, language) {
  if (isBilingualText(value)) return value[language]
  return String(value)
}

/**
 * Render one text value in `locale`, filling `{name}` placeholders.
 * @param {string | { zh: string, en: string }} text - source text or pair.
 * @param {Record<string, unknown> | undefined} params - placeholder values;
 *   a pair value resolves to the same language as the template.
 * @param {string} locale - active locale tag (`en` selects English).
 * @returns {string} rendered text.
 */
export function renderText(text, params, locale = 'zh') {
  const language = languageOf(locale)
  const template = isBilingualText(text) ? text[language] : String(text)
  if (params === undefined || params === null || template.indexOf('{') < 0) return template
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    name in params ? paramText(params[name], language) : match,
  )
}

/**
 * Render one text in both languages.
 * @param {string | { zh: string, en: string }} text - source text or pair.
 * @param {Record<string, unknown>} [params] - placeholder values.
 * @returns {{ message: string, messageEn: string }} Chinese and English text.
 */
export function textPair(text, params) {
  return {
    message: renderText(text, params, 'zh'),
    messageEn: renderText(text, params, 'en'),
  }
}

/**
 * Build one Error that carries both its Chinese message and its English variant.
 * The Chinese text stays the canonical `message` (route payloads, tests and the
 * stored run state keep reading it).
 * @param {string | { zh: string, en: string }} text - source text or pair.
 * @param {Record<string, unknown>} [params] - placeholder values.
 * @returns {Error & { messageEn: string }} bilingual error.
 */
export function bilingualError(text, params) {
  const { message, messageEn } = textPair(text, params)
  const error = new Error(message)
  error.messageEn = messageEn
  return error
}

/**
 * Read any thrown error as bilingual text. Errors built by
 * {@link bilingualError} keep their English variant; anything else (a provider
 * failure, a string, a plain object) falls back to the same text in both
 * languages so the message is never lost.
 * @param {unknown} error - thrown value.
 * @returns {{ zh: string, en: string }} bilingual text.
 */
export function errorText(error) {
  const message = errorMessage(error)
  const english = typeof error?.messageEn === 'string' && error.messageEn !== '' ? error.messageEn : undefined
  if (english === undefined) return b(message, message)
  const code = error instanceof Error && typeof error.code === 'string' && error.code !== '' ? `${error.code}: ` : ''
  return b(message, `${code}${english}`)
}

/**
 * Join rendered text fragments with the separator that language expects.
 * @param {Array<string | { zh: string, en: string }>} texts - fragments.
 * @param {string} locale - active locale tag.
 * @returns {string} joined text.
 */
export function joinTexts(texts, locale) {
  const language = languageOf(locale)
  return texts.map((text) => renderText(text, undefined, language)).join(language === 'en' ? '; ' : '；')
}
