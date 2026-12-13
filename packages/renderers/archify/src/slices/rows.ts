import {fieldAt, textOf} from './fields.js'
import {t} from '../words.js'
import type {Graph, Item, Node, Row} from './slice.js'

/** One version of a presented row. */
interface Side {
  kind: string
  label?: string | undefined
  from?: string | undefined
  to?: string | undefined
  data?: unknown
  evidence?: unknown
}

/** A presented row's version, when it has one. */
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

/** A row's data as a record, when it is an object. */
function record(data: unknown): Record<string, unknown> | undefined {
  return typeof data === 'object' && data !== null ? Object.fromEntries(Object.entries(data)) : undefined
}

/**
 * Model rows as the host presents them (each with its Before and After versions and what the comparison says about
 * it) as slice rows: each item's After version, else its Before one, its ends as presented row IDs.
 */
export function rowsOf(rows: readonly unknown[], ends: {before: ReadonlyMap<string, string>; after: ReadonlyMap<string, string>}): Row[] {
  const result: Row[] = []
  for (const row of rows) {
    const id = textOf(fieldAt(row, 'id'))
    const after = sideOf(fieldAt(row, 'after'))
    const before = sideOf(fieldAt(row, 'before'))
    const source = after ?? before
    if (id === undefined || !source) continue
    const side = after ? 'after' : 'before'
    const item: Item = {id, kind: source.kind, label: source.label ?? '', data: record(source.data) ?? {}}
    const previous = after ? record(before?.data) : undefined
    if (previous) item.previous = previous
    if (source.evidence !== undefined) item.evidence = source.evidence
    if (after && before?.evidence !== undefined) item.previousEvidence = before.evidence
    if (source.from !== undefined) item.from = ends[side].get(source.from) ?? source.from
    if (source.to !== undefined) item.to = ends[side].get(source.to) ?? source.to
    result.push({id, status: textOf(fieldAt(row, 'status')) ?? 'unchanged', item})
  }
  return result
}

/** Changed data members by the type that declares them, for the unreached slice. */
export function byType(graph: Graph, ids: readonly string[]): {label: string; members: Node[]}[] {
  const groups = new Map<string, {label: string; members: Node[]}>()
  for (const id of ids) {
    const node = graph.nodes.get(id)
    if (!node) continue
    const type = (graph.incoming.get(id) ?? []).find(edge => edge.kind === 'contains')?.from ?? ''
    const group = groups.get(type) ?? {label: graph.nodes.get(type)?.label ?? t('其他', 'Other'), members: []}
    group.members.push(node)
    groups.set(type, group)
  }
  return [...groups.values()].toSorted((a, b) => a.label.localeCompare(b.label))
}
