import {declaredOf} from './declaration.js'
import {t} from '../words.js'

// The graph a feature model's rows make: entities as nodes, relationships as edges both ways, and the data members
// whose reads run code.

/** An entity or relationship as presented: its After version, else its Before one. */
export interface Item {
  id: string
  kind: string
  label: string
  from?: string
  to?: string
  data?: Record<string, unknown>
  /** The Before version's data, for an item both versions have. */
  previous?: Record<string, unknown>
  /** Where the item is (`evidence`), in its After version, else its Before one. */
  evidence?: unknown
  /** The Before version's evidence, for an item both versions have. */
  previousEvidence?: unknown
}

/** Where a declaration is in one version: its file, its first and last lines, and the column it starts at. */
export interface Declared {
  path: string
  from: number
  to: number
  column: number
}

/** A presented row and what the comparison says about it (`unchanged` in an extraction). */
export interface Row {
  id: string
  status: string
  item: Item
}

export interface Node {
  id: string
  kind: string
  label: string
  /** The name a reader knows it by: `Type.Member`, `table.column`. */
  name: string
  data: Record<string, unknown>
  status: string
  /** A method's or property's declaration in each version; null where the version has none. */
  source: {before: string | null; after: string | null}
  /** Where its declaration is in each version, to read its text from the host; null where the version has none. */
  declared: {before: Declared | null; after: Declared | null}
  /** A digest of its declaration's text in each version (`data.sourceHash`); equal digests mean equal text. */
  hash: {before: string | null; after: string | null}
}

export interface Edge {
  id: string
  kind: string
  from: string
  to: string
  data: Record<string, unknown>
  status: string
}

export interface Graph {
  nodes: Map<string, Node>
  edges: Edge[]
  out: Map<string, Edge[]>
  incoming: Map<string, Edge[]>
  /** Node IDs by their full symbol ID (`data.symbol`), which `assigns` edges name the member they happen in by. */
  bySymbol: Map<string, string>
  /**
   * Data members that run code when read: a field whose initializer calls a method (`Lazy<T>`), or a property whose
   * getter does, or one that reads such a member. A flow goes on through reading them.
   */
  active: Set<string>
  /** The members reading each active data member. */
  readers: Map<string, string[]>
}

/** The relationships a flow follows from caller to callee. */
// `requests`: a page's HTTP request to the server action its address reaches.
export const FLOW = new Set(['calls', 'dispatches', 'requests'])
/** Relationships whose change makes the member they start from part of what changed. */
export const EFFECTS = new Set(['calls', 'dispatches', 'writes', 'sets', 'persists', 'runs', 'contacts'])

export const unchanged = (status: string) => status === 'unchanged'

/**
 * A relationship's change as a reader sees it. A call or dispatch that is only modified kept its caller and callee and
 * moved within its method (its `order`), which says nothing about what the flow does, so it counts as unchanged.
 */
export const edgeChange = (edge: Edge) => (FLOW.has(edge.kind) && edge.status === 'modified' ? 'unchanged' : edge.status)

export const DATA_KINDS = new Set(['field', 'property', 'event'])

/** A member's kind (`method`, `field`, …), or none. */
export function memberKindOf(node: Node | undefined): string {
  return typeof node?.data.memberKind === 'string' ? node.data.memberKind : ''
}

export function buildGraph(entities: readonly Row[], relationships: readonly Row[]): Graph {
  const nodes = new Map<string, Node>()
  const bySymbol = new Map<string, string>()
  for (const row of entities) {
    const data = row.item.data ?? {}
    const sides = <T>(read: (data: Record<string, unknown>, evidence: unknown) => T | null) => ({
      before: row.status === 'added' ? null : read(row.item.previous ?? data, row.item.previousEvidence ?? row.item.evidence),
      after: row.status === 'removed' ? null : read(data, row.item.evidence),
    })
    nodes.set(row.id, {
      id: row.id,
      kind: row.item.kind,
      label: row.item.label,
      name: row.item.label,
      data,
      status: row.status,
      source: sides(sourceOf),
      declared: sides((_, evidence) => declaredOf(evidence)),
      hash: sides(each => (typeof each.sourceHash === 'string' ? each.sourceHash : null)),
    })
    if (typeof data.symbol === 'string') bySymbol.set(data.symbol, row.id)
  }
  const edges: Edge[] = []
  const out = new Map<string, Edge[]>()
  const incoming = new Map<string, Edge[]>()
  for (const row of relationships) {
    const {from, to} = row.item
    if (from === undefined || to === undefined || !nodes.has(from) || !nodes.has(to)) continue
    const edge: Edge = {id: row.id, kind: row.item.kind, from, to, data: row.item.data ?? {}, status: row.status}
    edges.push(edge)
    push(out, from, edge)
    push(incoming, to, edge)
  }
  // Names: a member under its type (a constructor as `new Type`), a column under its table.
  for (const edge of edges) {
    if (edge.kind !== 'contains') continue
    const owner = nodes.get(edge.from)
    const part = nodes.get(edge.to)
    if (!owner || !part) continue
    if (owner.kind === 'type' && part.kind === 'member') part.name = memberName(owner.label, part.label)
    else if (owner.kind === 'table' && part.kind === 'column') part.name = `${owner.label}.${part.label}`
  }
  const active = new Set<string>()
  const dataNodes = [...nodes.values()].filter(node => DATA_KINDS.has(memberKindOf(node)))
  for (const node of dataNodes) if ((out.get(node.id) ?? []).some(edge => FLOW.has(edge.kind))) active.add(node.id)
  for (let grew = true; grew;) {
    grew = false
    for (const node of dataNodes) {
      if (!active.has(node.id) && readsOf(node).some(id => active.has(id))) {
        active.add(node.id)
        grew = true
      }
    }
  }
  const readers = new Map<string, string[]>()
  for (const node of nodes.values()) {
    for (const id of readsOf(node)) if (active.has(id)) readers.set(id, [...(readers.get(id) ?? []), node.id])
  }
  return {nodes, edges, out, incoming, bySymbol, active, readers}
}

/**
 * The member an assignment happens in (`data.in`): its node ID (short IDs), or the full symbol ID of one
 * (`data.symbol`, from older extractions).
 */
export function memberIn(graph: Graph, edge: Edge): string | undefined {
  const where = edge.data.in
  if (typeof where !== 'string') return undefined
  return graph.nodes.has(where) ? where : graph.bySymbol.get(where)
}

/** The members a node reads (`data.reads`). */
function readsOf(node: Node): string[] {
  return Array.isArray(node.data.reads) ? node.data.reads.filter((id): id is string => typeof id === 'string') : []
}

/** The active data members `id` reads: where a flow goes on through a read. */
export function activeReads(graph: Graph, id: string): string[] {
  const node = graph.nodes.get(id)
  return node ? readsOf(node).filter(read => graph.active.has(read)) : []
}

function sourceOf(data: Record<string, unknown>): string | null {
  return typeof data.source === 'string' ? data.source : null
}

function memberName(type: string, member: string) {
  if (member === '.ctor') return `new ${type}`
  if (member === '.cctor') return t(`${type}（靜態初始化）`, `${type} (static initializer)`)
  return `${type}.${member}`
}

function push(map: Map<string, Edge[]>, key: string, edge: Edge) {
  const list = map.get(key)
  if (list) list.push(edge)
  else map.set(key, [edge])
}

export const isMember = (graph: Graph, id: string) => graph.nodes.get(id)?.kind === 'member'

/** A field, property or event: data a method uses, rather than a step of a flow. */
export const isData = (graph: Graph, id: string) => DATA_KINDS.has(memberKindOf(graph.nodes.get(id)))
