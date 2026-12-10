// The rows the host presents (each with its Before and After versions) as the plain rows the diagrams read.
import {fieldAt, textOf} from './fields.js'
import type {Row} from './model.js'

/** One version of a presented row. */
interface Side {
  kind: string
  label?: string | undefined
  from?: string | undefined
  to?: string | undefined
  data?: unknown
  evidence?: unknown
}

function sideOf(value: unknown): Side | undefined {
  const kind = textOf(fieldAt(value, 'kind'))
  if (kind === undefined) return undefined
  return {
    kind,
    label: textOf(fieldAt(value, 'label')),
    from: textOf(fieldAt(value, 'from')),
    to: textOf(fieldAt(value, 'to')),
    data: fieldAt(value, 'data'),
    evidence: fieldAt(value, 'evidence'),
  }
}

/** A row's data as a record; empty when it isn't an object. */
function record(data: unknown): Record<string, unknown> {
  return typeof data === 'object' && data !== null ? Object.fromEntries(Object.entries(data)) : {}
}

/** Model rows as plain rows: each item's After version, else its Before one, its ends as presented row IDs. */
export function rowsOf(rows: readonly unknown[], ends: {before: ReadonlyMap<string, string>; after: ReadonlyMap<string, string>}): Row[] {
  const result: Row[] = []
  for (const row of rows) {
    const id = textOf(fieldAt(row, 'id'))
    const after = sideOf(fieldAt(row, 'after'))
    const before = sideOf(fieldAt(row, 'before'))
    const source = after ?? before
    if (id === undefined || !source) continue
    const side = after ? 'after' : 'before'
    const end = (at: string | undefined) => (at === undefined ? undefined : (ends[side].get(at) ?? at))
    result.push({
      id,
      status: textOf(fieldAt(row, 'status')) ?? 'unchanged',
      kind: source.kind,
      label: source.label ?? '',
      data: record(source.data),
      from: end(source.from),
      to: end(source.to),
      evidence: source.evidence,
      before: after && before ? {data: record(before.data), evidence: before.evidence} : undefined,
    })
  }
  return result
}
