// The overview ERD's order: tables a foreign key joins stand together, and the tables most others refer to stand apart.
import {erdHubReferrers} from './constants.js'
import type {DatabaseModel, Table} from './database-model.js'

/**
 * The tables at least `erdHubReferrers` other tables refer to, with how many: in an overview their lines would cross
 * most of the diagram, so their referrers' key columns name them instead.
 */
export function hubsOf(model: DatabaseModel): Map<string, number> {
  const referrers = new Map<string, Set<string>>()
  for (const relation of model.relations) {
    if (relation.from === relation.to) continue
    const set = referrers.get(relation.to) ?? new Set<string>()
    set.add(relation.from)
    referrers.set(relation.to, set)
  }
  return new Map([...referrers].filter(([, set]) => set.size >= erdHubReferrers).map(([id, set]) => [id, set.size]))
}

/** Each table's neighbours among `tables` through a foreign key either way, leaving out `hubs` and keys to itself. */
function neighboursOf(model: DatabaseModel, tables: readonly Table[], hubs: ReadonlyMap<string, number>): Map<string, Set<string>> {
  const neighbours = new Map(tables.filter(each => !hubs.has(each.id)).map(each => [each.id, new Set<string>()]))
  for (const {from, to} of model.relations) {
    const ends = [neighbours.get(from), neighbours.get(to)]
    if (from === to || ends.includes(undefined)) continue
    ends[0]?.add(to)
    ends[1]?.add(from)
  }
  return neighbours
}

/**
 * `tables` (one context's, in name order) as groups a foreign key joins, the largest first, each walked outward from
 * its most joined table; `hubs` stand apart, and tables joined to nothing come last as one group.
 */
export function groupsOf(model: DatabaseModel, tables: readonly Table[], hubs: ReadonlyMap<string, number>): Table[][] {
  const neighbours = neighboursOf(model, tables, hubs)
  const byId = new Map(tables.map(each => [each.id, each]))
  const degree = (id: string) => neighbours.get(id)?.size ?? 0
  const rank = (a: string, b: string) => degree(b) - degree(a) || (byId.get(a)?.label ?? a).localeCompare(byId.get(b)?.label ?? b)
  const seen = new Set<string>()
  const joined: Table[][] = []
  const alone: Table[] = []
  for (const start of [...neighbours.keys()].toSorted(rank)) {
    if (seen.has(start)) continue
    const group = walk(start, neighbours, seen, rank)
    const members = group.flatMap(id => byId.get(id) ?? [])
    if (members.length > 1) joined.push(members)
    else alone.push(...members)
  }
  return [...joined.toSorted((a, b) => b.length - a.length), ...(alone.length ? [alone] : [])]
}

/** The tables reached from `start`, breadth first, the most joined first at each step. */
function walk(
  start: string,
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
  seen: Set<string>,
  rank: (a: string, b: string) => number,
) {
  const order: string[] = []
  const queue = [start]
  seen.add(start)
  while (queue.length) {
    const id = queue.shift() ?? start
    order.push(id)
    for (const next of [...(neighbours.get(id) ?? [])].toSorted(rank)) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return order
}
