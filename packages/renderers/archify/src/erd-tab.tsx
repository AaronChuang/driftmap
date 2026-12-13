// The ERD's tab: the tables to centre on, or every table, and the diagram.
import {useMemo} from 'react'
import {renderErdDiagram} from './archify/render.js'
import {erdDiagram, tablesOf, type DatabaseModel, type Table} from './database.js'
import {ListHeading} from './list-heading.js'
import {Name} from './name.js'
import {DiagramPane} from './pane.js'
import {cardIn, itemChange, type PaneCommon} from './view-shared.js'
import {filtered, filtering, picking, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

/** The table the ERD centres on: the one chosen, else (until one is) the first changed table in a comparison; null for every table. */
function focusOf(database: DatabaseModel, tables: readonly Table[], chosen: string | null | undefined, anyChanged: boolean): string | null {
  if (chosen === undefined) return anyChanged ? (tables.find(table => table.changed)?.id ?? null) : null
  return chosen && database.tables.has(chosen) ? chosen : null
}

/** The database narrowed to `ids` and the foreign keys between them; all of it without `ids`. */
function within(database: DatabaseModel, ids: ReadonlySet<string> | undefined): DatabaseModel {
  if (!ids) return database
  return {
    ...database,
    tables: new Map([...database.tables].filter(([id]) => ids.has(id))),
    relations: database.relations.filter(relation => ids.has(relation.from) && ids.has(relation.to)),
  }
}

/** The ERD's tables, those mapped from the scope's types (`inScope`, every table without it), and its diagram. */
export function useErdTab(database: DatabaseModel, comparing: boolean, state: ViewState, inScope: ReadonlySet<string> | undefined) {
  const scoped = useMemo(() => within(database, inScope), [database, inScope])
  const tables = useMemo(() => tablesOf(scoped, comparing), [scoped, comparing])
  const changed = comparing ? tables.filter(table => table.changed).length : 0
  const listed = useMemo(
    () =>
      filtered(tables, state.tables, {
        changed: table => table.changed,
        text: table => `${table.label} ${table.context}`,
        anyChanged: changed > 0,
      }),
    [tables, state.tables, changed],
  )
  const focus = focusOf(database, tables, state.tableChosen, changed > 0)
  const {tab} = state
  // Around a table, its neighbours outside the scope too; every table, only the scope's.
  const drawn = useMemo(() => {
    if (tab !== 'erd' || !scoped.tables.size) return undefined
    return renderErdDiagram(expanded => {
      const made = erdDiagram(focus === null ? scoped : database, focus, {comparing, expanded})
      if (!made) throw new Error(`The table ${focus ?? ''} is not in the model`)
      return made
    })
  }, [tab, database, scoped, focus, comparing])
  const tableOf = useMemo(() => drawn?.drawn?.tableOf ?? new Map<string, string>(), [drawn])
  return {tables, whole: !inScope, changed, listed, focus, drawn, tableOf}
}

export type ErdTab = ReturnType<typeof useErdTab>

/** Every table, or the tables to centre the ERD on. */
export function TableList({tab, comparing, state, go}: {tab: ErdTab; comparing: boolean; state: ViewState; go: (change: Change) => void}) {
  return (
    <nav className="ad-types" aria-label={t('資料表', 'Tables')}>
      <button type="button" className="ad-type" aria-pressed={tab.focus === null} onClick={() => go(() => ({tableChosen: null}))}>
        <span className="ad-type-name">{tab.whole ? t('全部資料表', 'All tables') : t('這個範圍的資料表', "This scope's tables")}</span>
        <span className="ad-type-place">
          {comparing ? t('只列鍵欄位與有變更的欄位', 'Key and changed columns only') : t('只列鍵欄位', 'Key columns only')}
        </span>
      </button>
      <ListHeading
        comparing={comparing}
        changed={tab.changed}
        total={tab.tables.length}
        noun={t('資料表', 'tables')}
        scope={state.tables.scope}
        setScope={scope => go(filtering('tables', {scope}))}
        query={state.tables.query}
        setQuery={query => go(filtering('tables', {query}))}
      />
      {tab.listed.length ? (
        <ul>
          {tab.listed.map(each => (
            <li key={each.id}>
              <button
                type="button"
                className="ad-type"
                aria-pressed={each.id === tab.focus}
                data-change={itemChange(comparing, each)}
                onClick={() => go(current => ({tableChosen: each.id, ...picking(each.id)(current)}))}
              >
                <span className="ad-type-name" title={each.label}>
                  <Name text={each.label} />
                </span>
                <span className="ad-type-place">
                  {[each.context.replace(/DbContext$/u, ''), t(`${each.columns.length} 個欄位`, `${each.columns.length} columns`)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ad-none">
          {tab.tables.length
            ? t('沒有符合的資料表。', 'No tables match.')
            : t('這個範圍的型別沒有對應的資料表，可以到上一層查看。', 'No type in this scope maps to a table; look a level up.')}
        </p>
      )}
    </nav>
  )
}

/** The ERD around the table, or of every table. */
export function ErdPane({tab, go, cards}: {tab: ErdTab; go: (change: Change) => void} & PaneCommon) {
  const drawn = tab.drawn
  if (!drawn) return tab.tables.length ? null : <div className="ad-empty">{t('這個範圍沒有資料表。', 'This scope has no tables.')}</div>
  const rest = drawn.drawn?.rest ?? 0
  return (
    <DiagramPane
      rendered={drawn.rendered}
      edges={drawn.drawn?.diagram.relationships ?? []}
      centre={tab.focus && drawn.drawn ? cardIn(tab.tableOf, tab.focus) : undefined}
      select={cards.select(tab.tableOf)}
      mark={cards.mark(tab.tableOf)}
      onPick={cards.pick(tab.tableOf)}
      nameOf={cards.names(tab.tableOf)}
      controls={rest ? <span className="ad-note">{t(`另有 ${rest} 張相關的表沒有畫出`, `${rest} related tables not drawn`)}</span> : null}
      hint={t(
        '點資料表可以看它的欄位、寫入它的入口，或以它為中心',
        'Click a table to see its columns and the entries that write it, or to center on it',
      )}
      actions={card => {
        const table = tab.tableOf.get(card)
        if (!table || table === tab.focus) return null
        return (
          <button type="button" onClick={() => go(() => ({tableChosen: table}))}>
            {t('以它為中心', 'Center on it')}
          </button>
        )
      }}
    />
  )
}
