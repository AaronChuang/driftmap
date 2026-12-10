// The words on a data-flow diagram: node labels that fit their boxes, and what moves along a flow.
import {cjkStart, flowNameWidth, nodeDefaultWidth, nodeLabelPadding, nodeWidest, narrowCharWidth, wideCharWidth} from './constants.js'
import {t} from './words.js'

/** A name's width in Archify's node label type, roughly: wide characters count double. */
export const textWidth = (text: string) =>
  Array.from(text).reduce((sum, char) => sum + (char.charCodeAt(0) > cjkStart ? wideCharWidth : narrowCharWidth), 0)

/** A node's label and a width that holds it, the label shortened with an ellipsis where even the widest won't. */
export function fitted(label: string): {label: string; width: number} {
  const width = textWidth(label) + nodeLabelPadding
  if (width <= nodeWidest) return {label, width: Math.max(nodeDefaultWidth, width)}
  let short = label
  while (short.length > 1 && textWidth(`${short}…`) + nodeLabelPadding > nodeWidest) short = short.slice(0, -1)
  return {label: `${short}…`, width: nodeWidest}
}

/** What moves along a flow, in a few words: one name, or the first and how many in all. */
export function named(names: string[]): string {
  const [first = '', ...more] = names.toSorted((a, b) => a.localeCompare(b))
  if (!more.length) return first
  return t(`${first} 等 ${names.length} 個`, `${first} and ${more.length} more`)
}

/** A label `named` wrote for several names. */
const many = / 等 \d+ 個$| and \d+ more$/u

/** How many names a flow's label stands for. */
function countOf(label: string): number {
  const chinese = /等 (\d+) 個$/u.exec(label)?.[1]
  if (chinese) return Number(chinese)
  const english = / and (\d+) more$/u.exec(label)?.[1]
  return english ? Number(english) + 1 : 1
}

/** A flow's label as how many names it stands for. */
export const counted = (label: string) => t(`${countOf(label)} 項`, `${countOf(label)} fields`)

/** A flow's label as a count when it names several or is too long, else as written. */
export const shortened = (label: string) => (many.test(label) || textWidth(label) > flowNameWidth ? counted(label) : label)
