// What a comparison changed, as the analysis's change view reads it: how much (files, types and members), how far
// (the modules and projects it touched), what it reaches (the modules depending on those, directly or not), and the
// interfaces it changed (public members, tables and columns).
import {namespaceKey, type AnalysisSource} from './analysis-links.js'
import {dependentsOf, reversed} from './analysis-modules.js'
import type {Member, Type} from './model-types.js'
import {locatedOf} from './source.js'
import {isUiComponent} from './ui-component.js'

/** How many were added, modified and removed. */
export interface Counts {
  added: number
  modified: number
  removed: number
}

/** A module the change touched, and what it changed in it. */
export interface ModuleChange {
  key: string
  types: Counts
  members: Counts
}

/**
 * A public type the change added or removed (`member` none: its members come with it), or a public member of a type
 * both revisions have that it added, removed, or re-signed.
 */
export interface InterfaceChange {
  member?: string | undefined
  /** The member's name, which pairs a removed one with the added one replacing it. */
  label?: string | undefined
  owner: string
  status: 'added' | 'modified' | 'removed'
  /** Whether its type is a page's component or directive, whose members are the page's rather than an API. */
  ui?: boolean | undefined
  signature?: string | undefined
  before?: string | undefined
}

/** A table the change added, removed or changed, with the columns it changed. */
export interface SchemaChange {
  table: string
  label: string
  status: string
  columns: {label: string; status: string; type: string; before?: string | undefined}[]
}

export interface ChangeMetrics {
  /** The files declaring what changed. */
  files: number
  types: Counts
  members: Counts
  /** The modules it touched, the most changed first. */
  touched: ModuleChange[]
  /** The projects those are in. */
  projects: number
  /** The modules depending, directly or not, on a module it touched (those it touched left out). */
  impact: string[]
  api: InterfaceChange[]
  schema: SchemaChange[]
}

/** A table and its columns, as far as the change view reads them. */
export interface TableLike {
  id: string
  label: string
  status: string
  changed: boolean
  columns: readonly {label: string; status: string; type: string; previousType?: string | undefined}[]
}

const none = (): Counts => ({added: 0, modified: 0, removed: 0})

/** What happened to an item, or nothing for one the change left as it was. */
function statusOf(item: {status: string}, changed = false): keyof Counts | undefined {
  if (item.status === 'added' || item.status === 'removed' || item.status === 'modified') return item.status
  return changed ? 'modified' : undefined
}

const count = (counts: Counts, status: keyof Counts | undefined) => (status ? {...counts, [status]: counts[status] + 1} : counts)
const total = (counts: Counts) => counts.added + counts.modified + counts.removed

/** Whether a type or member is public, in the version it has or either. */
const isPublic = (item: Member | Type) => (item.data.accessibility ?? item.before?.data.accessibility) === 'Public'

/** A public type's addition or removal, the one change that stands for all its members'. */
const typeChange = (type: Type): InterfaceChange | undefined =>
  (type.status === 'added' || type.status === 'removed') && isPublic(type) ? {owner: type.id, status: type.status} : undefined

/** A public member's change, when its addition, removal or signature tells one. */
function interfaceChange(type: Type, member: Member): InterfaceChange | undefined {
  if (!isPublic(member)) return undefined
  const signature = typeof member.data.signature === 'string' ? member.data.signature : undefined
  const before = typeof member.before?.data.signature === 'string' ? member.before.data.signature : undefined
  if (member.status === 'added' || member.status === 'removed') {
    return {member: member.id, label: member.label, owner: type.id, status: member.status, signature}
  }
  return member.status === 'modified' && before !== signature
    ? {member: member.id, label: member.label, owner: type.id, status: 'modified', signature, before}
    : undefined
}

/**
 * The interface changes with each removed member that an added one of the same type and name replaces folded into it:
 * one member re-signed (the extractor gave the new signature a new ID), its signature before and after.
 */
export function pairInterface(changes: readonly InterfaceChange[]): InterfaceChange[] {
  const key = (change: InterfaceChange) => `${change.owner}\n${change.label ?? ''}`
  const named = (change: InterfaceChange) => change.member !== undefined && change.label !== undefined
  const removed = new Map(changes.filter(change => named(change) && change.status === 'removed').map(change => [key(change), change]))
  const added = new Set(changes.filter(change => named(change) && change.status === 'added').map(key))
  return changes.flatMap(change => {
    if (!named(change)) return [change]
    if (change.status === 'removed' && added.has(key(change))) return []
    const was = change.status === 'added' ? removed.get(key(change)) : undefined
    return was ? [{...change, status: 'modified' as const, before: was.signature}] : [change]
  })
}
/** The files declaring a type's or member's change, in its after and before. */
const filesOf = (item: {evidence?: unknown; before?: {evidence?: unknown} | undefined}) =>
  [locatedOf(item.evidence)?.path, locatedOf(item.before?.evidence)?.path].filter((path): path is string => path !== undefined)

/** The tables the change touched, each with the columns it changed. */
export function schemaChanges(tables: Iterable<TableLike>): SchemaChange[] {
  return [...tables]
    .filter(table => table.changed || table.status !== 'unchanged')
    .map(table => ({
      table: table.id,
      label: table.label,
      status: table.status === 'unchanged' ? 'modified' : table.status,
      columns: table.columns
        .filter(column => column.status !== 'unchanged')
        .map(column => ({label: column.label, status: column.status, type: column.type, before: column.previousType})),
    }))
}

/** What a comparison changed, read from its model and the dependencies between modules after it. */
export function changeOf(
  source: AnalysisSource,
  graph: ReadonlyMap<string, ReadonlySet<string>>,
  tables: Iterable<TableLike> = [],
): ChangeMetrics {
  const files = new Set<string>()
  const byModule = new Map<string, ModuleChange>()
  let types = none()
  let members = none()
  const api: InterfaceChange[] = []
  for (const type of source.code.types.values()) {
    if (!type.changed && type.status === 'unchanged') continue
    const place = source.places.get(type.id)
    const key = place ? namespaceKey(place.project, place.namespace) : undefined
    const module = key ? (byModule.get(key) ?? {key, types: none(), members: none()}) : undefined
    const status = statusOf(type, type.changed)
    types = count(types, status)
    if (module) module.types = count(module.types, status)
    if (type.status !== 'unchanged') for (const path of filesOf(type)) files.add(path)
    for (const member of type.members) {
      const changed = statusOf(member)
      if (!changed) continue
      members = count(members, changed)
      if (module) module.members = count(module.members, changed)
      for (const path of filesOf(member)) files.add(path)
      // A type added or removed is one interface change, told once below rather than member by member.
      const surface = type.status === 'added' || type.status === 'removed' ? undefined : interfaceChange(type, member)
      if (surface) api.push(surface)
    }
    const whole = typeChange(type)
    if (whole) api.push(whole)
    if (module && key) byModule.set(key, module)
  }
  const touched = [...byModule.values()].toSorted((a, b) => total(b.types) + total(b.members) - (total(a.types) + total(a.members)))
  const projects = new Set(touched.map(each => each.key.split('\n')[0]))
  return {
    files: files.size,
    types,
    members,
    touched,
    projects: projects.size,
    impact: [
      ...dependentsOf(
        reversed(graph),
        touched.map(each => each.key),
      ),
    ],
    // A page's component or directive is the page's, not an API: its changes are told apart.
    api: pairInterface(api).map(change => ({...change, ui: isUiComponent(source.code.types.get(change.owner))})),
    schema: schemaChanges(tables),
  }
}
