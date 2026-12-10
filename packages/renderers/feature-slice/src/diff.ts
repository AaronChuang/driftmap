import {diffPairLimit} from './constants.js'

/** One line of a member's source diff. */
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
