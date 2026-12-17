// Vue single-file components, read as text: their scripts become TypeScript the program compiles, at the same
// positions, and their templates are read for the events they bind, the components they render and the names their
// bindings use. Vue's own compiler isn't loaded; this reads only the syntax of blocks, attributes, interpolations and tags.

import {labelSearchLength} from '../constants.ts'
import {pugHtml} from './pug.ts'

/** A template without its HTML comments, which render nothing. */
const withoutComments = (template: string) => template.replaceAll(/<!--[\s\S]*?-->/gu, '')

/** The TypeScript a component's program reads for it: its file, with every character outside its scripts blank. */
export const VIRTUAL = '.ts'

/** Whether a source is a Vue component's script, read as TypeScript. */
export function isVueScript(fileName: string): boolean {
  return fileName.endsWith(`.vue${VIRTUAL}`)
}

/**
 * A component's `<script>` and `<script setup>` contents where they are, everything else blank but its line breaks,
 * so positions in the script are positions in the component's file.
 */
export function vueScript(text: string): string {
  const kept = Array.from({length: text.length}, () => false)
  for (const match of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu)) {
    const start = match.index + match[0].indexOf('>') + 1
    for (let at = start; at < start + (match[1]?.length ?? 0); at++) kept[at] = true
  }
  // By UTF-16 unit, as match positions count, so every position stays where it was.
  return text
    .split('')
    .map((character, at) => (kept[at] || character === '\n' || character === '\r' ? character : ' '))
    .join('')
}

/** A component's template: its top-level `<template>` block's content, as the HTML it renders when it is Pug. */
export function vueTemplate(text: string): string {
  const start = /<template\b[^>]*>/iu.exec(text)
  const end = text.lastIndexOf('</template>')
  if (!start || end < 0) return ''
  const content = text.slice(start.index + start[0].length, end)
  return /\blang\s*=\s*["']pug["']/iu.test(start[0]) ? pugHtml(content) : content
}

/**
 * One event binding: `@click="save"` on a `<button>`, with the element's attributes and the template after its opening
 * tag, which its words (`controlLabel`) are read from.
 */
export interface VueBinding {
  event: string
  element: string
  /** The tag as written, which names an imported component: `ArticlePreview`, `article-preview`. */
  written: string
  handler: string
  attributes: string
  following: string
}

/** The event bindings of a template, `@event="…"` or `v-on:event="…"`, each with the tag it is on. */
export function vueBindings(template: string): VueBinding[] {
  const bindings: VueBinding[] = []
  const text = withoutComments(template)
  for (const tag of tags(template)) {
    const following = text.slice(tag.end, tag.end + labelSearchLength)
    for (const attribute of tag.attributes.matchAll(/(?:@|v-on:)([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      const event = (attribute[1] ?? '').split('.')[0] ?? ''
      bindings.push({
        event,
        element: tag.name,
        written: tag.written,
        handler: attribute[2] ?? attribute[3] ?? '',
        attributes: tag.attributes,
        following,
      })
    }
  }
  return bindings
}

/** The names a Vue handler calls: `save`, `save(item)`, `() => save(item)`, `$emit` left out. */
export function vueHandlerCalls(handler: string): string[] {
  const trimmed = handler.trim()
  if (/^[A-Za-z_$][\w$]*$/u.test(trimmed)) return [trimmed]
  const names = new Set<string>()
  for (const match of trimmed.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/gu)) {
    if (match[1] && !match[1].startsWith('$')) names.add(match[1])
  }
  return [...names]
}

/** Words a template expression may hold that name nothing of the component. */
const NOT_NAMES = new Set(['true', 'false', 'null', 'undefined', 'in', 'of', 'typeof', 'instanceof', 'new', 'void', 'this'])

/**
 * The expressions a template evaluates outside its event bindings: bound attributes (`:class="…"`, `v-bind:…`),
 * directives (`v-if`, `v-show`, `v-model`, `v-html`, `v-text`, the list of a `v-for`) and `{{ … }}` interpolations.
 */
export function vueExpressions(template: string): string[] {
  const expressions: string[] = []
  for (const tag of tags(template)) {
    for (const attribute of tag.attributes.matchAll(/([:@#]?[\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      const name = attribute[1] ?? ''
      const value = attribute[2] ?? attribute[3] ?? ''
      if (name.startsWith(':') || name.startsWith('v-bind')) expressions.push(value)
      else if (name.startsWith('v-for')) expressions.push(value.split(/\s(?:in|of)\s/u).at(-1) ?? '')
      else if (/^v-(?:if|else-if|show|model|html|text|memo)\b/u.test(name)) expressions.push(value)
    }
  }
  for (const interpolation of withoutComments(template).matchAll(/\{\{([\s\S]*?)\}\}/gu)) expressions.push(interpolation[1] ?? '')
  return expressions
}

/**
 * The names a template expression reads or calls, leaving out strings, member accesses (`a.b` names `a`) and the keys of
 * an object literal (`{active: isActive}` names `isActive`): `statusClass(item)` names `statusClass` and `item`.
 */
export function vueNames(expression: string): string[] {
  const code = expression.replaceAll(/'[^']*'|"[^"]*"|\x60[^\x60]*\x60/gu, '""')
  const names = new Set<string>()
  for (const match of code.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/gu)) {
    const name = match[0]
    const before = code.slice(0, match.index).trimEnd().at(-1)
    const after = code.slice(match.index + name.length).trimStart()
    const key = after.startsWith(':') && !after.startsWith('::') && (before === '{' || before === ',')
    if (!key && !name.startsWith('$') && !NOT_NAMES.has(name)) names.add(name)
  }
  return [...names]
}

/** The tags a template renders, as written: `ArticlePreview`, `article-preview`. */
export function vueTags(template: string): string[] {
  return [...new Set(tags(template).map(tag => tag.written))]
}

/** A tag as the component it names would be imported: `article-preview` is `ArticlePreview`. */
export function pascal(tag: string): string {
  return (
    tag
      .split('-')
      // An identifier, not words: Vue resolves `article-preview` to the component imported as `ArticlePreview`.
      // eslint-disable-next-line words/no-derived-casing
      .map(part => part.charAt(0).toUpperCase() + part.slice(1))
      .join('')
  )
}

/** The tags of a template without its comments, each with where its opening tag ends there. */
function tags(template: string): {name: string; written: string; attributes: string; end: number}[] {
  return [...withoutComments(template).matchAll(/<([A-Za-z][\w:-]*)((?:[\s/](?:[^>"']|"[^"]*"|'[^']*')*)?)>/gu)].map(match => ({
    name: (match[1] ?? '').toLowerCase(),
    written: match[1] ?? '',
    attributes: match[2] ?? '',
    end: match.index + match[0].length,
  }))
}
