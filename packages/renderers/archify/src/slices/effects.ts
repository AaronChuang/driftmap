import {rank} from './flow.js'
import type {Graph} from './graph.js'
import type {Slice} from './slices.js'

/** The APIs whose statements an ORM builds from code, known by their operation and table rather than their text. */
const BUILT = new Set(['exposed', 'sqlalchemy', 'gorm'])

/** What a slice does to one table: the columns it writes, the EF operations on it and raw statements naming it. */
export interface TableEffect {
  table: string
  label: string
  status: string
  columns: {id: string; label: string; status: string; by: string[]}[]
  operations: {name: string; by: string; status: string}[]
}

/**
 * A call that leaves the process: an HTTP request, a sent mail or an awaited call into another service's package, once
 * however many members on the flow make it, with each of them.
 */
export interface External {
  id: string
  label: string
  category: string
  by: string[]
  status: string
}

export interface Effects {
  tables: TableEffect[]
  /**
   * Statements it runs: raw SQL, by the tables it names, or one an ORM builds (`built`), by its operation and table.
   * `candidate`: one of the texts the member it is read from is set to, so the statement may be another of them.
   */
  statements: {id: string; label: string; tables: string[]; by: string; status: string; candidate: boolean; built: boolean}[]
  externals: External[]
}

export function effects(graph: Graph, slice: Slice): Effects {
  const tables = new Map<string, TableEffect>()
  const tableOf = (column: string) => (graph.incoming.get(column) ?? []).find(edge => edge.kind === 'contains')?.from
  const effect = (table: string) => {
    let found = tables.get(table)
    if (!found) {
      const node = graph.nodes.get(table)
      found = {table, label: node?.label ?? table, status: node?.status ?? 'unchanged', columns: [], operations: []}
      tables.set(table, found)
    }
    return found
  }
  const column = (id: string, by: string) => {
    const table = tableOf(id)
    const node = graph.nodes.get(id)
    if (!table || !node) return
    const target = effect(table)
    const known = target.columns.find(item => item.id === id)
    if (known) {
      if (!known.by.includes(by)) known.by.push(by)
    } else target.columns.push({id, label: node.label, status: node.status, by: [by]})
  }
  const statements: Effects['statements'] = []
  const externals = new Map<string, External>()
  for (const member of slice.members) {
    for (const edge of graph.out.get(member) ?? []) {
      if (edge.kind === 'writes') {
        for (const map of graph.out.get(edge.to) ?? []) if (map.kind === 'maps') column(map.to, member)
      } else if (edge.kind === 'persists') {
        // The entity type's mapped columns name its table.
        const tableIds = new Set<string>()
        for (const contains of graph.out.get(edge.to) ?? []) {
          if (contains.kind !== 'contains') continue
          for (const map of graph.out.get(contains.to) ?? []) {
            const table = map.kind === 'maps' ? tableOf(map.to) : undefined
            if (table) tableIds.add(table)
          }
        }
        const name = typeof edge.data.operation === 'string' ? edge.data.operation : 'write'
        for (const table of tableIds) effect(table).operations.push({name, by: member, status: edge.status})
      } else if (edge.kind === 'runs') {
        const node = graph.nodes.get(edge.to)
        if (!node) continue
        const named = Array.isArray(node.data.tables) ? node.data.tables.filter((name): name is string => typeof name === 'string') : []
        statements.push({
          id: node.id,
          label: node.label,
          tables: named,
          by: member,
          status: node.status,
          candidate: node.data.candidate === true,
          built: typeof node.data.api === 'string' && BUILT.has(node.data.api),
        })
      } else if (edge.kind === 'contacts') {
        const node = graph.nodes.get(edge.to)
        if (!node) continue
        const category = typeof node.data.category === 'string' ? node.data.category : 'package'
        const key = `${category}\n${node.label}`
        const known = externals.get(key)
        if (!known) externals.set(key, {id: node.id, label: node.label, category, by: [member], status: node.status})
        else {
          if (!known.by.includes(member)) known.by.push(member)
          // The call stands as changed where any of its makers' calls changed.
          if (rank(node.status) < rank(known.status)) known.status = node.status
        }
      }
    }
  }
  const sorted = [...tables.values()].toSorted((a, b) => a.label.localeCompare(b.label))
  for (const table of sorted) table.columns.sort((a, b) => rank(a.status) - rank(b.status) || a.label.localeCompare(b.label))
  const calls = [...externals.values()].toSorted(
    (a, b) => rank(a.status) - rank(b.status) || a.category.localeCompare(b.category) || a.label.localeCompare(b.label),
  )
  return {tables: sorted, statements, externals: calls}
}
