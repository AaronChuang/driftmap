// The scope every diagram looks at: which types, entries and tables it holds, how many of each, and the way to the
// scope of what a diagram is newly centred on when that lies outside it.
import {childrenOf, type ArchitectureModel, type Scope} from './architecture.js'
import type {DatabaseModel} from './database.js'
import type {Model} from './model.js'
import type {SequenceModel} from './sequence.js'
import type {Change, Tab, ViewState} from './view-state.js'

/** The models the scope reads: the view's own (`Models`), or those of them a test builds. */
interface Models {
  structure: ArchitectureModel
  flows: SequenceModel
  database: DatabaseModel
  code: Model
}

/** Whether a type, by its ID, is in the scope. */
export type Inside = (type: string) => boolean

/** The types of `scope`: every one at the projects, else those of its service, project or namespace. */
export function insideOf({structure}: Pick<Models, 'structure'>, scope: Scope): Inside {
  if (scope.level === 'projects') {
    const {service} = scope
    return service ? type => structure.types.get(type)?.service === service : () => true
  }
  return type => {
    const info = structure.types.get(type)
    if (info?.project !== scope.project) return false
    return scope.level === 'project' || info.namespace === scope.namespace
  }
}

/** The namespace that holds a type, as a scope. */
function scopeOfType({structure}: Pick<Models, 'structure'>, type: string): Scope | undefined {
  const info = structure.types.get(type)
  return info ? {level: 'namespace', project: info.project, namespace: info.namespace} : undefined
}

/** The type the class diagram centres on, or the type declaring the entry or method a flow starts from. */
function centreType({flows}: Pick<Models, 'flows'>, state: ViewState): string | undefined {
  if (state.tab === 'class') return state.chosen ?? undefined
  if ((state.tab === 'sequence' || state.tab === 'dataflow') && state.entryChosen) return flows.owner.get(state.entryChosen)
  return undefined
}

/**
 * `change`, and a move to the namespace of what it newly centres a diagram on when that lies outside the scope: a link
 * to a type's class diagram or to an entry's flow takes the reader to where it is. A diagram already centred stays as
 * the scope moves, and shows the first of the scope's own instead.
 */
export function keepingInScope(models: Pick<Models, 'structure' | 'flows'>, change: Change): Change {
  return state => {
    const changed = change(state)
    const next = {...state, ...changed}
    const type = centreType(models, next)
    const moved = next.tab === 'class' ? next.chosen !== state.chosen : next.entryChosen !== state.entryChosen
    if (!type || !moved || insideOf(models, next.scope)(type)) return changed
    const scope = scopeOfType(models, type)
    return scope ? {...changed, scope} : changed
  }
}

/** The tables mapped from the scope's types; every table at all the projects. */
export function tablesInside({database}: Pick<Models, 'database'>, scope: Scope, inside: Inside): ReadonlySet<string> | undefined {
  if (scope.level === 'projects' && !scope.service) return undefined
  const tables = new Set<string>()
  for (const [type, mapped] of database.tablesOfType) if (inside(type)) for (const table of mapped) tables.add(table)
  return tables
}

/** How many of what a diagram lists the scope holds, and in a comparison how many of them changed. */
export interface Count {
  total: number
  changed: number
}

/** Each diagram's count in the scope: its projects, namespaces or types; its types; its entries; its tables. */
export function scopeCounts(models: Models, scope: Scope, comparing: boolean): Partial<Record<Tab, Count>> {
  const inside = insideOf(models, scope)
  const count = <T>(items: Iterable<T>, keep: (item: T) => boolean, changed: (item: T) => boolean): Count => {
    const kept = [...items].filter(keep)
    return {total: kept.length, changed: comparing ? kept.filter(changed).length : 0}
  }
  const tables = tablesInside(models, scope, inside)
  const entries = count(
    models.flows.entries,
    entry => inside(entry.owner),
    entry => entry.changed,
  )
  return {
    architecture: count(
      childrenOf(models.structure, scope, comparing),
      () => true,
      child => child.changed,
    ),
    class: count(
      models.code.types.values(),
      type => inside(type.id),
      type => type.changed,
    ),
    sequence: entries,
    dataflow: entries,
    erd: count(
      models.database.tables.values(),
      table => !tables || tables.has(table.id),
      table => table.changed,
    ),
  }
}
