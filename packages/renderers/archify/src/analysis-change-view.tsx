// The change view's tables: the namespaces a change touched with what it changed in each, the namespaces it reaches,
// the public members and tables it changed; and the project view's possibly unreferenced types.
import {useEffect, useRef} from 'react'
import type {Counts, InterfaceChange} from './analysis-change.js'
import type {Analysed} from './analysis-model.js'
import {NameButton, type Naming} from './analysis-names.js'
import {projectLabel, relativeNamespace} from './architecture-scope.js'
import {analysisMemberLimit} from './constants.js'
import {SignatureDiff} from './signature-diff.js'
import {findKeys} from './jump-palette.js'
import type {Change} from './view-state.js'
import {t} from './words.js'

/** A count's three parts as compact marks, each in words for assistive tech, the ones of none left out. */
function CountsCell({counts}: {counts: Counts}) {
  const parts = [
    {n: counts.added, mark: '+', change: 'added', words: t('新增', 'added')},
    {n: counts.modified, mark: '∼', change: 'modified', words: t('修改', 'modified')},
    {n: counts.removed, mark: '−', change: 'removed', words: t('移除', 'removed')},
  ].filter(part => part.n)
  if (!parts.length) return <span className="ad-analysis-none">—</span>
  return (
    <span className="ad-counts">
      {parts.map(part => (
        <span key={part.change} data-change={part.change} title={`${part.words} ${part.n}`}>
          {part.mark}
          {part.n}
        </span>
      ))}
    </span>
  )
}

export function TouchedTable({analysed, naming}: {analysed: Analysed; naming: Naming}) {
  const touched = analysed.analysis.change?.touched ?? []
  return (
    <table className="ad-analysis-table">
      <caption className="sr-only">{t('這次改到的命名空間', 'Namespaces this change touched')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('命名空間（點了開啟架構圖）', 'Namespace (opens the architecture)')}</th>
          <th scope="col">{t('型別', 'Types')}</th>
          <th scope="col">{t('成員', 'Members')}</th>
        </tr>
      </thead>
      <tbody>
        {touched.map(each => (
          <tr key={each.key}>
            <td>
              <NameButton naming={naming} level="namespace" id={each.key} />
            </td>
            <td>
              <CountsCell counts={each.types} />
            </td>
            <td>
              <CountsCell counts={each.members} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Names of one level as a list of rows, the first `analysisMemberLimit`, and how many more. */
function NameList({ids, level, naming}: {ids: readonly string[]; level: 'namespace' | 'type'; naming: Naming}) {
  const hidden = ids.length - analysisMemberLimit
  return (
    <>
      <ul className="ad-analysis-links">
        {ids.slice(0, analysisMemberLimit).map(id => (
          <li key={id}>
            <NameButton naming={naming} level={level} id={id} />
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="ad-analysis-none">
          {t(`還有 ${hidden} 個；用 ${findKeys()} 依名稱找`, `${hidden} more; find one by name with ${findKeys()}`)}
        </p>
      ) : null}
    </>
  )
}

/**
 * The namespaces a change reaches, the most entries passing each first, each saying how many and opening the entry
 * list narrowed to those entries, beside its name (which opens the architecture).
 */
export function ImpactList({analysed, naming, go}: {analysed: Analysed; naming: Naming; go: (change: Change) => void}) {
  const passing = (key: string) => analysed.reach?.namespaces.get(key) ?? 0
  const keys = (analysed.analysis.change?.impact ?? []).toSorted((a, b) => passing(b) - passing(a))
  return (
    <ul className="ad-analysis-links">
      {keys.map(key => (
        <li key={key}>
          <NameButton naming={naming} level="namespace" id={key} />
          {passing(key) > 0 ? (
            <button
              type="button"
              className="ad-inline"
              onClick={() => go(() => ({tab: 'sequence', entriesThrough: key, entryChosen: null, entries: {scope: 'all', query: ''}}))}
            >
              {t(`${passing(key)} 個入口經過 ›`, `${passing(key)} entries pass it ›`)}
            </button>
          ) : (
            <span className="ad-analysis-tag"> {t('沒有入口經過', 'No entry passes it')}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

export const UnusedList = ({analysed, naming}: {analysed: Analysed; naming: Naming}) => (
  <NameList ids={analysed.analysis.unused} level="type" naming={naming} />
)

const statusWords = (): Record<string, string> => ({
  added: t('新增', 'Added'),
  modified: t('修改', 'Modified'),
  removed: t('移除', 'Removed'),
})

/** The public members the change added, removed or re-signed, under their types, with the signature before and after. */
/** A public change's status in words: a member whose signature changed is re-signed, as the queue and entries say. */
function apiStatusWords(change: InterfaceChange): string {
  const resigned = change.status === 'modified' && change.before !== undefined && change.before !== change.signature
  return resigned ? t('簽章改變', 'Re-signed') : (statusWords()[change.status] ?? change.status)
}

/** Whether the reader opened a change from the summary's queue, as a route or as public API. */
const seenIn = (reviewed: readonly string[], change: InterfaceChange) =>
  reviewed.includes(`api-${change.member ?? change.owner}`) || (change.member !== undefined && reviewed.includes(`route-${change.member}`))

function ApiRows({
  changes,
  analysed,
  naming,
  reviewed,
}: {
  changes: readonly InterfaceChange[]
  analysed: Analysed
  naming: Naming
  reviewed: readonly string[]
}) {
  const {source} = analysed
  const labelOf = (owner: string, member: string) => source.code.types.get(owner)?.members.find(each => each.id === member)?.label ?? member
  // Where each type is, so two of one name (a TypeScript interface in two projects) tell apart.
  const placeOf = (owner: string) => {
    const place = source.places.get(owner)
    return place ? `${relativeNamespace(place.project, place.namespace) || place.namespace} · ${projectLabel(place.project)}` : undefined
  }
  return (
    <ul className="ad-analysis-links">
      {changes.map(each => (
        <li key={each.member ?? each.owner} data-change={each.status} data-seen={seenIn(reviewed, each) ? '' : undefined}>
          <span className="ad-analysis-tag">
            {seenIn(reviewed, each) ? t('已看 · ', 'Seen · ') : ''}
            {apiStatusWords(each)}
            {each.member ? ' ' : t('型別 ', ' type ')}
          </span>
          <NameButton naming={naming} level="type" id={each.owner} />
          {each.member ? <span className="ad-finding-node">.{labelOf(each.owner, each.member)}</span> : null}
          {placeOf(each.owner) ? <span className="ad-analysis-project">{placeOf(each.owner)}</span> : null}
          {each.status === 'modified' && each.before && each.signature ? (
            <SignatureDiff before={each.before} after={each.signature} />
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * The interface changes: the public API first, then, folded, the members of pages' components and directives, which
 * their templates bind rather than other code calling them as a contract.
 */
export function ApiList({analysed, naming, reviewed}: {analysed: Analysed; naming: Naming; reviewed: readonly string[]}) {
  const all = analysed.analysis.change?.api ?? []
  const api = all.filter(each => each.ui !== true)
  const ui = all.filter(each => each.ui === true)
  // Coming from the summary's queue, the list opens on the first change the reader hasn't seen there.
  const list = useRef<HTMLDivElement>(null)
  const anySeen = api.some(each => seenIn(reviewed, each))
  useEffect(() => {
    if (anySeen) list.current?.querySelector('li[data-change]:not([data-seen])')?.scrollIntoView({block: 'center'})
  }, [anySeen])
  return (
    <div ref={list}>
      {api.length ? (
        <ApiRows changes={api} analysed={analysed} naming={naming} reviewed={reviewed} />
      ) : (
        <p className="ad-analysis-none">{t('公開 API 沒有變更。', 'The public API is unchanged.')}</p>
      )}
      {ui.length ? (
        <details className="ad-finding-part">
          <summary>{t(`畫面元件的成員（${ui.length}）`, `Members of page components (${ui.length})`)}</summary>
          <ApiRows changes={ui} analysed={analysed} naming={naming} reviewed={reviewed} />
        </details>
      ) : null}
    </div>
  )
}

/** The tables the change added, removed or changed, with their changed columns' types before and after. */
export function SchemaList({analysed}: {analysed: Analysed}) {
  return (
    <ul className="ad-analysis-links">
      {(analysed.analysis.change?.schema ?? []).map(table => (
        <li key={table.table} data-change={table.status}>
          <span className="ad-analysis-tag">{statusWords()[table.status] ?? table.status} </span>
          <span className="ad-finding-node">{table.label}</span>
          {table.columns.length ? (
            <ul className="ad-schema-columns">
              {table.columns.map(column => (
                <li key={column.label}>
                  <span className="ad-analysis-tag">{statusWords()[column.status] ?? column.status} </span>
                  <span className="ad-finding-node">{column.label}</span>
                  <span className="ad-analysis-none">
                    {' '}
                    {column.before && column.before !== column.type ? `${column.before} → ${column.type}` : column.type}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
