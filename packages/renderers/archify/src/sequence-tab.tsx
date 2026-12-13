// The sequence diagram's tab: the entries to start from, narrowed to those writing a table, and the flow from one.
import {useMemo, type ReactNode} from 'react'
import {renderSequenceDiagram} from './archify/render.js'
import {entriesWritingTable} from './dataflow.js'
import {Legend, sequenceLines} from './legend.js'
import {ListHeading, WritesFilter} from './list-heading.js'
import {Name} from './name.js'
import type {Inside} from './scope.js'
import {DiagramPane} from './pane.js'
import {ParticipantFilter} from './participant-filter.js'
import {sequenceDiagram, showsActors, type Reached, type Role} from './sequence.js'
import type {Models} from './view-models.js'
import {EntryRow, Notes, type PaneCommon} from './view-shared.js'
import {filtered, filtering, showingClass, showingEntry, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useSequenceTab({flows, database, movements, labelOf}: Models, comparing: boolean, state: ViewState, inside: Inside) {
  const scoped = useMemo(() => flows.entries.filter(entry => inside(entry.owner)), [flows, inside])
  const changed = comparing ? scoped.filter(entry => entry.changed).length : 0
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
  // An entry or method the scope has moved away from gives way to the scope's first entry.
  const chosen = state.entryChosen !== null && flows.byId.has(state.entryChosen) && inside(flows.owner.get(state.entryChosen) ?? '')
  const entry = (chosen ? state.entryChosen : listed[0]?.id) ?? null
  // A method the reader started the sequence diagram from rather than an entry, named by its type.
  const startedFrom =
    entry && !flows.entries.some(each => each.id === entry)
      ? {
          name: `${labelOf.get(flows.owner.get(entry) ?? '') ?? ''}.${labelOf.get(entry) ?? entry}`,
          changed: flows.byId.get(entry)?.status !== 'unchanged',
        }
      : undefined
  const {tab, overrides} = state
  const drawn = useMemo(() => {
    if (tab !== 'sequence' || !entry) return undefined
    const shows = (key: string, role: Role) => overrides.get(key) ?? showsActors(key, role)
    const made = sequenceDiagram(flows, entry, {comparing, shows})
    if (made === undefined || made.diagram.messages.length === 0) return made
    return {...made, rendered: renderSequenceDiagram(made.diagram)}
  }, [tab, flows, entry, comparing, overrides])
  return {scoped, any: flows.entries.length > 0, changed, tableWriters, tablesByName, listed, entry, startedFrom, drawn}
}

export type SequenceTab = ReturnType<typeof useSequenceTab>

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
  return (
    <nav className="ad-types" aria-label={t('入口', 'Entries')}>
      <ListHeading
        comparing={comparing}
        changed={tab.changed}
        total={tab.scoped.length}
        noun={t('入口', 'entries')}
        scope={state.entries.scope}
        setScope={scope => go(filtering('entries', {scope}))}
        query={state.entries.query}
        setQuery={query => go(filtering('entries', {query}))}
      >
        {filter}
      </ListHeading>
      {tab.startedFrom ? (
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
      ) : null}
      {tab.listed.length ? (
        <ul>
          {tab.listed.map(each => (
            <EntryRow key={each.id} entry={each} chosen={each.id === tab.entry} onChoose={id => go(showingEntry('sequence', id))} />
          ))}
        </ul>
      ) : (
        <p className="ad-none">{noEntries(tab.scoped.length > 0, tab.tableWriters, noneWords(tab.any))}</p>
      )}
    </nav>
  )
}

/** Shows every participant `reached` draws. */
const showingAll =
  (reached: readonly Reached[]): Change =>
  state => ({overrides: new Map([...state.overrides, ...reached.map(each => [each.key, true] as const)])})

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
      rendered={drawn.rendered}
      edges={drawn.diagram.messages}
      select={cards.select(drawn.typeOf)}
      mark={cards.mark(drawn.typeOf)}
      onPick={cards.pick(drawn.typeOf)}
      nameOf={cards.names(drawn.typeOf)}
      controls={
        <>
          {drawn.reached.length ? (
            <ParticipantFilter reached={drawn.reached} overrides={state.overrides} setOverrides={overrides => go(() => ({overrides}))} />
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
