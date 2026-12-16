// What a person sees on the control an event is bound to, read from the template's text: a button's own words, else the
// words its attributes give it (`aria-label`, `title`…). The template is read as text, as its bindings are: a word an
// interpolation computes is left out, a quoted one it shows (`{{ 'Save' | translate }}`) is kept.
import {longestLabel} from '../constants.ts'

/** The attributes a control without words of its own is named by, in the order they are preferred. */
export const NAMING = ['aria-label', 'title', 'label', 'placeholder', 'alt', 'value']

/**
 * The words of a control: the text after its opening tag (`following`, as the template binding gives it) up to its
 * closing tag, else its naming attributes.
 */
export function controlLabel(following: string, element: string, attributes: string): string | undefined {
  return shortened(innerWords(following, element)) ?? shortened(namingAttribute(attributes)) ?? shortened(boundNaming(attributes))
}

function innerWords(rest: string, element: string): string | undefined {
  const close = new RegExp(`</${element.replaceAll(/[^\w:-]/gu, '')}\\s*>`, 'iu').exec(rest)
  if (!close) return undefined
  return rest
    .slice(0, close.index)
    .replaceAll(/\{\{([\s\S]*?)\}\}/gu, (_, expression: string) => ` ${quoted(expression) ?? ''} `)
    .replaceAll(/<[^>]*>/gu, ' ')
    .replaceAll('&nbsp;', ' ')
}

/** The first quoted string an interpolation shows: `'Save' | translate` shows `Save`. */
function quoted(expression: string): string | undefined {
  return /'([^']+)'|"([^"]+)"/u.exec(expression)?.slice(1).find(Boolean)
}

function namingAttribute(attributes: string): string | undefined {
  for (const name of NAMING) {
    const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'iu').exec(attributes)
    const value = found?.[1] ?? found?.[2]
    if (value?.trim()) return value
  }
  return undefined
}

/**
 * The quoted words a bound naming attribute shows, as an interpolation's are kept: `:aria-label="t('chat.send')"` in Vue
 * or `[attr.aria-label]="'Send' | translate"` in Angular shows `chat.send` and `Send`.
 */
function boundNaming(attributes: string): string | undefined {
  for (const name of NAMING) {
    const found = new RegExp(`(?:^|\\s)(?::|v-bind:|\\[(?:attr\\.)?)${name}\\]?\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'iu').exec(attributes)
    const expression = found?.[1] ?? found?.[2]
    const shown = expression === undefined ? undefined : quoted(expression)
    if (shown?.trim()) return shown
  }
  return undefined
}

/** Words as a label: their whitespace collapsed, cut at `longestLabel` characters; none for no words. */
export function shortened(text: string | undefined): string | undefined {
  const words = text?.replaceAll(/\s+/gu, ' ').trim()
  if (!words) return undefined
  return words.length > longestLabel ? `${words.slice(0, longestLabel - 1).trimEnd()}…` : words
}

/** A trigger as a person meets it: the event, the control, and its words when it has any (`(click) <button> Save`). */
export function triggerOf(event: string, element: string, label: string | undefined): string {
  return label ? `${event} <${element}> ${label}` : `${event} <${element}>`
}
