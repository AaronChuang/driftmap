// Where data moves in a model's flows, and which entries' flows write a column or a table.
import type {DatabaseModel} from './database.js'
import type {Row} from './model.js'
import {reached, type SequenceModel} from './sequence.js'

/**
 * Where data moves in a flow: between members (`assigns`), into a column (`writes`), as an ORM write (`persists`), or
 * through a statement that writes a table (`runs`, its `to` the table's name in lower case).
 */
export interface Movement {
  id: string
  kind: 'assigns' | 'writes' | 'persists' | 'runs'
  /** The member it happens in. */
  in: string
  from: string
  to: string
  status: string
  operation?: string | undefined
}

/** The operations a statement's label or text starts with that write: `UPDATE …`, Exposed's `update orders`. */
const WRITES = new Set(['insert', 'update', 'delete', 'upsert', 'merge', 'replace', 'create', 'save', 'updates'])

/**
 * Every `assigns`, `writes` and `persists` of the model, by the member it happens in, and each table a statement it
 * runs writes.
 */
export function movementsOf(relationships: readonly Row[], entities: readonly Row[] = []): Map<string, Movement[]> {
  const byMember = new Map<string, Movement[]>()
  const statements = new Map(entities.filter(row => row.kind === 'sql').map(row => [row.id, row]))
  const add = (movement: Movement) => byMember.set(movement.in, [...(byMember.get(movement.in) ?? []), movement])
  for (const row of relationships) {
    if (!row.from || !row.to) continue
    const statement = row.kind === 'runs' ? statements.get(row.to) : undefined
    if (statement) {
      const operation = statement.label.trim().split(/\s+/u)[0]?.toLowerCase() ?? ''
      if (!WRITES.has(operation)) continue
      const tables = Array.isArray(statement.data.tables) ? statement.data.tables.filter(name => typeof name === 'string') : []
      for (const table of tables) {
        add({id: `${row.id}:${table}`, kind: 'runs', in: row.from, from: row.from, to: table.toLowerCase(), status: row.status, operation})
      }
    } else if (row.kind === 'assigns' && typeof row.data.in === 'string') {
      add({id: row.id, kind: 'assigns', in: row.data.in, from: row.from, to: row.to, status: row.status})
    } else if (row.kind === 'writes' || row.kind === 'persists') {
      add({
        id: row.id,
        kind: row.kind,
        in: row.from,
        from: row.from,
        to: row.to,
        status: row.status,
        operation: typeof row.data.operation === 'string' ? row.data.operation : undefined,
      })
    }
  }
  return byMember
}

/**
 * The entries whose flow writes `column`: they reach a member that writes a property mapped to it, or an ORM write
 * of a type whose properties map to its table.
 */
export function entriesWriting(
  flows: SequenceModel,
  database: DatabaseModel,
  movements: Map<string, Movement[]>,
  column: string,
): string[] {
  const table = database.tableOfColumn.get(column)
  const properties = new Set(database.tables.get(table ?? '')?.columns.find(each => each.id === column)?.properties ?? [])
  return entriesReaching(flows, movements, properties, database.typesOfTable.get(table ?? '') ?? new Set<string>())
}

/** The entries whose flow writes any column of `table`, the same way as `entriesWriting`. */
export function entriesWritingTable(
  flows: SequenceModel,
  database: DatabaseModel,
  movements: Map<string, Movement[]>,
  table: string,
): string[] {
  const found = database.tables.get(table)
  const properties = new Set(found?.columns.flatMap(each => each.properties) ?? [])
  const names = new Set(found ? [found.label.toLowerCase(), found.label.split('.').at(-1)?.toLowerCase() ?? ''] : [])
  return entriesReaching(flows, movements, properties, database.typesOfTable.get(table) ?? new Set<string>(), names)
}

/** The entries that reach a member writing one of `properties` or persisting one of `types`. */
function entriesReaching(
  flows: SequenceModel,
  movements: Map<string, Movement[]>,
  properties: ReadonlySet<string>,
  types: ReadonlySet<string>,
  tables: ReadonlySet<string> = new Set(),
): string[] {
  const writes = (movement: Movement) =>
    (movement.kind === 'writes' && properties.has(movement.to)) ||
    (movement.kind === 'persists' && types.has(movement.to)) ||
    (movement.kind === 'runs' && tables.has(movement.to.split('.').at(-1) ?? movement.to))
  const writers = new Set([...movements].filter(([, list]) => list.some(writes)).map(([member]) => member))
  if (!writers.size) return []
  return flows.entries.filter(entry => [...reached(flows, entry.id).members].some(member => writers.has(member))).map(entry => entry.id)
}
