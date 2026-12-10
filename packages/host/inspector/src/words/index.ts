// The viewer in the language its page was given: Traditional Chinese where the page's locale is Chinese (a desktop
// app's choice on `globalThis.driftmapLocale`, else the browser's), English otherwise. Projections' own components
// stay as they are; their texts are put in Chinese on the page as they appear.
import {desktopPhrases, nouns, phrases} from './table.js'

/** Whether the page speaks Chinese. */
export function speaksChinese(): boolean {
  const chosen: unknown = Reflect.get(globalThis, 'driftmapLocale')
  const browser = typeof navigator === 'undefined' ? 'en' : navigator.language
  const locale = typeof chosen === 'string' && chosen ? chosen : browser
  return locale.toLowerCase().startsWith('zh')
}

/** Whether the page is the desktop app's, which names its language on `globalThis.driftmapLocale`. */
const onDesktop = (): boolean => typeof Reflect.get(globalThis, 'driftmapLocale') === 'string'

/** `count` and its noun, `3 calls`, as the summary bar writes it. */
const counted = /^([\d,.]+) ([a-z][a-z ]*)$/u

/** Texts with a name or a noun in them, and how to say them in Chinese. */
const patterns: readonly (readonly [RegExp, (name: string) => string])[] = [
  [/^Everything since it left (.+)$/u, name => `從 ${name} 分出以來的全部變更`],
  [/^(.+) → now$/u, name => `${name} → 現在`],
  [/^Show only the (.+)$/u, noun => `只顯示${nouns[noun] ?? noun}`],
]

/** `english` in the page's language. */
export function say(english: string): string {
  const desktop = onDesktop() ? desktopPhrases[english] : undefined
  if (desktop) return speaksChinese() ? desktop.zh : desktop.en
  if (!speaksChinese()) return english
  const phrase = phrases[english]
  if (phrase !== undefined) return phrase
  for (const [pattern, chinese] of patterns) {
    const name = pattern.exec(english)?.[1]
    if (name !== undefined) return chinese(name)
  }
  const count = counted.exec(english)
  const noun = count && nouns[count[2] ?? '']
  if (count && noun) return `${count[1]} ${noun}`
  return nouns[english] ?? english
}

/** `text` in the page's language, keeping the spaces around it. */
function translated(text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const said = say(trimmed)
  return said === trimmed ? undefined : text.replace(trimmed, said)
}

const ATTRIBUTES = ['title', 'aria-label', 'placeholder']

function translateNode(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const said = node.nodeValue === null ? undefined : translated(node.nodeValue)
    if (said !== undefined) node.nodeValue = said
    return
  }
  if (!(node instanceof Element)) return
  for (const name of ATTRIBUTES) {
    const value = node.getAttribute(name)
    const said = value === null ? undefined : translated(value)
    if (said !== undefined) node.setAttribute(name, said)
  }
  for (const child of node.childNodes) translateNode(child)
}

/**
 * Puts the texts under `root` in Chinese when the page speaks it, and the desktop app's own wording in its page, now
 * and as they change. Renderers' frames are
 * pages of their own, told the locale instead. Returns the function that stops.
 */
export function translatePage(root: Node): () => void {
  if (!speaksChinese() && !onDesktop()) return () => undefined
  translateNode(root)
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') for (const node of record.addedNodes) translateNode(node)
      else translateNode(record.target)
    }
  })
  observer.observe(root, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES})
  return () => observer.disconnect()
}
