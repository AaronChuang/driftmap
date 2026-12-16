// Angular template event bindings, read as text: the template language is not TypeScript, and the repository's own
// Angular compiler is not loaded, so this reads only the binding syntax, which is stable across Angular versions.

import {labelSearchLength} from '../constants.ts'

/** One event binding: `(click)="save()"` on a `<button>`. */
export interface Binding {
  /** The event, as written between the parentheses: `click`, `ngSubmit`, `keyup.enter`. */
  event: string
  /** The element or component tag the binding is on. */
  element: string
  /** The handler expression. */
  handler: string
  /** The element's attributes, and the template after its opening tag, which its words (`controlLabel`) are read from. */
  attributes: string
  following: string
}

/** The event bindings of a template, `(event)="…"` or `on-event="…"`, each with the tag it is on. */
export function eventBindings(template: string): Binding[] {
  const bindings: Binding[] = []
  const withoutComments = template.replaceAll(/<!--[\s\S]*?-->/gu, '')
  for (const tag of withoutComments.matchAll(/<([a-z][\w:-]*)((?:[\s/](?:[^>"']|"[^"]*"|'[^']*')*)?)>/giu)) {
    const [, element = '', attributes = ''] = tag
    const end = tag.index + tag[0].length
    const following = withoutComments.slice(end, end + labelSearchLength)
    for (const attribute of attributes.matchAll(/(?:\[?\(([\w.:-]+)\)\]?|\bon-([\w.:-]+))\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      // `[(ngModel)]` is a two-way property binding, not an event a person triggers.
      if (attribute[0].startsWith('[')) continue
      const event = attribute[1] ?? attribute[2] ?? ''
      bindings.push({event, element: element.toLowerCase(), handler: attribute[3] ?? attribute[4] ?? '', attributes, following})
    }
  }
  return bindings
}

/** The names a handler calls on the component: called without a receiver, or on `this`. */
export function handlerCalls(handler: string): string[] {
  const names = new Set<string>()
  for (const match of handler.matchAll(/(?<![\w$.])(?:this\.)?([A-Za-z_$][\w$]*)\s*\(/gu)) {
    if (match[1]) names.add(match[1])
  }
  return [...names]
}
