// The column of details beside the diagram. On an entry view (the sequence diagram, the data flow, the feature
// slices) the entry chosen is its subject, a card picked inspected under it; elsewhere it shows the type or table
// picked. A type's relationships, the types that use it and those it uses, sit under its details here rather than
// under the diagram, so the diagram keeps its height and the column is the one place a pick is told.
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {ArchitectureDetail} from './architecture-detail.js'
import {EntryDetail, showsEntry, useTablesWritten} from './entry-detail.js'
import {RelationsPanel} from './relations-panel.js'
import {SideDetail, type Shown} from './side-detail.js'
import type {Models} from './view-models.js'
import {readsWholeModel, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

interface Props {
  models: Models
  comparing: boolean
  state: ViewState
  shown: Shown
  go: (change: Change) => void
  requestSource: RendererProps<typeof accepts>['requestSource']
}

/** What a tab draws that its details speak of with nothing picked: the class diagram's focus, the ERD's table. */
function drawnSubject(tab: ViewState['tab'], shown: Shown): string | null {
  if (tab === 'class') return shown.focus
  return tab === 'erd' ? shown.table : null
}

/**
 * Whether the details give their column to the diagram: with nothing to show (no entry view, no pick, no drawn
 * subject), in a narrow window, or at any width on a tab that has no subject of its own to show there (the summary and
 * the analysis).
 */
export function detailsFold(models: Models, state: ViewState, shown: Shown, narrow: boolean): boolean {
  const subject = state.picked ?? drawnSubject(state.tab, shown)
  const something = subject !== null && (models.code.types.has(subject) || models.database.tables.has(subject))
  // The architecture always has a subject: the project or namespace picked, else the scope it draws.
  const empty = !something && !(showsEntry(state.tab) && shown.entry !== null) && state.tab !== 'architecture'
  return empty && (narrow || readsWholeModel(state.tab))
}

export function DetailColumn({models, comparing, state, shown, go, requestSource}: Props) {
  const written = useTablesWritten(models)
  const {code, database, flows} = models
  // With nothing picked, the class diagram's focus and the ERD's table are what the details are about: the diagram
  // already shows them, so the column says so rather than asking for a pick.
  const subject = state.picked ?? drawnSubject(state.tab, shown)
  const seen = subject === state.picked ? state : {...state, picked: subject}
  const picksSomething = subject !== null && (code.types.has(subject) || database.tables.has(subject))
  const picked = picksSomething ? (
    <>
      <SideDetail models={models} comparing={comparing} state={seen} shown={shown} go={go} requestSource={requestSource} />
      <RelationsPanel models={models} state={seen} comparing={comparing} go={go} />
    </>
  ) : null
  if (showsEntry(state.tab) && shown.entry !== null) {
    return (
      <EntryDetail
        models={models}
        id={shown.entry}
        entry={flows.entries.find(each => each.id === shown.entry)}
        comparing={comparing}
        state={state}
        go={go}
        written={written}
        inspected={picked}
      />
    )
  }
  if (picked) return <div className="ad-detail ad-detail-stack">{picked}</div>
  if (state.tab === 'architecture') {
    return (
      <ArchitectureDetail models={models} scope={shown.component ?? state.scope} drawnScope={state.scope} comparing={comparing} go={go} />
    )
  }
  return (
    <aside className="ad-detail ad-detail-none" aria-label={t('細節', 'Details')}>
      <p>
        {t(
          '點選型別或資料表，這裡會顯示它的原始碼、成員和經過它的入口。',
          'Pick a type or table to see its code, members and the entries through it here.',
        )}
      </p>
    </aside>
  )
}
