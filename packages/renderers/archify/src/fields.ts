// Reading fields out of values whose shape isn't known: what Archify attaches to its errors, and an item's evidence.

/** The value at `keys` inside `value`, each a property of an object; undefined where one isn't there. */
export const fieldAt = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>((current, key) => (typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined), value)

/** `value` when it is a string. */
export const textOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** `value` when it is a number. */
export const numberOf = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined)

/** A problem Archify reports with what it couldn't draw. */
export interface Diagnostic {
  code?: string | undefined
  message?: string | undefined
  /** What it is about: an entry of a collection (`connections`, at an index), or a path into the diagram. */
  collection?: string | undefined
  index?: number | undefined
  path?: string | undefined
  /** The entity a layout problem is at. */
  entity?: string | undefined
}

/** The problems Archify attached to an error it threw (`archifyDiagnostics`); none for any other error. */
export function diagnosticsOf(error: unknown): Diagnostic[] {
  const list = fieldAt(error, 'archifyDiagnostics')
  if (!Array.isArray(list)) return []
  return list.map((item: unknown) => ({
    code: textOf(fieldAt(item, 'code')),
    message: textOf(fieldAt(item, 'message')),
    collection: textOf(fieldAt(item, 'subject', 'collection')),
    index: numberOf(fieldAt(item, 'subject', 'index')),
    path: textOf(fieldAt(item, 'subject', 'path')),
    entity: textOf(fieldAt(item, 'evidence', 'entity')),
  }))
}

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
