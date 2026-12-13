import {downstreamDepth, sharedMin, sharedShare, wholeDepth} from './constants.js'
import {FLOW, isData, type Graph, type Node} from './graph.js'
import {reach, users} from './reach.js'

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

/**
 * The slices of a comparison. A change many entries reach (a shared helper) is in one shared slice; each entry that
 * reaches a change of its own gets a slice: the members on the way from the entry to those changes, and what they call
 * on toward the data. Changes no entry reaches form a slice too. Shared changes come first, then entries by how many
 * changes they reach. Without changes (an extraction), one slice per entry: what it calls, `wholeDepth` calls deep.
 */
export function slices(graph: Graph, changed: Set<string>): Slice[] {
  const entries = [...graph.nodes.values()].filter(node => node.kind === 'member' && typeof node.data.entry === 'string')
  if (!changed.size) {
    return entries.map(entry => ({
      kind: 'entry',
      entry: entry.id,
      entries: 1,
      roots: [entry.id],
      members: reach(graph, [entry.id], 'forward', wholeDepth),
      changed: new Set<string>(),
      data: [],
    }))
  }
  const upstream = reach(graph, changed, 'backward')
  const hits = new Map<string, {forward: Set<string>; hit: Set<string>}>()
  const reachedBy = new Map<string, number>()
  // Shared is judged within each kind of entry: a server action many pages call through HTTP is still one action's
  // change among the actions, and keeps its own slice.
  const kindOf = (id: string) => {
    const entry = graph.nodes.get(id)?.data.entry
    return typeof entry === 'string' ? entry : ''
  }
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
    const threshold = Math.max(sharedMin, entries.filter(entry => kindOf(entry.id) === kind).length * sharedShare)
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
    for (const id of reach(graph, own, 'forward', downstreamDepth)) members.add(id)
    result.push({kind: 'entry', entry, entries: 1, roots: [entry], members, changed: own, data: []})
  }
  result.sort((a, b) => b.changed.size - a.changed.size || name(graph, a.entry).localeCompare(name(graph, b.entry)))
  if (shared.size) {
    const reachedMost = Math.max(...[...shared].map(id => reachedBy.get(id) ?? 0))
    const reachers = [...hits]
      .filter(([entry, {hit}]) => [...hit].some(id => sharedByKind.get(kindOf(entry))?.has(id)))
      .map(([entry]) => entry)
      .toSorted((a, b) => name(graph, a).localeCompare(name(graph, b)))
    result.unshift({kind: 'shared', entry: null, entries: reachedMost, ...rooted(graph, shared), data: [], reachers})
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

function name(graph: Graph, id: string | null): string {
  return id ? (graph.nodes.get(id)?.name ?? id) : ''
}

/**
 * The slices that touch a scope: an entry's when the entry or a change on its way lies inside, one without an entry when
 * a change of it does. `inside` says whether a member lies inside.
 */
export function slicesInside(all: readonly Slice[], inside: (member: string) => boolean): Slice[] {
  return all.filter(item => (item.entry !== null && inside(item.entry)) || [...item.changed, ...item.data].some(inside))
}

/** The entry points, by name. */
export function entriesOf(graph: Graph): Node[] {
  return [...graph.nodes.values()]
    .filter(node => node.kind === 'member' && typeof node.data.entry === 'string')
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** One entry's whole flow, `wholeDepth` calls deep, whether a change reaches it or not; the changes on it are marked. */
export function entrySlice(graph: Graph, entry: string, changed: Set<string>): Slice {
  const members = reach(graph, [entry], 'forward', wholeDepth)
  return {kind: 'entry', entry, entries: 1, roots: [entry], members, changed: new Set([...changed].filter(id => members.has(id))), data: []}
}

/** A slice of changes without an entry: rooted at the ones no other of them calls, with what they call on. */
function rooted(graph: Graph, changes: Set<string>) {
  const roots = [...changes].filter(id => !(graph.incoming.get(id) ?? []).some(edge => FLOW.has(edge.kind) && changes.has(edge.from)))
  return {roots: roots.length ? roots : [...changes], members: reach(graph, changes, 'forward', downstreamDepth), changed: changes}
}
