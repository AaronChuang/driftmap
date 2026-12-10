// The database a joined model describes: its tables and columns, the foreign keys between them, and which types and
// properties map to them.
import {columnOf, mapProperties, relationOf, settleRelations} from './database-parts.js'
import type {Row} from './model.js'

export interface Column {
  id: string
  label: string
  type: string
  /** The Before version's type, when it changed. */
  previousType?: string | undefined
  nullable: boolean
  primaryKey: boolean
  status: string
  /** The properties mapped to it. */
  properties: string[]
}

export interface Table {
  id: string
  label: string
  /** The ORM context it belongs to (`ShopDbContext`). */
  context: string
  status: string
  columns: Column[]
  /** Whether it, a column or a relation from it changed. */
  changed: boolean
}

/** A foreign key: the dependent table `from` refers to the principal table `to`. */
export interface Relation {
  id: string
  from: string
  to: string
  columns: string[]
  principalColumns: string[]
  status: string
  /** Every foreign-key column accepts null, so a dependent row may have no principal. */
  optional: boolean
  /** Every foreign-key column is part of the dependent's primary key: the dependent can't exist apart from it. */
  identifying: boolean
}

export interface DatabaseModel {
  tables: Map<string, Table>
  relations: Relation[]
  /** The columns each property maps to. */
  columnsOf: Map<string, string[]>
  /** The table each column belongs to. */
  tableOfColumn: Map<string, string>
  /** The types whose properties map to each table, and the tables each type maps to. */
  typesOfTable: Map<string, Set<string>>
  tablesOfType: Map<string, Set<string>>
}

/** The tables, columns and foreign keys of a joined model, and which types and properties map to them. */
export function buildDatabaseModel(entities: readonly Row[], relationships: readonly Row[]): DatabaseModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const tables = new Map<string, Table>()
  for (const row of entities) {
    if (row.kind !== 'table') continue
    const context = typeof row.data.context === 'string' ? row.data.context : ''
    tables.set(row.id, {id: row.id, label: row.label, context, status: row.status, columns: [], changed: row.status !== 'unchanged'})
  }
  const tableOfColumn = new Map<string, string>()
  const owner = new Map<string, string>()
  const columnsOf = new Map<string, string[]>()
  const relations: Relation[] = []
  for (const row of relationships) {
    const {from, to} = row
    if (!from || !to) continue
    const table = tables.get(from)
    const column = byId.get(to)
    if (row.kind === 'contains' && table && column?.kind === 'column') {
      table.columns.push(columnOf(column))
      tableOfColumn.set(column.id, table.id)
      if (column.status !== 'unchanged') table.changed = true
    } else if (row.kind === 'contains' && byId.get(from)?.kind === 'type') owner.set(to, from)
    else if (row.kind === 'maps') columnsOf.set(from, [...(columnsOf.get(from) ?? []), to])
    else if (row.kind === 'relation' && table && tables.has(to)) relations.push(relationOf(row, from, to))
  }
  const model: DatabaseModel = {tables, relations, columnsOf, tableOfColumn, typesOfTable: new Map(), tablesOfType: new Map()}
  mapProperties(model, owner)
  settleRelations(model)
  return model
}

/** The tables, by context, in a comparison the changed ones first. */
export function tablesOf(model: DatabaseModel, comparing: boolean): Table[] {
  return [...model.tables.values()].toSorted(
    (a, b) =>
      (comparing ? Number(b.changed) - Number(a.changed) : 0) ||
      a.context.localeCompare(b.context) ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  )
}
