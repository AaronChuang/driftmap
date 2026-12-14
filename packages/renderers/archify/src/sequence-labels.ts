// The words a sequence diagram writes: message labels, statements, outside calls, and the notes under messages.
import {noteItemLimit, noteLineCharacters, noteLineHeight, notePadding, sqlLabelLength} from './constants.js'
import type {Row} from './model.js'
import {t} from './words.js'

/** How a note starts that names a data object created. */
export const creating = () => t('建立 ', 'new ')

/** A message's note: the data objects created, then the utility calls made, each with how often, the first few named. */
export function noteOf(asides: ReadonlyMap<string, number>): string | undefined {
  if (!asides.size) return undefined
  const items = [...asides].map(([text, count]) => (count > 1 ? `${text} ×${count}` : text))
  const created = creating()
  const ordered = [...items.filter(item => item.startsWith(created)), ...items.filter(item => !item.startsWith(created))]
  // One line under the message: the first few, and how many more, rather than a block that buries the next messages.
  const rest = ordered.length - noteItemLimit
  const named = ordered.slice(0, noteItemLimit).join(' · ')
  return rest > 0 ? t(`${named} 等 ${ordered.length} 項`, `${named} and ${rest} more`) : named
}

export function noteHeight(note: string | undefined): number {
  return note ? Math.ceil(note.length / noteLineCharacters) * noteLineHeight + notePadding : 0
}

export function clip(text: string, length: number): string {
  const line = text.replaceAll(/\s+/gu, ' ').trim()
  return line.length > length ? `${line.slice(0, length - 1)}…` : line
}

/** A statement by what it does to which table: `SELECT … FROM dbo.PanelSite`. */
export function sqlLabel(statement: string): string {
  const verb = /\b(select|insert|update|delete|merge|exec(?:ute)?)\b/iu.exec(statement)?.[1]?.toUpperCase()
  const table = /\b(?:from|into|update|join)\s+([\w.[\]]+)/iu.exec(statement)?.[1]
  return verb && table ? `${verb} … ${table}` : clip(statement, sqlLabelLength)
}

/** An outside call without its package's name in front. */
export function externalLabel(external: Row): string {
  const assembly = typeof external.data.assembly === 'string' ? external.data.assembly : undefined
  if (!assembly) return external.label
  const prefix = `${assembly}: `
  return external.label.startsWith(prefix) ? external.label.slice(prefix.length) : external.label
}

/** An outside service by its package, or as an outside service. */
export function outsideName(external: Row): string {
  return external.data.category === 'package' && typeof external.data.assembly === 'string'
    ? external.data.assembly
    : t('外部服務', 'Outside service')
}
