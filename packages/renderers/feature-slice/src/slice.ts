import {t} from './words.js'

/**
 * Feature slices of a joined feature model (`feature-model`): from an entry point, the calls that reach what
 * changed and what it leads to, the data copied between members on the way, and the columns it writes. Pure functions
 * over the model's rows, so the view and the tests share them.
 */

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
const FLOW = new Set(['calls', 'dispatches', 'requests'])
/** Relationships whose change makes the member they start from part of what changed. */
const EFFECTS = new Set(['calls', 'dispatches', 'writes', 'sets', 'persists', 'runs', 'contacts'])

const unchanged = (status: string) => status === 'unchanged'

/**
 * A relationship's change as a reader sees it. A call or dispatch that is only modified kept its caller and callee and
 * moved within its method (its `order`), which says nothing about what the flow does, so it counts as unchanged.
 */
export const edgeChange = (edge: Edge) => (FLOW.has(edge.kind) && edge.status === 'modified' ? 'unchanged' : edge.status)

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
  const dataNodes = [...nodes.values()].filter(node => DATA_KINDS.has(String(node.data.memberKind ?? '')))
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

const DATA_KINDS = new Set(['field', 'property', 'event'])

/**
 * The member an assignment happens in (`data.in`): its node ID (short IDs), or the full symbol ID of one
 * (`data.symbol`, from older extractions).
 */
function memberIn(graph: Graph, edge: Edge): string | undefined {
  const where = edge.data.in
  if (typeof where !== 'string') return undefined
  return graph.nodes.has(where) ? where : graph.bySymbol.get(where)
}

/** The members a node reads (`data.reads`). */
const readsOf = (node: Node) => (Array.isArray(node.data.reads) ? node.data.reads.filter((id): id is string => typeof id === 'string') : [])

/** The active data members `id` reads: where a flow goes on through a read. */
function activeReads(graph: Graph, id: string): string[] {
  const node = graph.nodes.get(id)
  return node ? readsOf(node).filter(read => graph.active.has(read)) : []
}

const sourceOf = (data: Record<string, unknown>) => (typeof data.source === 'string' ? data.source : null)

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

const isMember = (graph: Graph, id: string) => graph.nodes.get(id)?.kind === 'member'

/** The members a comparison changed: changed members, the members whose calls or writes changed, and writers of changed columns. */
export function changedMembers(graph: Graph): Set<string> {
  const seeds = new Set<string>()
  for (const node of graph.nodes.values()) {
    if (node.kind === 'member' && !unchanged(node.status)) seeds.add(node.id)
  }
  for (const edge of graph.edges) {
    if (unchanged(edgeChange(edge))) continue
    if (EFFECTS.has(edge.kind) && isMember(graph, edge.from)) seeds.add(edge.from)
    if (edge.kind === 'assigns') {
      const where = memberIn(graph, edge)
      if (where) seeds.add(where)
    }
  }
  // A changed column or statement: the members that write or run it.
  for (const node of graph.nodes.values()) {
    if (unchanged(node.status)) continue
    if (node.kind === 'column') {
      for (const map of graph.incoming.get(node.id) ?? []) {
        if (map.kind !== 'maps') continue
        for (const write of graph.incoming.get(map.from) ?? []) if (write.kind === 'writes') seeds.add(write.from)
      }
    }
    if (node.kind === 'sql' || node.kind === 'external') for (const run of graph.incoming.get(node.id) ?? []) seeds.add(run.from)
  }
  return seeds
}

/** Members reachable from `starts` along `FLOW`, forward (callee-ward) or backward, within `depth` steps. */
export function reach(graph: Graph, starts: Iterable<string>, direction: 'forward' | 'backward', depth = Infinity): Set<string> {
  const seen = new Set<string>(starts)
  let frontier = [...seen]
  for (let step = 0; step < depth && frontier.length; step++) {
    const next: string[] = []
    for (const id of frontier) {
      const edges = direction === 'forward' ? graph.out.get(id) : graph.incoming.get(id)
      const others = (edges ?? []).filter(edge => FLOW.has(edge.kind)).map(edge => (direction === 'forward' ? edge.to : edge.from))
      others.push(...(direction === 'forward' ? activeReads(graph, id) : (graph.readers.get(id) ?? [])))
      for (const other of others) {
        if (!seen.has(other)) {
          seen.add(other)
          next.push(other)
        }
      }
    }
    frontier = next
  }
  return seen
}

export interface Slice {
  /** An entry's own changes, changes many entries share, or changes no entry reaches. */
  kind: 'entry' | 'shared' | 'unreached'
  /** The entry member, for an entry's slice. */
  entry: string | null
  /** How many entries reach the slice's changes: one for an entry's, the most for shared ones. */
  entries: number
  /** Where the flow tree starts: the entry, or the unreached changes. */
  roots: string[]
  /** The members the slice shows. */
  members: Set<string>
  /** The changed members in it. */
  changed: Set<string>
  /** Changed fields, properties and events no member in any slice uses, for the unreached slice. */
  data: string[]
  /** The entries that reach a shared slice's changes, by name. */
  reachers?: string[]
}

/** A field, property or event: data a method uses, rather than a step of a flow. */
export const isData = (graph: Graph, id: string) => DATA_KINDS.has(String(graph.nodes.get(id)?.data.memberKind ?? ''))

/** The members that use each data member: read it (`data.reads`), write it, assign to or from it, or set it. */
export function users(graph: Graph): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  const use = (data: string, member: string | undefined) => {
    if (!member) return
    const set = map.get(data) ?? new Set<string>()
    set.add(member)
    map.set(data, set)
  }
  for (const node of graph.nodes.values()) {
    if (Array.isArray(node.data.reads)) for (const read of node.data.reads) if (typeof read === 'string') use(read, node.id)
  }
  for (const edge of graph.edges) {
    if (edge.kind === 'writes' || edge.kind === 'sets') use(edge.to, edge.from)
    else if (edge.kind === 'assigns') {
      const where = memberIn(graph, edge)
      use(edge.from, where)
      use(edge.to, where)
    }
  }
  return map
}

/** How far a slice follows calls past what changed, toward the data it writes. */
const DOWNSTREAM = 6
/** How far a slice follows calls from an entry when nothing changed (an extraction). */
const WHOLE = 6
/** A change reached from more than this share of the entries, and from at least `SHARED_MIN` of them, is shared. */
const SHARED_SHARE = 0.1
const SHARED_MIN = 5

/**
 * The slices of a comparison. A change many entries reach (a shared helper) is in one shared slice; each entry that
 * reaches a change of its own gets a slice: the members on the way from the entry to those changes, and what they call
 * on toward the data. Changes no entry reaches form a slice too. Shared changes come first, then entries by how many
 * changes they reach. Without changes (an extraction), one slice per entry: what it calls, `WHOLE` calls deep.
 */
export function slices(graph: Graph, changed: Set<string>): Slice[] {
  const entries = [...graph.nodes.values()].filter(node => node.kind === 'member' && typeof node.data.entry === 'string')
  if (!changed.size) {
    return entries.map(entry => ({
      kind: 'entry',
      entry: entry.id,
      entries: 1,
      roots: [entry.id],
      members: reach(graph, [entry.id], 'forward', WHOLE),
      changed: new Set<string>(),
      data: [],
    }))
  }
  const upstream = reach(graph, changed, 'backward')
  const hits = new Map<string, {forward: Set<string>; hit: Set<string>}>()
  const reachedBy = new Map<string, number>()
  // Shared is judged within each kind of entry: a server action many pages call through HTTP is still one action's
  // change among the actions, and keeps its own slice.
  const kindOf = (id: string) => String(graph.nodes.get(id)?.data.entry ?? '')
  const reachedByKind = new Map<string, Map<string, number>>()
  for (const entry of entries) {
    if (!upstream.has(entry.id)) continue
    const forward = reach(graph, [entry.id], 'forward')
    const hit = new Set([...changed].filter(id => forward.has(id)))
    if (!hit.size) continue
    hits.set(entry.id, {forward, hit})
    const counts = reachedByKind.get(kindOf(entry.id)) ?? new Map<string, number>()
    reachedByKind.set(kindOf(entry.id), counts)
    for (const id of hit) {
      reachedBy.set(id, (reachedBy.get(id) ?? 0) + 1)
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  const sharedByKind = new Map<string, Set<string>>()
  for (const [kind, counts] of reachedByKind) {
    const threshold = Math.max(SHARED_MIN, entries.filter(entry => kindOf(entry.id) === kind).length * SHARED_SHARE)
    sharedByKind.set(kind, new Set([...counts].filter(([, count]) => count > threshold).map(([id]) => id)))
  }
  const shared = new Set([...sharedByKind.values()].flatMap(ids => [...ids]))

  const result: Slice[] = []
  for (const [entry, {forward, hit}] of hits) {
    const sharedHere = sharedByKind.get(kindOf(entry)) ?? new Set<string>()
    const own = new Set([...hit].filter(id => !sharedHere.has(id)))
    if (!own.size) continue
    const toward = reach(graph, own, 'backward')
    const members = new Set([...forward].filter(id => toward.has(id)))
    for (const id of reach(graph, own, 'forward', DOWNSTREAM)) members.add(id)
    result.push({kind: 'entry', entry, entries: 1, roots: [entry], members, changed: own, data: []})
  }
  result.sort((a, b) => b.changed.size - a.changed.size || name(graph, a.entry).localeCompare(name(graph, b.entry)))
  if (shared.size) {
    const entries = Math.max(...[...shared].map(id => reachedBy.get(id) ?? 0))
    const reachers = [...hits]
      .filter(([entry, {hit}]) => [...hit].some(id => sharedByKind.get(kindOf(entry))?.has(id)))
      .map(([entry]) => entry)
      .sort((a, b) => name(graph, a).localeCompare(name(graph, b)))
    result.unshift({kind: 'shared', entry: null, entries, ...rooted(graph, shared), data: [], reachers})
  }
  // A changed data member a shown member uses is seen in that member's code; the rest are listed by their types.
  const shown = new Set(result.flatMap(slice => [...slice.members]))
  const used = users(graph)
  const left = [...changed].filter(id => !reachedBy.has(id))
  const steps = new Set(left.filter(id => !isData(graph, id)))
  const data = left.filter(id => isData(graph, id) && ![...(used.get(id) ?? [])].some(member => shown.has(member)))
  if (steps.size || data.length) result.push({kind: 'unreached', entry: null, entries: 0, ...rooted(graph, steps), data})
  return result
}

const name = (graph: Graph, id: string | null) => (id ? (graph.nodes.get(id)?.name ?? id) : '')

/** The entry points, by name. */
export function entriesOf(graph: Graph): Node[] {
  return [...graph.nodes.values()]
    .filter(node => node.kind === 'member' && typeof node.data.entry === 'string')
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** One entry's whole flow, `WHOLE` calls deep, whether a change reaches it or not; the changes on it are marked. */
export function entrySlice(graph: Graph, entry: string, changed: Set<string>): Slice {
  const members = reach(graph, [entry], 'forward', WHOLE)
  return {kind: 'entry', entry, entries: 1, roots: [entry], members, changed: new Set([...changed].filter(id => members.has(id))), data: []}
}

/** A slice of changes without an entry: rooted at the ones no other of them calls, with what they call on. */
function rooted(graph: Graph, changes: Set<string>) {
  const roots = [...changes].filter(id => !(graph.incoming.get(id) ?? []).some(edge => FLOW.has(edge.kind) && changes.has(edge.from)))
  return {roots: roots.length ? roots : [...changes], members: reach(graph, changes, 'forward', DOWNSTREAM), changed: changes}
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
export function flowTree(graph: Graph, slice: Slice, limit = 400): Step[] {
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
      .sort((a, b) => order(a) - order(b))
    for (const edge of next) {
      const group = groups.get(edge.to)
      if (group) group.push(edge)
      else groups.set(edge.to, [edge])
    }
    for (const [to, group] of groups) {
      const first = group[0]!
      const statuses = new Set(group.map(edgeChange))
      const status = statuses.size === 1 ? [...statuses][0]! : 'unchanged'
      visit(to, depth + 1, first.kind as Step['via'], status, group.length, `${key}/${first.id}`)
    }
    // Reading a member that runs code, after the calls.
    for (const read of activeReads(graph, id)) {
      if (slice.members.has(read) && !groups.has(read)) visit(read, depth + 1, 'reads', 'unchanged', 1, `${key}/read:${read}`)
    }
  }
  for (const root of slice.roots) visit(root, 0, 'root', 'unchanged', 1, root)
  return steps
}

const order = (edge: Edge) => (typeof edge.data.order === 'number' ? edge.data.order : Number.MAX_SAFE_INTEGER)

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
  return flows.sort((a, b) => rank(a.status) - rank(b.status))
}

/** Changes first, then the rest. */
const rank = (status: string) => (unchanged(status) ? 1 : 0)

/** What a slice does to one table: the columns it writes, the EF operations on it and raw statements naming it. */
export interface TableEffect {
  table: string
  label: string
  status: string
  columns: {id: string; label: string; status: string; by: string[]}[]
  operations: {name: string; by: string; status: string}[]
}

/** A call that leaves the process: an HTTP request, a sent mail or an awaited call into another service's package. */
export interface External {
  id: string
  label: string
  category: string
  by: string
  status: string
}

export interface Effects {
  tables: TableEffect[]
  /** `candidate`: one of the texts the member it is read from is set to, so the statement may be another of them. */
  statements: {id: string; label: string; tables: string[]; by: string; status: string; candidate: boolean}[]
  externals: External[]
}

export function effects(graph: Graph, slice: Slice): Effects {
  const tables = new Map<string, TableEffect>()
  const tableOf = (column: string) => (graph.incoming.get(column) ?? []).find(edge => edge.kind === 'contains')?.from
  const effect = (table: string) => {
    let found = tables.get(table)
    if (!found) {
      const node = graph.nodes.get(table)
      found = {table, label: node?.label ?? table, status: node?.status ?? 'unchanged', columns: [], operations: []}
      tables.set(table, found)
    }
    return found
  }
  const column = (id: string, by: string) => {
    const table = tableOf(id)
    const node = graph.nodes.get(id)
    if (!table || !node) return
    const target = effect(table)
    const known = target.columns.find(item => item.id === id)
    if (known) {
      if (!known.by.includes(by)) known.by.push(by)
    } else target.columns.push({id, label: node.label, status: node.status, by: [by]})
  }
  const statements: Effects['statements'] = []
  const externals: External[] = []
  for (const member of slice.members) {
    for (const edge of graph.out.get(member) ?? []) {
      if (edge.kind === 'writes') {
        for (const map of graph.out.get(edge.to) ?? []) if (map.kind === 'maps') column(map.to, member)
      } else if (edge.kind === 'persists') {
        // The entity type's mapped columns name its table.
        const tableIds = new Set<string>()
        for (const contains of graph.out.get(edge.to) ?? []) {
          if (contains.kind !== 'contains') continue
          for (const map of graph.out.get(contains.to) ?? []) {
            const table = map.kind === 'maps' ? tableOf(map.to) : undefined
            if (table) tableIds.add(table)
          }
        }
        const name = typeof edge.data.operation === 'string' ? edge.data.operation : 'write'
        for (const table of tableIds) effect(table).operations.push({name, by: member, status: edge.status})
      } else if (edge.kind === 'runs') {
        const node = graph.nodes.get(edge.to)
        if (!node) continue
        const named = Array.isArray(node.data.tables) ? node.data.tables.filter((name): name is string => typeof name === 'string') : []
        statements.push({
          id: node.id,
          label: node.label,
          tables: named,
          by: member,
          status: node.status,
          candidate: node.data.candidate === true,
        })
      } else if (edge.kind === 'contacts') {
        const node = graph.nodes.get(edge.to)
        if (!node) continue
        const category = typeof node.data.category === 'string' ? node.data.category : 'package'
        externals.push({id: node.id, label: node.label, category, by: member, status: node.status})
      }
    }
  }
  const sorted = [...tables.values()].sort((a, b) => a.label.localeCompare(b.label))
  for (const table of sorted) table.columns.sort((a, b) => rank(a.status) - rank(b.status) || a.label.localeCompare(b.label))
  externals.sort((a, b) => rank(a.status) - rank(b.status) || a.category.localeCompare(b.category) || a.label.localeCompare(b.label))
  return {tables: sorted, statements, externals}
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
  return [...groups.values()].sort((a, b) => Number(b.changed) - Number(a.changed) || a.label.localeCompare(b.label))
}
