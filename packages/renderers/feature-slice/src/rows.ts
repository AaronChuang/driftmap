import {t} from './words.js'
import type {Graph, Item, Node, Row} from './slice.js'

/** A model row as the host presents it: its Before and After versions and what the comparison says about it. */
export interface Presented {
  id: string
  status: string
  before?: {id: string; kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
  after?: {id: string; kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
}

/** Model rows as slice rows: each item's After version, else its Before one, its ends as presented row IDs. */
export function rowsOf(rows: readonly Presented[], ends: {before: ReadonlyMap<string, string>; after: ReadonlyMap<string, string>}): Row[] {
  const result: Row[] = []
  for (const row of rows) {
    const side = row.after ? 'after' : 'before'
    const source = row.after ?? row.before
    if (!source) continue
    const item: Item = {id: row.id, kind: source.kind, label: source.label ?? '', data: record(source.data) ?? {}}
    const previous = row.after ? record(row.before?.data) : undefined
    if (previous) item.previous = previous
    if (source.evidence !== undefined) item.evidence = source.evidence
    if (row.after && row.before?.evidence !== undefined) item.previousEvidence = row.before.evidence
    if (source.from !== undefined) item.from = ends[side].get(source.from) ?? source.from
    if (source.to !== undefined) item.to = ends[side].get(source.to) ?? source.to
    result.push({id: row.id, status: row.status, item})
  }
  return result
}

/** A row's data as a record, when it is an object. */
const record = (data: unknown) => (data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined)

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
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
}
