import type {ReactNode} from 'react'
import type {Table} from './database.js'
import {nounCount, t, withCount} from './words.js'

/** A list's scope, search box and items: the changed ones or all of them in a comparison. */
export function ListHeading({
  comparing,
  changed,
  total,
  title,
  noun,
  scope,
  setScope,
  query,
  setQuery,
  children,
}: {
  comparing: boolean
  changed: number
  total: number
  /** What the list holds, as its heading starts (`Types`). */
  title: string
  /** What the list holds, mid-sentence (`types`). */
  noun: string
  scope: 'changed' | 'all'
  setScope: (scope: 'changed' | 'all') => void
  query: string
  setQuery: (query: string) => void
  /** More filters, under the search. */
  children?: ReactNode
}) {
  return (
    <div className="ad-heading">
      {comparing && changed ? (
        <div className="ad-scope" role="group" aria-label={t(`列出哪些${noun}`, `Which ${noun} to list`)}>
          <button type="button" aria-pressed={scope === 'changed'} onClick={() => setScope('changed')}>
            {t(`有變更（${changed}）`, `Changed (${changed})`)}
          </button>
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
            {t(`全部（${total}）`, `All (${total})`)}
          </button>
        </div>
      ) : (
        <p>{withCount(title, total)}</p>
      )}
      {/* A comparison that changed none of them says so, rather than leaving the list to look unchanged by accident. */}
      {comparing && !changed ? (
        <p className="ad-heading-note">
          {t(`這次比較沒有改到${noun}，下面列出全部。`, `This comparison changed no ${noun}; all are listed.`)}
        </p>
      ) : null}
      <input
        className="ad-search"
        type="search"
        placeholder={t(`搜尋${noun}`, `Search ${noun}`)}
        aria-label={t(`搜尋${noun}`, `Search ${noun}`)}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {children}
    </div>
  )
}

/** Narrows the entries to the ones whose flow writes a table, chosen from every table. */
export function WritesFilter({
  tables,
  table,
  setTable,
  count,
}: {
  tables: readonly Table[]
  table: string | null
  setTable: (table: string | null) => void
  /** How many entries write the chosen table. */
  count: number | undefined
}) {
  return (
    <label className="ad-writes">
      <span>{t('寫入資料表', 'Writes to')}</span>
      <select value={table ?? ''} onChange={event => setTable(event.target.value || null)}>
        <option value="">{t('不限', 'Any table')}</option>
        {tables.map(each => (
          <option key={each.id} value={each.id}>
            {each.context ? `${each.label} · ${each.context}` : each.label}
          </option>
        ))}
      </select>
      {table && count !== undefined ? (
        <span className="ad-writes-count">{t(`${count} 個入口`, nounCount(count, 'entry', 'entries'))}</span>
      ) : null}
    </label>
  )
}

/** Whether the list beside a diagram holds the scope's items or every project's, below all projects. */
export function ListReach({everywhere, setEverywhere}: {everywhere: boolean; setEverywhere: (everywhere: boolean) => void}) {
  return (
    <div className="ad-scope ad-reach" role="group" aria-label={t('清單列出哪些', 'What the list holds')}>
      <button type="button" aria-pressed={!everywhere} onClick={() => setEverywhere(false)}>
        {t('這個範圍', 'This scope')}
      </button>
      <button type="button" aria-pressed={everywhere} onClick={() => setEverywhere(true)}>
        {t('全部專案', 'All projects')}
      </button>
    </div>
  )
}
