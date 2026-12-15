// The language the diagrams and their controls speak: Traditional Chinese where the host's locale is Chinese,
// English otherwise. A frame shows one locale at a time, so the view sets it before it draws.

let english = false

/** Speaks the language of `locale` (a BCP 47 tag) from now on. */
export function speak(locale: string | undefined): void {
  english = !(locale ?? '').toLowerCase().startsWith('zh')
}

/** `chinese` or `english`, by the language spoken. */
export function t(chinese: string, inEnglish: string): string {
  return english ? inEnglish : chinese
}

/**
 * A label and its count in brackets, each language's own way: full-width in Chinese (`型別（12）`), a space and
 * half-width in English (`Types (12)`). `label` is already in the language spoken.
 */
export function withCount(label: string, count: number | string): string {
  return t(`${label}（${count}）`, `${label} (${count})`)
}

/** Text in brackets after what it qualifies, each language's own way: `（使用）` in Chinese, ` (uses)` in English. */
export function bracketed(text: string): string {
  return t(`（${text}）`, ` (${text})`)
}

/** A count and its English noun, singular for one: `1 type`, `3 types`. */
export function nounCount(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** The locale the vendored Archify draws in. */
export function drawingLocale(): string {
  return english ? 'en' : 'zh-TW'
}
