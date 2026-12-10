import type {Declared} from './graph.js'

/** The declaration range in an item's evidence: its `declaration` and `declaration-end` entries. */
export function declaredOf(evidence: unknown): Declared | null {
  if (!Array.isArray(evidence)) return null
  const find = (kind: string) =>
    evidence.find((item): item is {source: string; location: {line: number; column?: number}} => {
      const entry = item as {kind?: unknown; source?: unknown; location?: {line?: unknown}} | null
      return entry?.kind === kind && typeof entry.source === 'string' && typeof entry.location?.line === 'number'
    })
  const start = find('declaration')
  const end = find('declaration-end')
  if (!start || !end || start.source !== end.source || end.location.line < start.location.line) return null
  return {path: start.source, from: start.location.line, to: end.location.line, column: start.location.column ?? 1}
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
