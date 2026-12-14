// What a reviewer looks at first in a comparison: the HTTP routes removed or re-signed, the public API changed, the
// tables and columns changed, the new cycles and the new dependencies between namespaces, in that order, each kind by
// how many entries' flows pass it. And what that reach is: how many entries pass each member and each namespace.
import type {Analysis} from './analysis.js'
import {namespaceKey, type AnalysisSource} from './analysis-links.js'
import {cycleId} from './analysis-findings.js'
import {reached} from './sequence-reach.js'
import type {Entry, SequenceModel} from './sequence-model.js'

/** How many entries' flows pass each member and each namespace (by `namespaceKey`). */
export interface Reach {
  members: ReadonlyMap<string, number>
  namespaces: ReadonlyMap<string, number>
}

/** Each member's and namespace's count of the entries whose flow, as deep as a sequence follows it, passes it. */
export function reachOf(flows: SequenceModel, places: AnalysisSource['places'], entries: readonly Entry[]): Reach {
  const members = new Map<string, number>()
  const namespaces = new Map<string, number>()
  for (const entry of entries) {
    const walk = reached(flows, entry.id)
    for (const member of walk.members) members.set(member, (members.get(member) ?? 0) + 1)
    const keys = new Set(
      [...walk.types].flatMap(type => {
        const place = places.get(type)
        return place ? [namespaceKey(place.project, place.namespace)] : []
      }),
    )
    for (const key of keys) namespaces.set(key, (namespaces.get(key) ?? 0) + 1)
  }
  return {members, namespaces}
}

/** A thing to look at first, the reach it has, and where it opens. */
export interface QueueItem {
  kind: 'route' | 'api' | 'table' | 'cycle' | 'dependency'
  /** What it is, as its row names it (its members' or tables' names are the view's to give). */
  subject: string
  owner?: string | undefined
  status: string
  /** How many entries pass it; none for what no entry reaches (a table, a cycle, a dependency). */
  reach?: number | undefined
  /** How many nodes a cycle or dependency joins. */
  span?: number | undefined
  /** The analysis finding it opens, for a cycle or a dependency. */
  finding?: string | undefined
}

/** The kinds in the order a reviewer looks at them. */
const kindOrder: readonly QueueItem['kind'][] = ['route', 'api', 'table', 'cycle', 'dependency']

/** An item's key, the same in every render of the queue: what the reader opened is remembered by it. */
export const queueKey = (item: QueueItem): string => `${item.kind}-${item.subject}`

/** The changes a reviewer looks at first: the first `limit`, how many there are in all, and the first left out. */
export interface ReviewQueue {
  items: QueueItem[]
  /** Every item in its order: what n and p step through, the first `limit` the summary shows at first. */
  all: QueueItem[]
  total: number
  rest?: QueueItem | undefined
}

/** The changes a reviewer looks at first, the first `limit` of them, and how many there are in all. */
export function reviewQueue(input: {analysis: Analysis; entries: readonly Entry[]; reach: Reach}, limit: number): ReviewQueue {
  const {analysis, entries, reach} = input
  const routes: QueueItem[] = entries
    .filter(entry => entry.kind === 'http' && (entry.status === 'removed' || entry.replaces !== undefined))
    // A route is an entry itself: its reach is the other entries whose flow requests it (a page's call).
    .map(entry => ({
      kind: 'route',
      subject: entry.id,
      owner: entry.owner,
      status: entry.replaces ? 'modified' : 'removed',
      reach: Math.max(0, (reach.members.get(entry.id) ?? 1) - 1),
    }))
  const routeIds = new Set(routes.map(each => each.subject))
  const api: QueueItem[] = (analysis.change?.api ?? [])
    .filter(change => change.ui !== true && !(change.member !== undefined && routeIds.has(change.member)))
    .map(change => ({
      kind: 'api',
      subject: change.member ?? change.owner,
      owner: change.owner,
      status: change.status,
      reach: reach.members.get(change.member ?? '') ?? 0,
    }))
  const tables: QueueItem[] = (analysis.change?.schema ?? []).map(table => ({kind: 'table', subject: table.table, status: table.status}))
  const cycles: QueueItem[] = (analysis.cycleChanges ?? [])
    .filter(change => change.status === 'added' && change.level !== 'entity')
    .map(change => ({
      kind: 'cycle',
      subject: change.cycle.path[0] ?? '',
      status: 'added',
      span: change.cycle.members.length,
      finding: cycleId(change.level, change.cycle),
    }))
  const dependencies: QueueItem[] = (analysis.newDependencies ?? []).map(link => ({
    kind: 'dependency',
    subject: `${link.from}\t${link.to}`,
    status: 'added',
    finding: 'links',
  }))
  const byReach = (a: QueueItem, b: QueueItem) => (b.reach ?? b.span ?? 0) - (a.reach ?? a.span ?? 0)
  const all = [routes, api, tables, cycles, dependencies].flatMap(kind => kind.toSorted(byReach))
  const ordered = all.toSorted((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind))
  return {items: ordered.slice(0, limit), all: ordered, total: all.length, rest: ordered[limit]}
}
