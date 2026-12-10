// Where data moves in a model's flows, and which entries' flows write a column or a table.
import type {DatabaseModel} from './database.js'
import type {Row} from './model.js'
import {reached, type SequenceModel} from './sequence.js'

/** Where data moves in a flow: between members (`assigns`), into a column (`writes`) or as an ORM write (`persists`). */
export interface Movement {
  id: string
  kind: 'assigns' | 'writes' | 'persists'
  /** The member it happens in. */
  in: string
  from: string
  to: string
  status: string
  operation?: string | undefined
}

/** Every `assigns`, `writes` and `persists` of the model, by the member it happens in. */
export function movementsOf(relationships: readonly Row[]): Map<string, Movement[]> {
  const byMember = new Map<string, Movement[]>()
  const add = (movement: Movement) => byMember.set(movement.in, [...(byMember.get(movement.in) ?? []), movement])
  for (const row of relationships) {
    if (!row.from || !row.to) continue
    if (row.kind === 'assigns' && typeof row.data.in === 'string') {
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
  const properties = new Set(database.tables.get(table)?.columns.flatMap(each => each.properties) ?? [])
  return entriesReaching(flows, movements, properties, database.typesOfTable.get(table) ?? new Set<string>())
}

/** The entries that reach a member writing one of `properties` or persisting one of `types`. */
function entriesReaching(
  flows: SequenceModel,
  movements: Map<string, Movement[]>,
  properties: ReadonlySet<string>,
  types: ReadonlySet<string>,
): string[] {
  const writes = (movement: Movement) =>
    (movement.kind === 'writes' && properties.has(movement.to)) || (movement.kind === 'persists' && types.has(movement.to))
  const writers = new Set([...movements].filter(([, list]) => list.some(writes)).map(([member]) => member))
  if (!writers.size) return []
  return flows.entries.filter(entry => [...reached(flows, entry.id).members].some(member => writers.has(member))).map(entry => entry.id)
}
