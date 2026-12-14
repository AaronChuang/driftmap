import {useMemo, useState} from 'react'
import {detailListFirst} from './constants.js'
import type {Column, Table} from './database.js'
import {changeWords, listToggle} from './detail-words.js'
import {Name} from './name.js'
import type {Entry} from './sequence.js'
import {t} from './words.js'

/**
 * The selected table beside the diagram: its context, the entity types mapped to it, its columns (changed ones first
 * in a comparison) and, for the selected column, its type, the properties mapped to it and the entries whose flow
 * writes it, each opening its data flow.
 */
export function TableDetail({
  table,
  comparing,
  types,
  focus,
  column,
  onColumn,
  writers,
  properties,
  openFlow,
  writersOfTable,
  foreignKeys,
}: {
  table: Table
  comparing: boolean
  /** The entity types mapped to it, each opening its class diagram. */
  types: {id: string; label: string; open: () => void}[]
  /** Centres the ERD on it; absent while it is. */
  focus?: (() => void) | undefined
  column: string | null
  onColumn: (id: string | null) => void
  /** The entries whose flow writes a column. */
  writers: (column: string) => readonly Entry[]
  /** A property's name with its type's. */
  properties: (id: string) => string
  openFlow: (entry: string) => void
  /** Lists the entries whose flow writes it, in the sequence diagram. */
  writersOfTable: () => void
  /** Its columns that are a foreign key (by name), marked and ordered as the diagram marks and orders them. */
  foreignKeys: ReadonlySet<string>
}) {
  // In the diagram's order (primary keys, then foreign keys, then the rest as declared), the changed ones first in a
  // comparison: the list and the card read alike.
  const columns = useMemo(() => {
    const rank = (each: Column) => {
      if (each.primaryKey) return 0
      return foreignKeys.has(each.label) ? 1 : 2
    }
    const keyed = table.columns.toSorted((a, b) => rank(a) - rank(b))
    return comparing ? keyed.toSorted((a, b) => Number(b.status !== 'unchanged') - Number(a.status !== 'unchanged')) : keyed
  }, [table, comparing, foreignKeys])
  const changed = comparing ? table.columns.filter(each => each.status !== 'unchanged').length : 0
  const shown = columns.find(each => each.id === column)
  const written = useMemo(() => (shown ? writers(shown.id) : []), [shown, writers])
  const [allWriters, setAllWriters] = useState(false)
  const listedWriters = allWriters ? written : written.slice(0, detailListFirst)
  return (
    <aside className="ad-detail" aria-label={t(`${table.label} 的細節`, `Details of ${table.label}`)}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {[t('資料表', 'Table'), comparing && table.status !== 'unchanged' ? changeWords()[table.status] : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h2 className="ad-detail-name" title={table.label}>
            <Name text={table.label} />
          </h2>
          {table.context ? <p className="ad-detail-place">{table.context}</p> : null}
        </div>
      </div>

      <section aria-label={t('在其他圖查看', 'In other diagrams')}>
        <p className="ad-detail-heading">{t('在其他圖查看', 'In other diagrams')}</p>
        <div className="ad-detail-links">
          {focus ? (
            <button type="button" onClick={focus}>
              <span>{t('它與相關的資料表', 'It and the tables it relates to')}</span>
              <span className="ad-detail-where">ERD</span>
            </button>
          ) : null}
          {types.map(type => (
            <button key={type.id} type="button" onClick={type.open}>
              <span className="ad-detail-item" title={type.label}>
                {t('實體', 'Entity')} {type.label}
              </span>
              <span className="ad-detail-where">{t('類別圖', 'Class')}</span>
            </button>
          ))}
          <button type="button" onClick={writersOfTable}>
            <span>{t('寫入它的入口', 'The entries that write it')}</span>
            <span className="ad-detail-where">{t('循序圖', 'Sequence')}</span>
          </button>
        </div>
      </section>

      <section aria-label={t('欄位', 'Columns')}>
        <p className="ad-detail-heading">
          {t('欄位', 'Columns')} ({table.columns.length}
          {changed ? t(`，${changed} 個有變更`, `, ${changed} changed`) : ''})
        </p>
        <ul className="ad-detail-list ad-detail-columns">
          {columns.map(each => (
            <li key={each.id}>
              <button
                type="button"
                aria-pressed={each.id === shown?.id}
                data-change={comparing && each.status !== 'unchanged' ? each.status : undefined}
                onClick={() => onColumn(each.id === shown?.id ? null : each.id)}
              >
                <span className="ad-detail-item" title={`${each.label} ${each.type}`}>
                  {each.primaryKey ? (
                    <span className="ad-key" data-key="pk">
                      PK
                    </span>
                  ) : null}
                  {foreignKeys.has(each.label) ? (
                    <span className="ad-key" data-key="fk">
                      FK
                    </span>
                  ) : null}
                  {each.label}
                </span>
                <span className="ad-detail-where">{comparing && each.status !== 'unchanged' ? changeWords()[each.status] : each.type}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {shown ? (
        <section aria-label={t(`${shown.label} 欄位`, `Column ${shown.label}`)}>
          <p className="ad-detail-heading">{shown.label}</p>
          <p className="ad-detail-sub">
            {[
              shown.previousType && comparing ? `${shown.previousType} → ${shown.type}` : shown.type,
              shown.nullable ? t('可為 null', 'nullable') : t('不可為 null', 'not null'),
              shown.primaryKey ? t('主鍵', 'primary key') : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {shown.properties.length ? (
            <p className="ad-detail-sub">
              {t('對應屬性：', 'Properties: ')}
              {shown.properties.map(properties).join(t('、', ', '))}
            </p>
          ) : null}
          <p className="ad-detail-sub">
            {t('寫入這個欄位的入口', 'Entries that write this column')} ({written.length})
            {written.length ? '' : t('：沒有找到', ': none found')}
          </p>
          {written.length ? (
            <>
              <ul className="ad-detail-list">
                {listedWriters.map(entry => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => openFlow(entry.id)} data-change={entry.changed ? 'modified' : undefined}>
                      <span className="ad-detail-item" title={`${entry.ownerLabel}.${entry.label}`}>
                        <Name text={`${entry.ownerLabel}.${entry.label}`} />
                      </span>
                      <span className="ad-detail-where">{t('資料流', 'Data flow')}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {written.length > detailListFirst ? (
                <button type="button" className="ad-inline" onClick={() => setAllWriters(!allWriters)}>
                  {listToggle(allWriters, written.length, detailListFirst)}
                </button>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </aside>
  )
}
