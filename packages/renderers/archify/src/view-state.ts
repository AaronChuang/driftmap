// What the view shows and where the reader has been: the scope every diagram looks at, the diagram, what each diagram
// centres on, the lists' filters and the type or table picked. A change that moves to another place leaves a step that
// going back returns to; going back leaves one that going forward returns to.
import type {Drill, Scope} from './architecture.js'
import {historyLimit} from './constants.js'

export type Tab = 'summary' | 'class' | 'sequence' | 'architecture' | 'erd' | 'dataflow' | 'slices' | 'analysis'

/** A list's filter: the changed items or all of them in a comparison, and the words searched for. */
export interface ListFilter {
  scope: 'changed' | 'all'
  query: string
}

/** A place the reader has been: the diagram, what each diagram centred on, and the type or table picked. */
export interface Place {
  tab: Tab
  chosen: string | null
  entryChosen: string | null
  scope: Scope
  tableChosen: string | null | undefined
  picked: string | null
}

export interface ViewState {
  tab: Tab
  /** The type or table picked in any diagram or list, shown beside the diagram and selected in every diagram that draws it. */
  picked: string | null
  pickedMember: string | null
  pickedColumn: string | null
  /** A type the reader is looking for in the diagram, framed where it is drawn without picking it. */
  marked: string | null
  /** Class diagram: the focus chosen, and what it shows. */
  chosen: string | null
  allMembers: boolean
  dimUnused: boolean
  onlyUnused: boolean
  types: ListFilter
  /** Sequence and data-flow diagrams: the entry chosen, the participants drawn, and the table the entries write. */
  entryChosen: string | null
  entries: ListFilter
  /** The reader's choice of participants to draw, by participant, over the default (`showsActors`). */
  overrides: ReadonlyMap<string, boolean>
  writesTo: string | null
  /** The projects, a project or a namespace: what every diagram and list looks at, and the architecture drills into. */
  scope: Scope
  /** Whether the lists hold every project's types, entries and tables rather than the scope's. */
  everywhere: boolean
  children: ListFilter
  /** ERD: the table it centres on, or every table (null); undefined until chosen. */
  tableChosen: string | null | undefined
  tables: ListFilter
  /** The places before this one, the last most recent. */
  history: readonly Place[]
  /** The places gone back from, the last the nearest. */
  future: readonly Place[]
}

/** A change to the view, from the state it changes. */
export type Change = (state: ViewState) => Partial<ViewState>

export type ViewAction = {type: 'change'; change: Change} | {type: 'back'} | {type: 'forward'}

const unfiltered: ListFilter = {scope: 'changed', query: ''}

/** A comparison opens on its summary; anything else on the architecture. */
export function initialView(comparing: boolean): ViewState {
  return {
    tab: comparing ? 'summary' : 'architecture',
    picked: null,
    pickedMember: null,
    pickedColumn: null,
    marked: null,
    chosen: null,
    allMembers: false,
    dimUnused: true,
    onlyUnused: false,
    types: unfiltered,
    entryChosen: null,
    entries: unfiltered,
    overrides: new Map(),
    writesTo: null,
    scope: {level: 'projects'},
    everywhere: false,
    children: unfiltered,
    tableChosen: undefined,
    tables: unfiltered,
    history: [],
    future: [],
  }
}

export const placeOf = (state: ViewState): Place => ({
  tab: state.tab,
  chosen: state.chosen,
  entryChosen: state.entryChosen,
  scope: state.scope,
  tableChosen: state.tableChosen,
  picked: state.picked,
})

/** What a place centres on: the class diagram's focus, the entry or the table; the architecture, on its scope alone. */
function centreOf(place: Place): unknown {
  if (place.tab === 'class') return place.chosen
  if (place.tab === 'sequence' || place.tab === 'dataflow') return place.entryChosen
  if (place.tab === 'erd') return place.tableChosen
  return null
}

/** What tells two places apart: the scope, the diagram and what it centres on. */
export function keyOf(place: Place): string {
  const centre = centreOf(place)
  // An ERD that has centred on nothing yet (`undefined`, its default) differs from the overview chosen (`null`).
  return JSON.stringify([place.tab, centre === undefined ? 'default' : centre, place.scope])
}

/** Applies a change, leaving a step back when it moves to another place; or goes back or forward a step. */
export function viewReducer(state: ViewState, action: ViewAction): ViewState {
  if (action.type === 'back') return back(state)
  if (action.type === 'forward') return forward(state)
  const next = {...state, ...action.change(state)}
  const before = placeOf(state)
  if (keyOf(before) === keyOf(placeOf(next))) return next
  return {...next, history: [...state.history.slice(-(historyLimit - 1)), before], future: []}
}

/** `state` at `place`, its member and column picks cleared. */
function at(state: ViewState, place: Place): ViewState {
  return {...state, ...place, allMembers: false, pickedMember: null, pickedColumn: null}
}

function back(state: ViewState): ViewState {
  const previous = state.history.at(-1)
  if (!previous) return state
  return {...at(state, previous), history: state.history.slice(0, -1), future: [...state.future, placeOf(state)]}
}

function forward(state: ViewState): ViewState {
  const next = state.future.at(-1)
  if (!next) return state
  return {...at(state, next), future: state.future.slice(0, -1), history: [...state.history, placeOf(state)]}
}

/** Picks a type or table, or clears the pick; its member and column go with it. */
export const picking =
  (picked: string | null): Change =>
  state =>
    picked === state.picked ? {marked: null} : {picked, pickedMember: null, pickedColumn: null, marked: null}

/** Focuses the class diagram on a type and picks it. */
export const choosing =
  (id: string): Change =>
  state => ({chosen: id, allMembers: false, ...picking(id)(state)})

export const showingClass =
  (id: string): Change =>
  state => ({tab: 'class', ...choosing(id)(state)})

export const showingTable =
  (id: string | null): Change =>
  () => ({tab: 'erd', tableChosen: id})

export const showingEntry =
  (tab: 'sequence' | 'dataflow', id: string | null): Change =>
  () => ({tab, entryChosen: id})

/** Looks at another scope, in whatever diagram shows. */
export const scoping =
  (scope: Scope): Change =>
  state => ({scope, children: {...state.children, query: ''}})

/** Follows a drill from the architecture: deeper into it, or to a type's class diagram. */
export const following =
  (drill: Drill): Change =>
  state =>
    'type' in drill ? showingClass(drill.type)(state) : {tab: 'architecture', scope: drill.scope, children: {...state.children, query: ''}}

export type FilterName = 'types' | 'entries' | 'children' | 'tables'

/** Changes one list's filter. */
export function filtering(list: FilterName, change: Partial<ListFilter>): Change {
  return state => {
    const filters: Pick<ViewState, FilterName> = {
      types: state.types,
      entries: state.entries,
      children: state.children,
      tables: state.tables,
    }
    filters[list] = {...state[list], ...change}
    return filters
  }
}

/** The summary when a comparison starts; the architecture when it ends on the summary. */
export function comparingChange(comparing: boolean): Change {
  return state => {
    if (comparing) return {tab: 'summary'}
    return state.tab === 'summary' ? {tab: 'architecture'} : {}
  }
}

/** The items of `items` a list shows: changed ones unless all are asked for, matching the words searched for. */
export function filtered<T>(
  items: readonly T[],
  filter: ListFilter,
  {changed, text, anyChanged}: {changed: (item: T) => boolean; text: (item: T) => string; anyChanged: boolean},
): T[] {
  const words = filter.query.trim().toLowerCase()
  return items.filter(
    item => (!anyChanged || filter.scope === 'all' || changed(item)) && (!words || text(item).toLowerCase().includes(words)),
  )
}
