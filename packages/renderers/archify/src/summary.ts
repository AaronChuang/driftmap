import type {ArchitectureModel} from './architecture.js'
import type {DatabaseModel} from './database.js'
import type {Model} from './model.js'
import {byImpact, impactsOf, type Impact} from './entry-changes.js'
import {screensOf, type Screen} from './screens.js'
import type {Entry, SequenceModel} from './sequence.js'

/** How many of one kind of thing a comparison added, modified and removed, out of how many in either version. */
export interface Tally {
  added: number
  modified: number
  removed: number
  total: number
}

/** How many projects or namespaces hold a change, out of how many there are. */
export interface Touched {
  changed: number
  total: number
}

/** An entry whose flow reaches a change, and whether the entry itself is new or gone. */
export interface AffectedEntry {
  entry: Entry
  status: string
  /** Its place in a review: what changed directly, how many changes its flow passes. */
  impact?: Impact | undefined
}

/** What a comparison changed, layer by layer, and the entries whose flow reaches a change. */
export interface ChangeSummary {
  projects: Touched
  namespaces: Touched
  types: Tally
  members: Tally
  /** Absent when the model has no tables. */
  tables?: Tally | undefined
  columns?: Tally | undefined
  /** The affected entries, by kind, each in the model's order. */
  entries: Record<Entry['kind'], AffectedEntry[]>
  /** Every entry, affected or not. */
  totalEntries: number
  /** The pages the affected UI entries are on, with their components and controls. */
  screens: Screen[]
}

const empty = (): Tally => ({added: 0, modified: 0, removed: 0, total: 0})

/** Counts `status` into `tally`; a thing whose own status is unchanged but holds a change counts as modified. */
function count(tally: Tally, status: string, holdsChange = false) {
  tally.total++
  if (status === 'added') tally.added++
  else if (status === 'removed') tally.removed++
  else if (status !== 'unchanged' || holdsChange) tally.modified++
}

/** The projects or namespaces of `keys`, and how many of them hold a changed type. */
function touched(types: ArchitectureModel['types'], key: (info: {project: string; namespace: string}) => string): Touched {
  const changed = new Map<string, boolean>()
  for (const info of types.values()) {
    const at = key(info)
    changed.set(at, (changed.get(at) ?? false) || info.changed)
  }
  return {changed: [...changed.values()].filter(Boolean).length, total: changed.size}
}

/** The summary of a comparison from the models the diagrams draw. */
export function summarize(code: Model, structure: ArchitectureModel, database: DatabaseModel, flows: SequenceModel): ChangeSummary {
  const types = empty()
  const members = empty()
  for (const type of code.types.values()) {
    count(types, type.status, type.changed)
    for (const member of type.members) count(members, member.status)
  }
  let tables: Tally | undefined
  let columns: Tally | undefined
  if (database.tables.size) {
    tables = empty()
    columns = empty()
    for (const table of database.tables.values()) {
      count(tables, table.status, table.changed)
      for (const column of table.columns) count(columns, column.status)
    }
  }
  const entries: ChangeSummary['entries'] = {http: [], grpc: [], background: [], ui: []}
  // The riskiest first: removed, re-signed, added, changed directly, then those only passing through a change.
  const impacts = impactsOf(code, flows, flows.entries)
  for (const entry of flows.entries.filter(each => each.changed).toSorted(byImpact(impacts))) {
    const status = entry.replaces ? 'modified' : (flows.byId.get(entry.id)?.status ?? 'unchanged')
    entries[entry.kind].push({entry, status, impact: impacts.get(entry.id)})
  }
  return {
    projects: touched(structure.types, info => info.project),
    namespaces: touched(structure.types, info => `${info.project}\u0000${info.namespace}`),
    types,
    members,
    tables,
    columns,
    entries,
    totalEntries: flows.entries.length,
    screens: screensOf(entries.ui, code, flows),
  }
}

/** Whether the summary holds any change at all. */
export function anyChange(summary: ChangeSummary): boolean {
  const changed = (tally: Tally | undefined) => Boolean(tally && tally.added + tally.modified + tally.removed)
  return (
    [summary.types, summary.members, summary.tables, summary.columns].some(changed) ||
    Object.values(summary.entries).some(list => list.length > 0)
  )
}
