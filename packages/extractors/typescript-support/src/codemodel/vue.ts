// Vue single-file components, read as text: their scripts become TypeScript the program compiles, at the same
// positions, and their templates are read for the events they bind and the components they render. Vue's own compiler
// isn't loaded; this reads only the syntax of blocks, event bindings and tags.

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

/** A component's template: its top-level `<template>` block's content. */
export function vueTemplate(text: string): string {
  const start = /<template\b[^>]*>/iu.exec(text)
  const end = text.lastIndexOf('</template>')
  if (!start || end < 0) return ''
  return text.slice(start.index + start[0].length, end)
}

/** One event binding: `@click="save"` on a `<button>`. */
export interface VueBinding {
  event: string
  element: string
  handler: string
}

/** The event bindings of a template, `@event="…"` or `v-on:event="…"`, each with the tag it is on. */
export function vueBindings(template: string): VueBinding[] {
  const bindings: VueBinding[] = []
  for (const tag of tags(template)) {
    for (const attribute of tag.attributes.matchAll(/(?:@|v-on:)([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
      const event = (attribute[1] ?? '').split('.')[0] ?? ''
      bindings.push({event, element: tag.name, handler: attribute[2] ?? attribute[3] ?? ''})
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

/** The tags a template renders, as written: `ArticlePreview`, `article-preview`. */
export function vueTags(template: string): string[] {
  return [...new Set(tags(template).map(tag => tag.written))]
}

/** A tag as the component it names would be imported: `article-preview` is `ArticlePreview`. */
export function pascal(tag: string): string {
  return tag
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

function tags(template: string): {name: string; written: string; attributes: string}[] {
  const withoutComments = template.replaceAll(/<!--[\s\S]*?-->/gu, '')
  return [...withoutComments.matchAll(/<([A-Za-z][\w:-]*)((?:[\s/](?:[^>"']|"[^"]*"|'[^']*')*)?)>/gu)].map(match => ({
    name: (match[1] ?? '').toLowerCase(),
    written: match[1] ?? '',
    attributes: match[2] ?? '',
  }))
}
