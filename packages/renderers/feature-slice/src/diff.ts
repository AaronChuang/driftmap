/** One line of a member's source diff. */
export interface DiffLine {
  kind: 'same' | 'removed' | 'added'
  text: string
}

/** Above this many line pairs, the whole Before is shown removed and the whole After added. */
const LIMIT = 4_000_000

/** A line diff of two texts by longest common subsequence; either side may be missing (added or removed members). */
export function lineDiff(before: string | null, after: string | null): DiffLine[] {
  const a = before === null ? [] : before.split('\n')
  const b = after === null ? [] : after.split('\n')
  if (a.length * b.length > LIMIT) {
    return [...a.map(text => ({kind: 'removed' as const, text})), ...b.map(text => ({kind: 'added' as const, text}))]
  }
  // lengths[i][j]: the longest common subsequence of a[i..] and b[j..].
  const lengths = Array.from({length: a.length + 1}, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i]![j] = a[i] === b[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
    }
  }
  const lines: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push({kind: 'same', text: a[i]!})
      i++
      j++
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) lines.push({kind: 'removed', text: a[i++]!})
    else lines.push({kind: 'added', text: b[j++]!})
  }
  while (i < a.length) lines.push({kind: 'removed', text: a[i++]!})
  while (j < b.length) lines.push({kind: 'added', text: b[j++]!})
  return lines
}
