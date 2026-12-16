// An ERD's table cards: their columns, keys first, and what each foreign key refers to.
import type {Column, Table} from './database-model.js'
import type {ErdDiagram} from './database.js'
import {nounCount, t} from './words.js'

export interface CardContext {
  /** Each drawn foreign-key column's target, `t3.Id`, by `table|column`. */
  references: ReadonlyMap<string, string>
  /** The columns a drawn foreign key refers to, by `table|column`, which a compact card keeps. */
  referenced: ReadonlySet<string>
  /** Whether cards show only their key columns (and changed ones in a comparison), and the tables shown whole. */
  compact: boolean
  expanded: ReadonlySet<string>
  comparing: boolean
  /** The tables whose lines are left out of an overview, with how many tables refer to them. */
  hubs: ReadonlyMap<string, number>
}

/** A status as a change, in a comparison. */
export const changeOf = (comparing: boolean, status: string): {change?: string} =>
  comparing && status !== 'unchanged' ? {change: status} : {}

/** A table's card at `row`, `col`, as `id`. */
export function tableCard(table: Table, id: string, row: number, col: number, context: CardContext): ErdDiagram['entities'][number] {
  const {references, referenced, compact, expanded, comparing, hubs} = context
  const keyed = (column: Column) => {
    const reference = references.get(`${table.id}|${column.label}`)
    const keys = [...(column.primaryKey ? ['pk'] : []), ...(reference ? ['fk'] : [])]
    return {keys, reference}
  }
  const columns = [...table.columns]
    .toSorted((a, b) => keyRank(keyed(a).keys) - keyRank(keyed(b).keys))
    .filter(
      column =>
        !compact ||
        expanded.has(table.id) ||
        keyed(column).keys.length > 0 ||
        referenced.has(`${table.id}|${column.label}`) ||
        (comparing && column.status !== 'unchanged'),
    )
  return {
    id,
    label: table.label,
    ...sublabelOf(table, columns.length, hubs.get(table.id)),
    row,
    col,
    ...(comparing && table.status === 'unchanged' && table.changed ? {change: 'modified'} : changeOf(comparing, table.status)),
    attributes: columns.map(column => {
      const {keys, reference} = keyed(column)
      return {
        name: column.label,
        ...(column.type ? {type: column.type} : {}),
        ...(keys.length ? {key: keyOf(keys)} : {}),
        ...(reference ? {references: reference} : {}),
        ...changeOf(comparing, column.status),
        ...(comparing && column.previousType ? {previousType: column.previousType} : {}),
      }
    }),
  }
}

/** Key columns first: primary keys, then foreign keys, then the rest in their order. */
function keyRank(keys: readonly string[]): number {
  if (keys.includes('pk')) return 0
  return keys.includes('fk') ? 1 : 2
}

/** One key as itself, several as a list. */
function keyOf(keys: string[]): string | string[] {
  const [only] = keys
  return keys.length === 1 && only !== undefined ? only : keys
}

/** A card's second line: how many tables refer to a table whose lines are left out, and how many columns a short card has. */
function sublabelOf(table: Table, shown: number, referrers: number | undefined): {sublabel?: string} {
  const parts = [
    referrers === undefined ? '' : t(`被 ${referrers} 張表參照`, `Referred to by ${nounCount(referrers, 'table', 'tables')}`),
    shown < table.columns.length ? t(`${table.columns.length} 個欄位`, nounCount(table.columns.length, 'column', 'columns')) : '',
  ].filter(Boolean)
  return parts.length ? {sublabel: parts.join(' · ')} : {}
}
