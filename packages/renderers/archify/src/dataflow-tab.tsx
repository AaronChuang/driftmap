// The data-flow diagram's tab: the entries whose flow writes data, and where one's data goes.
import {useMemo, type ReactNode} from 'react'
import {renderDataflowDiagram} from './archify/render.js'
import {dataflowDiagram, type DrawnDataflow} from './dataflow.js'
import {ListHeading} from './list-heading.js'
import {DiagramPane} from './pane.js'
import type {Inside} from './scope.js'
import {noEntries, type SequenceTab} from './sequence-tab.js'
import type {Models} from './view-models.js'
import {EntryRow, Notes, type PaneCommon} from './view-shared.js'
import {filtering, showingClass, showingEntry, showingTable, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useDataflowTab(
  {flows, database, movements, labelOf, code}: Models,
  comparing: boolean,
  state: ViewState,
  listed: SequenceTab['listed'],
  inside: Inside,
) {
  const {tab} = state
  // Every entry's, worked out when the tab first shows; the entry is the one the sequence diagram follows.
  const dataflows = useMemo(() => {
    if (tab !== 'dataflow') return undefined
    const label = (id: string) => labelOf.get(id) ?? id
    const status = (id: string) => code.types.get(id)?.status ?? 'unchanged'
    const made = new Map<string, DrawnDataflow>()
    for (const each of flows.entries) {
      const drawn = dataflowDiagram(flows, database, movements, label, status, each.id, {comparing})
      if (drawn) made.set(each.id, drawn)
    }
    return made
  }, [tab, flows, database, movements, labelOf, code, comparing])
  const entries = useMemo(() => listed.filter(each => dataflows?.has(each.id)), [listed, dataflows])
  // An entry the scope has moved away from gives way to the scope's first.
  const chosen =
    state.entryChosen !== null && dataflows?.has(state.entryChosen) === true && inside(flows.owner.get(state.entryChosen) ?? '')
  const entry = chosen ? state.entryChosen : (entries[0]?.id ?? null)
  const made = entry ? dataflows?.get(entry) : undefined
  const drawn = useMemo(() => (made ? renderDataflowDiagram(made.diagram) : undefined), [made])
  return {dataflows, entries, entry, made, drawn}
}

export type DataflowTab = ReturnType<typeof useDataflowTab>

/** The entries whose flow writes data. */
export function FlowList({
  tab,
  writers,
  comparing,
  state,
  go,
  filter,
}: {
  tab: DataflowTab
  /** Which entries write the table the list is narrowed to. */
  writers: ReadonlySet<string> | undefined
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
  filter: ReactNode
}) {
  const total = tab.dataflows?.size ?? 0
  return (
    <nav className="ad-types" aria-label={t('寫入資料的入口', 'Entries that write data')}>
      <ListHeading
        comparing={comparing}
        changed={comparing ? tab.entries.filter(each => each.changed).length : 0}
        total={total}
        noun={t('寫入資料的入口', 'entries that write data')}
        scope={state.entries.scope}
        setScope={scope => go(filtering('entries', {scope}))}
        query={state.entries.query}
        setQuery={query => go(filtering('entries', {query}))}
      >
        {filter}
      </ListHeading>
      {tab.entries.length ? (
        <ul>
          {tab.entries.map(each => (
            <EntryRow key={each.id} entry={each} chosen={each.id === tab.entry} onChoose={id => go(showingEntry('dataflow', id))} />
          ))}
        </ul>
      ) : (
        <p className="ad-none">
          {noEntries(total > 0, writers, t('沒有入口的流程把資料寫進資料表。', "No entry's flow writes data to a table."))}
        </p>
      )}
    </nav>
  )
}

/** Where the entry's data goes, or a prompt to choose one. */
export function DataflowPane({tab, models, go, cards}: {tab: DataflowTab; models: Models; go: (change: Change) => void} & PaneCommon) {
  const {made, drawn} = tab
  if (!made || !drawn) {
    return tab.dataflows ? (
      <p className="ad-none">
        {t('選一個入口，這裡會畫出它的資料寫到哪些欄位。', 'Choose an entry to draw which columns its data is written to.')}
      </p>
    ) : null
  }
  return (
    <DiagramPane
      rendered={drawn.rendered}
      edges={made.diagram.flows}
      select={cards.select(made.subjectOf)}
      mark={cards.mark(made.subjectOf)}
      onPick={cards.pick(made.subjectOf)}
      nameOf={cards.names(made.subjectOf)}
      controls={
        <Notes
          texts={[
            made.folded ? t(`${made.folded} 個型別或資料表併成「其他」`, `${made.folded} types or tables merged into "Other"`) : '',
            made.backward
              ? t(
                  `省略 ${made.backward} 條往回的資料流（例如填回應）`,
                  `${made.backward} backward flows left out (filling a response, for example)`,
                )
              : '',
            drawn.omitted ? t(`${drawn.omitted} 條線放不下`, `${drawn.omitted} lines don't fit`) : '',
          ]}
        />
      }
      hint={t(
        '線上是搬移的欄位，多個時寫數量；點型別或資料表看細節',
        'Lines name the columns moved, or their count; click a type or table for details',
      )}
      actions={card => {
        const subject = made.subjectOf.get(card)
        if (subject && models.database.tables.has(subject)) {
          return (
            <button type="button" onClick={() => go(showingTable(subject))}>
              {t('在 ERD 查看', 'View in the ERD')}
            </button>
          )
        }
        return subject && models.code.types.has(subject) ? (
          <button type="button" onClick={() => go(showingClass(subject))}>
            {t('在類別圖查看', 'View in the class diagram')}
          </button>
        ) : null
      }}
    />
  )
}
