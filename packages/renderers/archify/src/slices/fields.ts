// Reading fields out of values whose shape isn't known: the host's presented rows, and an item's evidence.

/** The value at `keys` inside `value`, each a property of an object; undefined where one isn't there. */
export const fieldAt = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((current, key) => (typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined), value)

/** `value` when it is a string. */
export const textOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** `value` when it is a number. */
export const numberOf = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)

/** An entry of an item's evidence that names a file and a line. */
export interface Located {
  kind?: string | undefined
  source: string
  line: number
  column?: number | undefined
}

/** The entries of an item's evidence that name a file and a line. */
export function locatedEntries(evidence: unknown): Located[] {
  if (!Array.isArray(evidence)) return []
  return evidence.flatMap((item: unknown) => {
    const source = textOf(fieldAt(item, 'source'))
    const line = numberOf(fieldAt(item, 'location', 'line'))
    if (source === undefined || line === undefined) return []
    return [{kind: textOf(fieldAt(item, 'kind')), source, line, column: numberOf(fieldAt(item, 'location', 'column'))}]
  })
}
