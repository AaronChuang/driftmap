// The pieces of a database model: a column and a foreign key from their rows, and what ties properties and tables.
import type {Column, DatabaseModel, Relation} from './database-model.js'
import type {Row} from './model.js'

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

export function columnOf(column: Row): Column {
  const type = typeof column.data.type === 'string' ? column.data.type : ''
  const before = typeof column.before?.data.type === 'string' ? column.before.data.type : undefined
  return {
    id: column.id,
    label: column.label,
    type,
    previousType: before !== undefined && before !== type ? before : undefined,
    nullable: column.data.nullable === true,
    primaryKey: column.data.primaryKey === true,
    status: column.status,
    properties: [],
  }
}

export function relationOf(row: Row, from: string, to: string): Relation {
  return {
    id: row.id,
    from,
    to,
    columns: strings(row.data.columns),
    principalColumns: strings(row.data.principalColumns),
    status: row.status,
    optional: false,
    identifying: false,
  }
}

/** Each column's properties, and the types and tables they tie together. */
export function mapProperties(model: DatabaseModel, owner: ReadonlyMap<string, string>): void {
  for (const [property, columns] of model.columnsOf) {
    const type = owner.get(property)
    for (const column of columns) {
      const table = model.tableOfColumn.get(column)
      model.tables
        .get(table ?? '')
        ?.columns.find(each => each.id === column)
        ?.properties.push(property)
      if (!type || !table) continue
      model.typesOfTable.set(table, (model.typesOfTable.get(table) ?? new Set()).add(type))
      model.tablesOfType.set(type, (model.tablesOfType.get(type) ?? new Set()).add(table))
    }
  }
}

/** Whether each foreign key is optional or identifying, by its columns; a changed one changes its dependent table. */
export function settleRelations(model: DatabaseModel): void {
  for (const relation of model.relations) {
    const table = model.tables.get(relation.from)
    const columns = table?.columns ?? []
    const keys = relation.columns.map(name => columns.find(column => column.label === name))
    relation.optional = keys.length > 0 && keys.every(column => column?.nullable === true)
    relation.identifying = keys.length > 0 && keys.every(column => column?.primaryKey === true)
    if (relation.status !== 'unchanged' && table) table.changed = true
  }
}
