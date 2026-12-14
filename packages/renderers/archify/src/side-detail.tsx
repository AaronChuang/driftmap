// The picked type's or table's details beside the diagram, with links to the other diagrams that show it.
import type {Scope} from './architecture.js'
import {useMemo} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {entriesWriting} from './dataflow.js'
import {TableDetail, TypeDetail, type DetailLinks} from './detail.js'
import {projectLabel, relativeNamespace} from './architecture-scope.js'
import type {Type} from './model.js'
import {entriesThrough} from './sequence.js'
import type {Models} from './view-models.js'
import {following, showingClass, showingEntry, showingTable, type Change, type ViewState} from './view-state.js'

/** What the shown diagrams centre on, which a link to the same place leaves out. */
export interface Shown {
  /** The class diagram's focus, the sequence diagram's entry and the ERD's table. */
  focus: string | null
  entry: string | null
  table: string | null
  /** The architecture's project or namespace picked, if any. */
  component?: Scope | undefined
}

/** Where a type is: its namespace relative to its project, then the project; whole, its namespace and project file. */
function placeOf({structure}: Models, type: Type): {short: string; whole: string} | undefined {
  const info = structure.types.get(type.id)
  if (!info) return undefined
  return {
    short: `${relativeNamespace(info.project, info.namespace)} · ${projectLabel(info.project)}`,
    whole: `${info.namespace} · ${info.project}`,
  }
}

/** The links from a type's details to the diagrams that show it, each absent where it would show the same place. */
function typeLinks(type: Type, {models, state, shown, go}: DetailContext): DetailLinks {
  const {flows, database, structure} = models
  const place = structure.types.get(type.id)
  const atPlace =
    place && state.tab === 'architecture' && state.scope.level === 'namespace'
      ? state.scope.project === place.project && state.scope.namespace === place.namespace
      : false
  return {
    focus: state.tab === 'class' && shown.focus === type.id ? undefined : () => go(showingClass(type.id)),
    place:
      place && !atPlace
        ? () => go(following({scope: {level: 'namespace', project: place.project, namespace: place.namespace}}))
        : undefined,
    entry: id => go(showingEntry('sequence', id)),
    sequence: member =>
      (flows.steps.has(member) || flows.dispatches.has(member)) && !(state.tab === 'sequence' && shown.entry === member)
        ? () => go(showingEntry('sequence', member))
        : undefined,
    tables: [...(database.tablesOfType.get(type.id) ?? [])].flatMap(id => {
      const table = database.tables.get(id)
      return table && !(state.tab === 'erd' && shown.table === id) ? [{id, label: table.label, open: () => go(showingTable(id))}] : []
    }),
  }
}

interface DetailContext {
  models: Models
  comparing: boolean
  state: ViewState
  shown: Shown
  go: (change: Change) => void
}

/** The details of the picked type or table; none when nothing is picked. */
export function SideDetail({
  models,
  comparing,
  state,
  shown,
  go,
  requestSource,
}: DetailContext & {requestSource: RendererProps<typeof accepts>['requestSource']}) {
  const {code, flows, database, movements, labelOf} = models
  const writersOf = useMemo(() => {
    const byId = new Map(flows.entries.map(each => [each.id, each]))
    return (column: string) => entriesWriting(flows, database, movements, column).flatMap(id => byId.get(id) ?? [])
  }, [flows, database, movements])
  const picked = state.picked
  const type = picked ? code.types.get(picked) : undefined
  const table = picked ? database.tables.get(picked) : undefined
  // Which entries pass through each type, worked out once a type is picked.
  const picksType = type !== undefined
  const through = useMemo(() => (picksType ? entriesThrough(flows) : undefined), [flows, picksType])
  if (type) {
    return (
      <TypeDetail
        type={type}
        comparing={comparing}
        place={placeOf(models, type)}
        entries={through?.get(type.id) ?? []}
        member={state.pickedMember}
        onMember={member => go(() => ({pickedMember: member}))}
        links={typeLinks(type, {models, comparing, state, shown, go})}
        requestSource={requestSource}
      />
    )
  }
  if (!table) return null
  return (
    <TableDetail
      table={table}
      comparing={comparing}
      foreignKeys={new Set(database.relations.filter(relation => relation.from === table.id).flatMap(relation => relation.columns))}
      types={[...(database.typesOfTable.get(table.id) ?? [])].flatMap(id => {
        const each = code.types.get(id)
        return each ? [{id, label: each.label, open: () => go(showingClass(id))}] : []
      })}
      focus={state.tab === 'erd' && shown.table === table.id ? undefined : () => go(showingTable(table.id))}
      column={state.pickedColumn}
      onColumn={column => go(() => ({pickedColumn: column}))}
      writers={writersOf}
      properties={id => {
        const owner = flows.owner.get(id)
        return [owner ? labelOf.get(owner) : undefined, labelOf.get(id) ?? id].filter(Boolean).join('.')
      }}
      openFlow={id => go(showingEntry('dataflow', id))}
      writersOfTable={() => go(() => ({tab: 'sequence', entries: {scope: 'all', query: ''}, writesTo: table.id, entryChosen: null}))}
    />
  )
}
