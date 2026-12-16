// The details beside the entry views (the sequence diagram, the data flow and the feature slices): the entry chosen
// is their subject, with what triggers it, the tables its flow writes, how many it reaches, and its three views. A
// card picked in a view is inspected under it, with its part in this flow first, then its own details and
// relationships, and closes with ✕ (or Esc), leaving the entry as it was.
import {useMemo, type ReactNode} from 'react'
import {entriesWritingTable} from './dataflow.js'
import {entryCallLimit} from './constants.js'
import {changesOf} from './entry-changes.js'
import {changeNote, EntryChangesView} from './entry-changes-view.js'
import {alwaysDrawn, reached, sequenceDiagram, showsActors, type Entry} from './sequence.js'
import type {Models} from './view-models.js'
import {showingClass, showingEntry, showingTable, type Change, type Tab, type ViewState} from './view-state.js'
import {t} from './words.js'

/** The three views of an entry, in their tabs' order. */
type EntryTab = 'sequence' | 'dataflow' | 'slices'
export const entryTabs: readonly EntryTab[] = ['sequence', 'dataflow', 'slices']

/** Whether a tab shows an entry. */
export const showsEntry = (tab: Tab): tab is EntryTab => (entryTabs as readonly Tab[]).includes(tab)

const viewWords = (): Partial<Record<Tab, string>> => ({
  sequence: t('循序圖', 'Sequence'),
  dataflow: t('資料流', 'Data flow'),
  slices: t('功能切片', 'Feature slices'),
})

/** What an entry's detail is: a web action's route, a gRPC method's RPC, else what triggers it. */
function entryFact(kind: Entry['kind']): string {
  if (kind === 'http') return t('路由', 'Route')
  return kind === 'grpc' ? t('RPC', 'RPC') : t('觸發', 'Trigger')
}

const kindLabels = (): Record<Entry['kind'], string> => ({
  http: t('Web API', 'Web API'),
  grpc: t('gRPC', 'gRPC method'),
  background: t('背景工作', 'Background work'),
  ui: t('畫面事件', 'UI event'),
})

/** Each entry's tables its flow writes, worked out once for the model: one walk per table. */
export function useTablesWritten({flows, database, movements}: Models): ReadonlyMap<string, string[]> {
  return useMemo(() => {
    const written = new Map<string, string[]>()
    for (const table of database.tables.keys()) {
      for (const entry of entriesWritingTable(flows, database, movements, table)) written.set(entry, [...(written.get(entry) ?? []), table])
    }
    return written
  }, [flows, database, movements])
}

/** One message of the flow, as the inspected card's part in it says it: the other side and the call. */
interface Call {
  other: string
  label: string
}

/** How a type takes part in the flow drawn from the entry: who calls it and what it calls. */
function partOf(drawn: ReturnType<typeof sequenceDiagram>, type: string): {callers: Call[]; callees: Call[]} {
  if (!drawn) return {callers: [], callees: []}
  const mine = new Set([...drawn.typeOf].filter(([, of]) => of === type).map(([participant]) => participant))
  const label = (participant: string) => drawn.diagram.participants.find(each => each.id === participant)?.label ?? participant
  const {messages} = drawn.diagram
  return {
    callers: messages.filter(each => mine.has(each.to) && !mine.has(each.from)).map(each => ({other: label(each.from), label: each.label})),
    callees: messages.filter(each => mine.has(each.from) && !mine.has(each.to)).map(each => ({other: label(each.to), label: each.label})),
  }
}

function Calls({heading, calls}: {heading: string; calls: readonly Call[]}) {
  if (!calls.length) return null
  const hidden = calls.length - entryCallLimit
  return (
    <>
      <h3 className="ad-detail-heading">{heading}</h3>
      <ul className="ad-entry-calls">
        {calls.slice(0, entryCallLimit).map((call, index) => (
          <li key={`${call.other}-${call.label}-${String(index)}`}>
            <span className="ad-entry-call-other">{call.other}</span>
            <span className="ad-entry-call-label"> · {call.label}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 ? <p className="ad-detail-sub">{t(`還有 ${hidden} 則`, `${hidden} more`)}</p> : null}
    </>
  )
}

interface Props {
  models: Models
  /** The entry chosen, or the method a flow was started from instead (`entry` none). */
  id: string
  entry: Entry | undefined
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
  written: ReadonlyMap<string, string[]>
  /** The picked card's own details and relationships, shown under its part in the flow. */
  inspected: ReactNode
}

/** The card picked, when this entry's flow reaches it: a type the flow reaches, or a table it writes. */
function inspectedIn(types: ReadonlySet<string>, picked: string | null, written: readonly string[]): string | undefined {
  if (picked === null) return undefined
  return written.includes(picked) || types.has(picked) ? picked : undefined
}

/** What a view's row says beside its name: shown, nothing to draw, or a switch. */
function viewNote(current: boolean, empty: boolean): string {
  if (current) return t('目前', 'Shown')
  return empty ? t('沒有寫入資料表', 'Writes no table') : t('切換', 'Switch')
}

export function EntryDetail({models, id, entry, comparing, state, go, written, inspected}: Props) {
  const {flows, database, labelOf, code} = models
  const tables = written.get(id) ?? []
  // Drawn as the sequence diagram draws it, with the reader's participant choices, so the counts here and on its
  // participants filter agree.
  const {overrides} = state
  const drawn = useMemo(
    () => sequenceDiagram(flows, id, {comparing, shows: (key, role) => overrides.get(key) ?? showsActors(key, role)}),
    [flows, id, comparing, overrides],
  )
  const types = useMemo(() => reached(flows, id).types, [flows, id])
  const owner = flows.owner.get(id)
  const name = entry ? `${entry.ownerLabel}.${entry.label}` : `${labelOf.get(owner ?? '') ?? ''}.${labelOf.get(id) ?? id}`
  const picked = inspectedIn(types, state.picked, tables)
  // In a comparison, what changed about the entry: directly, and along its flow.
  const changes = useMemo(() => (comparing && entry ? changesOf(code, flows, entry) : undefined), [comparing, entry, code, flows])
  const part = picked && code.types.has(picked) ? partOf(drawn, picked) : undefined
  const pickedName = picked ? (code.types.get(picked)?.label ?? database.tables.get(picked)?.label ?? picked) : ''
  return (
    <aside className="ad-detail ad-entry-detail" aria-label={t(`${name} 的細節`, `Details of ${name}`)}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {entry
              ? t(`入口 · ${kindLabels()[entry.kind]}`, `Entry · ${kindLabels()[entry.kind]}`)
              : t('從這個方法開始', 'Started from this method')}
            {comparing && entry ? changeNote(entry.status, entry.replaces, changes) : ''}
          </p>
          <h2 className="ad-detail-name ad-entry-name" title={name}>
            {name}
          </h2>
        </div>
      </div>
      <dl className="ad-entry-facts">
        {entry?.detail ? (
          <>
            <dt>{entryFact(entry.kind)}</dt>
            <dd className="ad-entry-mono">{entry.detail}</dd>
          </>
        ) : null}
        <dt>{t('寫入資料表', 'Writes')}</dt>
        <dd>
          {tables.length ? (
            <span className="ad-entry-chips">
              {tables.map(table => (
                <button
                  key={table}
                  type="button"
                  title={t('在 ERD 中看這張表', 'See this table in the ERD')}
                  onClick={() => go(showingTable(table))}
                >
                  {database.tables.get(table)?.label ?? table}
                </button>
              ))}
            </span>
          ) : (
            t('沒有', 'None')
          )}
        </dd>
        {drawn ? (
          <>
            <dt>{t('參與者', 'Participants')}</dt>
            <dd>
              {t(
                `畫出 ${drawn.diagram.participants.length}，共 ${alwaysDrawn(drawn) + drawn.reached.length}`,
                `${drawn.diagram.participants.length} drawn of ${alwaysDrawn(drawn) + drawn.reached.length}`,
              )}
            </dd>
            <dt>{t('訊息', 'Messages')}</dt>
            <dd>{drawn.diagram.messages.length}</dd>
          </>
        ) : null}
      </dl>
      {changes ? <EntryChangesView changes={changes} models={models} go={go} /> : null}
      <section>
        <h3 className="ad-detail-heading">{t('這個入口的檢視', "This entry's views")}</h3>
        <div className="ad-detail-links">
          {entryTabs.map(tab => {
            // A data flow draws what an entry writes to tables: an entry that writes none has none to switch to.
            const empty = tab === 'dataflow' && !tables.length && state.tab !== tab
            return (
              <button
                key={tab}
                type="button"
                disabled={empty}
                aria-current={state.tab === tab ? 'true' : undefined}
                onClick={() => go(showingEntry(tab, id))}
              >
                <span>{viewWords()[tab]}</span>
                <span className="ad-detail-where">{viewNote(state.tab === tab, empty)}</span>
              </button>
            )
          })}
          {owner && code.types.has(owner) ? (
            <button type="button" onClick={() => go(showingClass(owner))}>
              <span>{t(`擁有者 ${labelOf.get(owner) ?? owner}`, `Owner ${labelOf.get(owner) ?? owner}`)}</span>
              <span className="ad-detail-where">{t('類別圖 ›', 'Class ›')}</span>
            </button>
          ) : null}
        </div>
      </section>
      {picked ? (
        <section className="ad-inspect" aria-label={t(`檢視中：${pickedName}`, `Inspecting ${pickedName}`)}>
          <div className="ad-inspect-head">
            <span className="ad-detail-kind">{t('檢視中', 'Inspecting')}</span>
            <span className="ad-entry-mono ad-inspect-name">{pickedName}</span>
            <button
              type="button"
              className="ad-inspect-close"
              title={t('關閉（Esc）', 'Close (Esc)')}
              aria-label={t(`關閉 ${pickedName}`, `Close ${pickedName}`)}
              onClick={() => go(() => ({picked: null, pickedMember: null, pickedColumn: null, marked: null}))}
            >
              ✕
            </button>
          </div>
          {part ? (
            <>
              <p className="ad-detail-sub">
                {t(
                  `在這條流程裡：被呼叫 ${part.callers.length} 次，呼叫別人 ${part.callees.length} 次。`,
                  `In this flow: called ${part.callers.length} times, calling ${part.callees.length}.`,
                )}
              </p>
              <Calls heading={t('誰呼叫它', 'Called by')} calls={part.callers} />
              <Calls heading={t('它呼叫誰', 'Calls')} calls={part.callees} />
            </>
          ) : null}
          {inspected}
        </section>
      ) : (
        <p className="ad-detail-sub">
          {t(
            '點圖上的參與者或資料表，它的細節會疊在這裡，入口的細節保留在上方。',
            "Pick a participant or table in the view: its details stack here, under the entry's.",
          )}
        </p>
      )}
    </aside>
  )
}
