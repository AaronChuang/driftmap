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

/** The locale the vendored Archify draws in. */
export function drawingLocale(): string {
  return english ? 'en' : 'zh-TW'
}
