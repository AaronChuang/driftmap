// The data-flow diagram's tab: where the data of the entry the entry views share goes.
import {useMemo} from 'react'
import {renderDataflowDiagram} from './archify/render.js'
import {dataflowDiagram} from './dataflow.js'
import {DiagramPane} from './pane.js'
import type {Models} from './view-models.js'
import {Notes, type PaneCommon} from './view-shared.js'
import {useTablesWritten} from './entry-detail.js'
import {showingClass, showingEntry, showingTable, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useDataflowTab(
  {flows, database, movements, labelOf, code}: Models,
  comparing: boolean,
  state: ViewState,
  entry: string | null,
) {
  const {tab} = state
  // The entry the three entry views share, drawn when this tab shows.
  const made = useMemo(() => {
    if (tab !== 'dataflow' || !entry) return undefined
    const label = (id: string) => labelOf.get(id) ?? id
    const status = (id: string) => code.types.get(id)?.status ?? 'unchanged'
    return dataflowDiagram(flows, database, movements, label, status, entry, {comparing})
  }, [tab, entry, flows, database, movements, labelOf, code, comparing])
  const drawn = useMemo(() => (made ? renderDataflowDiagram(made.diagram) : undefined), [made])
  return {entry, made, drawn}
}

export type DataflowTab = ReturnType<typeof useDataflowTab>

/** The entry nearest `entry` that writes a table: one of the same type first, else the first that writes any. */
function nearestWriting(models: Models, written: ReadonlyMap<string, readonly string[]>, entry: string): string | undefined {
  const owner = models.flows.entries.find(each => each.id === entry)?.owner
  const writing = models.flows.entries.filter(each => each.id !== entry && (written.get(each.id)?.length ?? 0) > 0)
  return (writing.find(each => each.owner === owner) ?? writing[0])?.id
}

/** Where the entry's data goes, or a prompt to choose one. */
export function DataflowPane({tab, models, go, cards}: {tab: DataflowTab; models: Models; go: (change: Change) => void} & PaneCommon) {
  const {made, drawn} = tab
  const written = useTablesWritten(models)
  if (!made || !drawn) {
    if (!tab.entry) {
      return (
        <p className="ad-none">
          {t('選一個入口，這裡會畫出它的資料寫到哪些欄位。', 'Choose an entry to draw which columns its data is written to.')}
        </p>
      )
    }
    const entry = tab.entry
    const near = nearestWriting(models, written, entry)
    // Not a dead end: the entry's calls are a click away, and so is the nearest entry that has a data flow.
    return (
      <div className="ad-none">
        <p>
          {t(
            '這個入口的流程沒有把資料寫進資料表，沒有資料流可畫。',
            "This entry's flow writes no data to a table, so there is no data flow to draw.",
          )}
        </p>
        <p className="ad-dataflow-ways">
          <button type="button" className="ad-inline" onClick={() => go(showingEntry('sequence', entry))}>
            {t('在循序圖看它的呼叫', 'See its calls in the sequence diagram')}
          </button>
          {near ? (
            <button type="button" className="ad-inline" onClick={() => go(showingEntry('dataflow', near))}>
              {t(`改看有寫資料表的 ${models.labelOf.get(near) ?? near}`, `Show ${models.labelOf.get(near) ?? near}, which writes tables`)}
            </button>
          ) : null}
        </p>
      </div>
    )
  }
  return (
    <DiagramPane
      // Read at a size its stage titles and line labels stay legible; a wide flow scrolls.
      fit="width"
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
