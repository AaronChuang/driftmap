// The sequence diagram's tab: the entries to start from, narrowed to those writing a table, and the flow from one.
import {useMemo, type ReactNode} from 'react'
import {renderSequenceDiagram} from './archify/render.js'
import {entriesWritingTable} from './dataflow.js'
import {Legend, sequenceLines} from './legend.js'
import {byImpact, impactsOf, type Impact} from './entry-changes.js'
import {EntryNav} from './entries-tree.js'
import {WritesFilter} from './list-heading.js'
import {Name} from './name.js'
import type {Inside} from './scope.js'
import {DiagramPane} from './pane.js'
import {ParticipantFilter} from './participant-filter.js'
import {namespaceKey} from './analysis-links.js'
import {relativeNamespace} from './architecture-scope.js'
import {alwaysDrawn, callsNothing, reached, sequenceDiagram, showsActors, type Entry, type Reached, type Role} from './sequence.js'
import type {Models} from './view-models.js'
import {Notes, type PaneCommon} from './view-shared.js'
import {filtered, showingClass, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useSequenceTab(
  {flows, database, movements, labelOf, code, structure}: Models,
  comparing: boolean,
  state: ViewState,
  inside: Inside,
) {
  const scoped = useMemo(() => flows.entries.filter(entry => inside(entry.owner)), [flows, inside])
  const changed = comparing ? scoped.filter(entry => entry.changed).length : 0
  // In a comparison, each changed entry's place in a review: what changed directly and what its flow passes.
  const impacts = useMemo(() => (comparing ? impactsOf(code, flows, scoped) : new Map<string, Impact>()), [comparing, code, flows, scoped])
  const direct = useMemo(() => [...impacts.values()].filter(each => each.direct).length, [impacts])
  const {writesTo} = state
  const tableWriters = useMemo(
    () => (writesTo && database.tables.has(writesTo) ? new Set(entriesWritingTable(flows, database, movements, writesTo)) : undefined),
    [writesTo, flows, database, movements],
  )
  const tablesByName = useMemo(
    () => [...database.tables.values()].toSorted((a, b) => a.label.localeCompare(b.label) || a.context.localeCompare(b.context)),
    [database],
  )
  const listed = useMemo(
    () =>
      filtered(
        scoped.filter(entry => !tableWriters || tableWriters.has(entry.id)),
        state.entries,
        {
          changed: entry => entry.changed,
          text: entry => `${entry.ownerLabel}.${entry.label} ${entry.detail ?? ''}`,
          anyChanged: changed > 0,
        },
      ),
    [scoped, tableWriters, state.entries, changed],
  )
  // The entries passing through one namespace, when the list is narrowed to them (from the analysis's reach).
  const {entriesThrough} = state
  const through = useMemo(
    () => (entriesThrough === null ? undefined : passingThrough(flows, structure.types, scoped, entriesThrough)),
    [entriesThrough, flows, structure, scoped],
  )
  // A review reads the riskiest first, and may leave out what only passes through a change.
  const reviewed = useMemo(() => {
    const narrowed = through ? listed.filter(entry => through.has(entry.id)) : listed
    if (!comparing) return narrowed
    const kept = state.entriesDirect ? narrowed.filter(entry => impacts.get(entry.id)?.direct === true) : narrowed
    return kept.toSorted(byImpact(impacts))
  }, [comparing, listed, through, state.entriesDirect, impacts])
  // An entry or method the scope has moved away from gives way to the scope's first entry.
  const chosen = state.entryChosen !== null && flows.byId.has(state.entryChosen) && inside(flows.owner.get(state.entryChosen) ?? '')
  const entry = (chosen ? state.entryChosen : reviewed[0]?.id) ?? null
  // A method the reader started the sequence diagram from rather than an entry, named by its type.
  const startedFrom =
    entry && !flows.entries.some(each => each.id === entry)
      ? {
          name: `${labelOf.get(flows.owner.get(entry) ?? '') ?? ''}.${labelOf.get(entry) ?? entry}`,
          changed: flows.byId.get(entry)?.status !== 'unchanged',
        }
      : undefined
  const quiet = useMemo(() => new Set(scoped.filter(each => callsNothing(flows, each.id)).map(each => each.id)), [flows, scoped])
  const {tab, overrides} = state
  const drawn = useMemo(() => {
    if (tab !== 'sequence' || !entry) return undefined
    const shows = (key: string, role: Role) => overrides.get(key) ?? showsActors(key, role)
    const made = sequenceDiagram(flows, entry, {comparing, shows})
    if (made === undefined || made.diagram.messages.length === 0) return made
    return {...made, rendered: renderSequenceDiagram(made.diagram)}
  }, [tab, flows, entry, comparing, overrides])
  return {
    scoped,
    any: flows.entries.length > 0,
    changed,
    tableWriters,
    tablesByName,
    listed: reviewed,
    entry,
    startedFrom,
    drawn,
    impacts,
    direct,
    quiet,
  }
}

export type SequenceTab = ReturnType<typeof useSequenceTab>

/** The entries whose flow, as deep as a sequence follows it, passes a type in the namespace keyed `key`. */
function passingThrough(flows: Models['flows'], places: Models['structure']['types'], entries: readonly Entry[], key: string): Set<string> {
  const inside = (type: string) => {
    const place = places.get(type)
    return place !== undefined && namespaceKey(place.project, place.namespace) === key
  }
  return new Set(entries.filter(entry => [...reached(flows, entry.id).types].some(inside)).map(entry => entry.id))
}

/** A namespace key as the filter names it: its namespace relative to its project. */
function namespaceLabel(key: string): string {
  const [project = '', namespace = ''] = key.split('\n')
  return relativeNamespace(project, namespace) || namespace
}

/** The table filter for the entry lists, where the model has tables. */
export function writesFilter(tab: SequenceTab, state: ViewState, hasTables: boolean, go: (change: Change) => void) {
  if (!hasTables) return null
  return (
    <WritesFilter
      tables={tab.tablesByName}
      table={tab.tableWriters ? state.writesTo : null}
      setTable={table => go(() => ({writesTo: table}))}
      count={tab.tableWriters?.size}
    />
  )
}

/** What an entry list says when it lists nothing: no entry writes the table, none matches, or there are none. */
export function noEntries(any: boolean, tableWriters: ReadonlySet<string> | undefined, none: string): string {
  if (!any) return none
  if (tableWriters?.size === 0) return t('沒有入口的流程寫入這張表。', "No entry's flow writes this table.")
  return t('沒有符合的入口。', 'No entries match.')
}

/** Why an entry list is empty when nothing narrows it: the scope has no entries, or the extraction has none. */
export function noneWords(any: boolean): string {
  if (any) return t('這個範圍沒有入口，可以到上一層查看。', 'This scope has no entries; look a level up.')
  return t('這份抽取結果沒有入口：入口來自合併的 feature model。', 'This extraction has no entries: they come from a merged feature model.')
}

/** The entries to draw the sequence from, and the method it was started from instead of one. */
export function EntryList({
  tab,
  comparing,
  state,
  go,
  filter,
}: {
  tab: SequenceTab
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
  filter: ReactNode
}) {
  const startedFrom = tab.startedFrom ? (
    <div className="ad-started">
      <p className="ad-detail-sub">{t('從這個方法開始', 'Started from this method')}</p>
      <button
        type="button"
        className="ad-type"
        aria-pressed="true"
        data-change={comparing && tab.startedFrom.changed ? 'modified' : undefined}
      >
        <span className="ad-type-name" title={tab.startedFrom.name}>
          <Name text={tab.startedFrom.name} />
        </span>
      </button>
      <button type="button" className="ad-inline" onClick={() => go(() => ({entryChosen: null}))}>
        {t('回到入口清單', 'Back to the entries')}
      </button>
    </div>
  ) : null
  return (
    <EntryNav
      entries={tab.listed}
      scoped={tab.scoped.length}
      changed={tab.changed}
      chosen={tab.entry}
      comparing={comparing}
      state={state}
      go={go}
      // The entry the three views share: choosing one keeps the view shown.
      choose={id => go(() => ({entryChosen: id}))}
      filter={
        <>
          {filter}
          {state.entriesThrough === null ? null : (
            <button type="button" className="ad-unused-filter" aria-pressed="true" onClick={() => go(() => ({entriesThrough: null}))}>
              {t(
                `只看經過 ${namespaceLabel(state.entriesThrough)} 的入口 ✕`,
                `Only entries through ${namespaceLabel(state.entriesThrough)} ✕`,
              )}
            </button>
          )}
        </>
      }
      impacts={tab.impacts}
      direct={tab.direct}
      startedFrom={startedFrom}
      quiet={tab.quiet}
      none={noEntries(tab.scoped.length > 0, tab.tableWriters, noneWords(tab.any))}
    />
  )
}

/** Shows every participant `drawn` reaches. */
const showingAll =
  (drawn: readonly Reached[]): Change =>
  state => ({overrides: new Map([...state.overrides, ...drawn.map(each => [each.key, true] as const)])})

/** The flow from the entry, or why nothing from it is drawn. */
export function SequencePane({
  tab,
  state,
  go,
  comparing,
  cards,
}: {tab: SequenceTab; state: ViewState; go: (change: Change) => void} & PaneCommon) {
  const drawn = tab.drawn
  if (!drawn) return null
  if (!('rendered' in drawn)) {
    const hidden = drawn.reached.filter(each => !each.shown).length
    return (
      <p className="ad-none">
        {t('從這裡出發沒有呼叫其他型別、外部服務或資料庫。', 'Nothing from here calls another type, an outside service or the database.')}
        {hidden ? (
          <button type="button" className="ad-inline" onClick={() => go(showingAll(drawn.reached))}>
            {t('顯示隱藏的參與者', 'Show hidden participants')} ({hidden})
          </button>
        ) : null}
      </p>
    )
  }
  return (
    <DiagramPane
      // A flow is read down its messages: fitted to its width at a readable scale, it scrolls rather than shrinks.
      fit="width"
      rendered={drawn.rendered}
      edges={drawn.diagram.messages}
      select={cards.select(drawn.typeOf)}
      mark={cards.mark(drawn.typeOf)}
      onPick={cards.pick(drawn.typeOf)}
      nameOf={cards.names(drawn.typeOf)}
      controls={
        <>
          {drawn.reached.length ? (
            <ParticipantFilter
              reached={drawn.reached}
              always={alwaysDrawn(drawn)}
              overrides={state.overrides}
              setOverrides={overrides => go(() => ({overrides}))}
            />
          ) : null}
          <Notes
            texts={[
              drawn.truncated
                ? t(`只畫出前 ${drawn.diagram.messages.length} 則呼叫`, `Only the first ${drawn.diagram.messages.length} calls are drawn`)
                : '',
            ]}
          />
        </>
      }
      hint={t('點參與者可以看它的呼叫，或到類別圖查看', 'Click a participant to see its calls, or view it in the class diagram')}
      legend={
        <Legend
          lines={sequenceLines}
          kinds={new Set(drawn.diagram.messages.map(each => each.variant ?? 'default'))}
          comparing={comparing}
        />
      }
      actions={card => {
        const type = drawn.typeOf.get(card)
        return type ? (
          <button type="button" onClick={() => go(showingClass(type))}>
            {t('在類別圖查看', 'View in the class diagram')}
          </button>
        ) : null
      }}
    />
  )
}
