import {diffPairLimit} from './constants.js'

/** Where a declaration is in one version: its file, its first and last lines, and the column it starts at. */
export interface Declared {
  path: string
  from: number
  to: number
  column: number
}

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

/** Where an item is: the file and line of its `declaration` evidence, else of any evidence that names a file. */
export function locatedOf(evidence: unknown): {path: string; line: number} | null {
  if (!Array.isArray(evidence)) return null
  const located = evidence.filter((item): item is {kind?: string; source: string; location: {line: number}} => {
    const entry = item as {source?: unknown; location?: {line?: unknown}} | null
    return typeof entry?.source === 'string' && typeof entry.location?.line === 'number'
  })
  const found = located.find(item => item.kind === 'declaration') ?? located[0]
  return found ? {path: found.source, line: found.location.line} : null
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

/** One line of a declaration's diff. */
export interface DiffLine {
  kind: 'same' | 'removed' | 'added'
  text: string
}

/** A line diff of two texts by longest common subsequence; either side may be missing (added or removed members). */
export function lineDiff(before: string | null, after: string | null): DiffLine[] {
  const a = before === null ? [] : before.split('\n')
  const b = after === null ? [] : after.split('\n')
  if (a.length * b.length > diffPairLimit) {
    return [...a.map(text => ({kind: 'removed' as const, text})), ...b.map(text => ({kind: 'added' as const, text}))]
  }
  const lengths = commonLengths(a, b)
  const length = (i: number, j: number) => lengths[i]?.[j] ?? 0
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const left = a[i] ?? ''
    const right = b[j] ?? ''
    if (left === right) {
      lines.push({kind: 'same', text: left})
      i++
      j++
    } else if (length(i + 1, j) >= length(i, j + 1)) {
      lines.push({kind: 'removed', text: left})
      i++
    } else {
      lines.push({kind: 'added', text: right})
      j++
    }
  }
  for (const text of a.slice(i)) lines.push({kind: 'removed', text})
  for (const text of b.slice(j)) lines.push({kind: 'added', text})
  return lines
}

/** `lengths[i][j]`: the longest common subsequence of `a[i..]` and `b[j..]`. */
function commonLengths(a: readonly string[], b: readonly string[]): Uint32Array[] {
  const lengths = Array.from({length: a.length + 1}, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lengths[i]
    const below = lengths[i + 1]
    if (!row || !below) continue
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  return lengths
}
