// Pug templates (`<template lang="pug">`, an Angular `templateUrl` ending in `.pug`) as the HTML they render, as far as
// reading templates as text needs it: each tag with its attributes, its words and its children, nested by indentation,
// so the event bindings, tags and labels read from HTML are read from Pug alike. Pug's own compiler isn't loaded, and
// its code is never run: control lines (`if`, `each`, `+mixin`, `- code`) keep their children and render nothing
// themselves, and comments (`//`, `//-`) are left out with what they hold.

import {attributesOf, closing} from './pug-scan.ts'

/** Elements without a closing tag. */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/** Lines that steer what renders rather than render a tag. */
const CONTROL = /^(?:if|else|unless|each|for|while|case|when|default|block|append|prepend|extends|include|mixin|yield)\b/u

/** A tag's start, the shorthand `.class` and `#id` included; a line starting with neither is no tag. */
const HEAD = /^([A-Za-z][\w-]*(?::[\w-]+)*)?((?:[.#][\w-]+)*)/u

interface Line {
  indent: number
  text: string
}

/** What a tag line renders: its opening (with any words or inline children), and what closes it. */
interface Rendered {
  html: string
  close: string
  /** Whether its indented lines are words (`p.`), not tags. */
  words: boolean
}

/** Where a line's attribute list opens, when the line is a tag (or a mixin call) with one. */
function attributesStart(text: string): number {
  const head = HEAD.exec(text)?.[0] ?? ''
  const mixin = /^\+[\w-]+/u.exec(text)?.[0] ?? ''
  const at = Math.max(head.length, mixin.length)
  return at > 0 && text.charAt(at) === '(' ? at : -1
}

/** The template's lines, each attribute list spread over several joined into its tag's line; blank lines left out. */
function logicalLines(source: string): Line[] {
  const physical = source.split(/\r?\n/u)
  const lines: Line[] = []
  for (let at = 0; at < physical.length; at++) {
    const raw = physical[at] ?? ''
    let text = raw.trim()
    if (text === '') continue
    const start = attributesStart(text)
    if (start >= 0) {
      while (closing(text, start) < 0 && at + 1 < physical.length) {
        at++
        text = `${text} ${(physical[at] ?? '').trim()}`
      }
    }
    lines.push({indent: raw.length - raw.trimStart().length, text})
  }
  return lines
}

/** Words as HTML: `#{expression}` as an interpolation, `#[tag words]` as the tag it names. */
function wordsOf(text: string): string {
  let result = ''
  let at = 0
  while (at < text.length) {
    const tag = text.indexOf('#[', at)
    const end = tag < 0 ? -1 : closing(text, tag + 1)
    if (end < 0) break
    const inner = element(text.slice(tag + 2, end))
    result += text.slice(at, tag) + (inner ? inner.html + inner.close : text.slice(tag, end + 1))
    at = end + 1
  }
  return (result + text.slice(at)).replaceAll(/#\{([^}]*)\}/gu, '{{ $1 }}')
}

/** A tag line rendered: its tag, shorthand classes and ids, attributes, and what follows them on the line. */
function element(text: string): Rendered | undefined {
  const head = HEAD.exec(text)
  const name = head?.[1] ?? ''
  const shorthand = head?.[2] ?? ''
  if (name === '' && shorthand === '') return undefined
  const classes = [...shorthand.matchAll(/\.([\w-]+)/gu)].map(match => match[1] ?? '')
  const ids = [...shorthand.matchAll(/#([\w-]+)/gu)].map(match => match[1] ?? '')
  const attributes = [...(classes.length > 0 ? [`class="${classes.join(' ')}"`] : []), ...(ids.length > 0 ? [`id="${ids.join(' ')}"`] : [])]
  let at = (head?.[0] ?? '').length
  while (text.charAt(at) === '(') {
    const end = closing(text, at)
    if (end < 0) break
    attributes.push(attributesOf(text.slice(at + 1, end)))
    at = end + 1
  }
  if (text.startsWith('&attributes(', at)) {
    const end = closing(text, at + '&attributes'.length)
    at = end < 0 ? text.length : end + 1
  }
  const tag = name === '' ? 'div' : name
  const open = `<${[tag, ...attributes.filter(attribute => attribute !== '')].join(' ')}>`
  const close = VOID.has(tag.toLowerCase()) ? '' : `</${tag}>`
  return following(open, close, text.slice(at))
}

/** A tag's opening and closing, with what follows its attributes: words, an expansion (`li: a`), a text block (`p.`). */
function following(open: string, close: string, after: string): Rendered {
  if (after === '.') return {html: open, close, words: true}
  if (after.startsWith('/')) return {html: open, close: '', words: false}
  if (after.startsWith(': ')) {
    const inner = element(after.slice(2).trim())
    if (inner) return {html: open + inner.html, close: inner.close + close, words: inner.words}
  }
  const code = codeOf(after)
  if (code !== undefined) return {html: `${open}{{ ${code} }}`, close, words: false}
  return {html: open + wordsOf(after.startsWith(' ') ? after.slice(1) : after), close, words: false}
}

/** The expression a buffered-code line or tag shows (`= message`, `!= html`), if it is one. */
function codeOf(text: string): string | undefined {
  if (text.startsWith('!=')) return text.slice(2).trim()
  return text.startsWith('=') ? text.slice(1).trim() : undefined
}

/** The HTML a Pug template renders, as text: tags, attributes and words, without what its code would compute. */
export function pugHtml(source: string): string {
  const out: string[] = []
  const open: {indent: number; close: string}[] = []
  let leftOut: number | undefined
  let words: number | undefined
  for (const line of logicalLines(source)) {
    if (leftOut !== undefined && line.indent > leftOut) continue
    leftOut = undefined
    if (words !== undefined && line.indent > words) {
      out.push(wordsOf(line.text))
      continue
    }
    words = undefined
    for (let last = open.at(-1); last !== undefined && last.indent >= line.indent; last = open.at(-1)) {
      out.push(last.close)
      open.pop()
    }
    const rendered = lineOf(line.text)
    if (rendered === 'comment') {
      leftOut = line.indent
      continue
    }
    out.push(rendered.html)
    open.push({indent: line.indent, close: rendered.close})
    if (rendered.words) words = line.indent
  }
  for (const last of open.toReversed()) out.push(last.close)
  return out.filter(text => text !== '').join('\n')
}

/** What one line renders; a comment renders nothing, nor do the lines under it. */
function lineOf(text: string): Rendered | 'comment' {
  if (text.startsWith('//')) return 'comment'
  if (text.startsWith('|')) return {html: wordsOf(text.slice(1).replace(/^ /u, '')), close: '', words: false}
  if (text.startsWith('<')) return {html: text, close: '', words: false}
  const code = codeOf(text)
  if (code !== undefined) return {html: `{{ ${code} }}`, close: '', words: false}
  if (text.startsWith('-') || text.startsWith('+') || CONTROL.test(text)) return {html: '', close: '', words: false}
  return element(text) ?? {html: wordsOf(text), close: '', words: false}
}
