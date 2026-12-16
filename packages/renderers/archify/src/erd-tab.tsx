// The ERD's tab: the tables to centre on, or every table, and the diagram.
import {useMemo} from 'react'
import {renderErdDiagram} from './archify/render.js'
import {erdDiagram, tablesOf, type DatabaseModel, type Table} from './database.js'
import {ListHeading} from './list-heading.js'
import {Name} from './name.js'
import {DiagramPane} from './pane.js'
import {cardIn, itemChange, type PaneCommon} from './view-shared.js'
import {filtered, filtering, picking, type Change, type ViewState} from './view-state.js'
import {nounCount, t} from './words.js'
import {groupBy, GroupTree, type TreeGroup} from './group-tree.js'

/** The table the ERD centres on: the one chosen, else (until one is) the first changed table in a comparison; null for every table. */
function focusOf(database: DatabaseModel, tables: readonly Table[], chosen: string | null | undefined, anyChanged: boolean): string | null {
  if (chosen === undefined) return anyChanged ? (tables.find(table => table.changed)?.id ?? null) : busiest(database, tables)
  return chosen && database.tables.has(chosen) ? chosen : null
}

/**
 * The table the most foreign keys run to or from, where a single revision's ERD opens: its neighbourhood drawn at a
 * readable size says more than every table at a size none can be read at, which stays a choice away.
 */
function busiest(database: DatabaseModel, tables: readonly Table[]): string | null {
  const links = new Map<string, number>()
  for (const {from, to} of database.relations) {
    links.set(from, (links.get(from) ?? 0) + 1)
    links.set(to, (links.get(to) ?? 0) + 1)
  }
  const [best] = tables.filter(table => links.has(table.id)).toSorted((a, b) => (links.get(b.id) ?? 0) - (links.get(a.id) ?? 0))
  return best?.id ?? null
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

/** The tables by the ORM context they belong to, each context's in the order their names sort. */
function tableGroups(tables: readonly Table[]): TreeGroup<Table>[] {
  return groupBy(
    tables,
    table => table.context,
    context => context.replace(/DbContext$/u, '') || t('（無 context）', '(no context)'),
    'c>',
    mine => ({items: mine.toSorted((a, b) => a.label.localeCompare(b.label)), groups: []}),
  )
}

/** Every table, or the tables to centre the ERD on. */
export function TableList({tab, comparing, state, go}: {tab: ErdTab; comparing: boolean; state: ViewState; go: (change: Change) => void}) {
  return (
    <nav className="ad-types" aria-label={t('資料表', 'Tables')}>
      <ListHeading
        comparing={comparing}
        changed={tab.changed}
        total={tab.tables.length}
        title={t('資料表', 'Tables')}
        noun={t('資料表', 'tables')}
        scope={state.tables.scope}
        setScope={scope => go(filtering('tables', {scope}))}
        query={state.tables.query}
        setQuery={query => go(filtering('tables', {query}))}
      >
        {/* Every table at once is a way to draw the ERD, not one of the tables: a switch over the list, as a filter is. */}
        <button
          type="button"
          className="ad-unused-filter"
          aria-pressed={tab.focus === null}
          onClick={() => go(() => ({tableChosen: null}))}
        >
          <span>
            {tab.whole ? t('畫出全部資料表', 'Draw every table') : t('畫出這個範圍的資料表', "Draw this scope's tables")}
            <span className="ad-filter-note">
              {comparing
                ? t('（只列鍵欄位與有變更的欄位）', ' (key and changed columns only)')
                : t('（只列鍵欄位）', ' (key columns only)')}
            </span>
          </span>
        </button>
      </ListHeading>
      {tab.listed.length ? (
        <GroupTree
          groups={tableGroups(tab.listed)}
          items={{
            key: table => table.id,
            changed: table => table.changed,
            row: table => (
              <>
                <Name text={table.label} />
                <span className="ad-entry-route" data-change={itemChange(comparing, table)}>
                  {t(`${table.columns.length} 個欄位`, nounCount(table.columns.length, 'column', 'columns'))}
                </span>
              </>
            ),
            title: table => `${table.label} · ${table.context}`,
            choose: table => go(current => ({tableChosen: table.id, ...picking(table.id)(current)})),
            count: n => t(`${n} 張資料表`, nounCount(n, 'table', 'tables')),
          }}
          chosen={tab.focus}
          comparing={comparing}
          searching={state.tables.query.trim() !== ''}
          label={t('資料表', 'Tables')}
        />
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
  const notes = [
    rest ? t(`另有 ${rest} 張相關的表沒有畫出`, `${rest} related tables not drawn`) : '',
    drawn.omitted ? t(`省略 ${drawn.omitted} 條穿過其他表的線`, `${drawn.omitted} lines through other tables left out`) : '',
  ].filter(Boolean)
  return (
    <DiagramPane
      // A table's neighbourhood is read at a legible size, centred on it; every table at once is an overview, whole.
      fit={tab.focus === null ? 'whole' : 'width'}
      rendered={drawn.rendered}
      edges={drawn.drawn?.diagram.relationships ?? []}
      centre={tab.focus && drawn.drawn ? cardIn(tab.tableOf, tab.focus) : undefined}
      select={cards.select(tab.tableOf)}
      mark={cards.mark(tab.tableOf)}
      onPick={cards.pick(tab.tableOf)}
      nameOf={cards.names(tab.tableOf)}
      controls={notes.length ? <span className="ad-note">{notes.join(t('，', '; '))}</span> : null}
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
