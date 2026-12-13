import {locatedEntries} from './fields.js'
import type {Declared} from './graph.js'

/** The declaration range in an item's evidence: its `declaration` and `declaration-end` entries. */
export function declaredOf(evidence: unknown): Declared | null {
  const entries = locatedEntries(evidence)
  const start = entries.find(entry => entry.kind === 'declaration')
  const end = entries.find(entry => entry.kind === 'declaration-end')
  if (start?.source !== end?.source || !start || !end || end.line < start.line) return null
  return {path: start.source, from: start.line, to: end.line, column: start.column ?? 1}
}

/** Lines read from a file as a declaration's text: each without the indentation its first line starts at. */
export function declarationText(lines: string, column: number): string {
  const indent = Math.max(0, column - 1)
  return lines
    .split('\n')
    .map(line => {
      let start = 0
      while (start < indent && start < line.length && (line[start] === ' ' || line[start] === '\t')) start++
      return line.slice(start)
    })
    .join('\n')
}
