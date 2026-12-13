import {flowStepLimit} from './constants.js'
import {activeReads, edgeChange, FLOW, memberIn, unchanged, type Edge, type Graph} from './graph.js'
import type {Slice} from './slices.js'
import {t} from '../words.js'

/** A call's place in its method, the calls without one last. */
function order(edge: Edge): number {
  return typeof edge.data.order === 'number' ? edge.data.order : Number.MAX_SAFE_INTEGER
}

/** Changes first, then the rest. */
export function rank(status: string): number {
  return unchanged(status) ? 1 : 0
}

/** How a step is reached, by the relationship that reaches it. */
function viaOf(kind: string): Step['via'] {
  if (kind === 'dispatches' || kind === 'requests') return kind
  return 'calls'
}

/** One line of the flow tree: a member at its depth, reached by a call or a dispatch. */
export interface Step {
  key: string
  id: string
  depth: number
  via: 'root' | 'calls' | 'dispatches' | 'requests' | 'reads'
  /** The call's own change, for a step reached by one. */
  edgeStatus: string
  /** Shown already above: not expanded again. */
  repeat: boolean
  /** How many calls from the same caller to this callee the step stands for. */
  count: number
}

/**
 * The slice's calls as an indented tree, in call order, each member expanded once. Calls from one caller to the same
 * callee are one step at the first call's place, with their count; it is added or removed only when all of them are.
 */
export function flowTree(graph: Graph, slice: Slice, limit = flowStepLimit): Step[] {
  const steps: Step[] = []
  const expanded = new Set<string>()
  const visit = (id: string, depth: number, via: Step['via'], edgeStatus: string, count: number, key: string) => {
    if (steps.length >= limit) return
    const repeat = expanded.has(id)
    steps.push({key, id, depth, via, edgeStatus, repeat, count})
    if (repeat) return
    expanded.add(id)
    const groups = new Map<string, Edge[]>()
    const next = (graph.out.get(id) ?? [])
      .filter(edge => FLOW.has(edge.kind) && slice.members.has(edge.to))
      .toSorted((a, b) => order(a) - order(b))
    for (const edge of next) {
      const group = groups.get(edge.to)
      if (group) group.push(edge)
      else groups.set(edge.to, [edge])
    }
    for (const [to, group] of groups) {
      const [first] = group
      if (!first) continue
      const statuses = [...new Set(group.map(edgeChange))]
      const status = statuses.length === 1 ? (statuses[0] ?? 'unchanged') : 'unchanged'
      visit(to, depth + 1, viaOf(first.kind), status, group.length, `${key}/${first.id}`)
    }
    // Reading a member that runs code, after the calls.
    for (const read of activeReads(graph, id)) {
      if (slice.members.has(read) && !groups.has(read)) visit(read, depth + 1, 'reads', 'unchanged', 1, `${key}/read:${read}`)
    }
  }
  for (const root of slice.roots) visit(root, 0, 'root', 'unchanged', 1, root)
  return steps
}

/** A value moving between members: `source → target` (`assigns`) or `target = value` (`sets`), in a slice member. */
export interface Flow {
  id: string
  kind: 'assigns' | 'sets'
  /** The member it happens in. */
  in: string
  source: string | null
  target: string
  value: string | null
  status: string
}

export function dataFlows(graph: Graph, slice: Slice): Flow[] {
  const flows: Flow[] = []
  for (const edge of graph.edges) {
    if (edge.kind === 'assigns') {
      const where = memberIn(graph, edge)
      if (where && slice.members.has(where)) {
        flows.push({id: edge.id, kind: 'assigns', in: where, source: edge.from, target: edge.to, value: null, status: edge.status})
      }
    } else if (edge.kind === 'sets' && slice.members.has(edge.from)) {
      const value = typeof edge.data.value === 'string' ? edge.data.value : null
      flows.push({id: edge.id, kind: 'sets', in: edge.from, source: null, target: edge.to, value, status: edge.status})
    }
  }
  return flows.toSorted((a, b) => rank(a.status) - rank(b.status))
}

/** The values a slice puts into one type's members: what each member gets, and the tables the type's members map to. */
export interface DataGroup {
  /** The type, or null for members whose type the model lacks. */
  type: string | null
  label: string
  tables: string[]
  changed: boolean
  lines: {flow: Flow; member: string}[]
}

/** The slice's data flows by the type they fill, types with changes first. */
export function dataGroups(graph: Graph, slice: Slice): DataGroup[] {
  const groups = new Map<string, DataGroup>()
  for (const flow of dataFlows(graph, slice)) {
    const type = (graph.incoming.get(flow.target) ?? []).find(edge => edge.kind === 'contains')?.from ?? null
    const key = type ?? ''
    let group = groups.get(key)
    if (!group) {
      group = {type, label: type ? (graph.nodes.get(type)?.label ?? type) : t('其他', 'Other'), tables: [], changed: false, lines: []}
      groups.set(key, group)
    }
    for (const map of graph.out.get(flow.target) ?? []) {
      if (map.kind !== 'maps') continue
      const table = (graph.incoming.get(map.to) ?? []).find(edge => edge.kind === 'contains')?.from
      const label = table ? graph.nodes.get(table)?.label : undefined
      if (label && !group.tables.includes(label)) group.tables.push(label)
    }
    if (!unchanged(flow.status)) group.changed = true
    group.lines.push({flow, member: graph.nodes.get(flow.target)?.label ?? flow.target})
  }
  return [...groups.values()].toSorted((a, b) => Number(b.changed) - Number(a.changed) || a.label.localeCompare(b.label))
}
