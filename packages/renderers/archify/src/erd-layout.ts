// Where an ERD's tables stand: around a focus, or all of them by context.
import {erdOverviewColumns, erdRowLimit} from './constants.js'
import {tablesOf, type DatabaseModel, type Table} from './database-model.js'

export interface PlacedTable {
  table: Table
  row: number
  col: number
}

/**
 * One table and the tables its foreign keys join it to: the tables it refers to above it, the tables that refer to it
 * below, at most five to a row, centred on it; with how many are left out.
 */
export function aroundFocus(model: DatabaseModel, focus: Table, comparing: boolean): {placed: PlacedTable[]; rest: number} {
  const unique = (ids: string[]) => [...new Set(ids)]
  const above = unique(
    model.relations.filter(relation => relation.from === focus.id && relation.to !== focus.id).map(relation => relation.to),
  )
  const below = unique(
    model.relations.filter(relation => relation.to === focus.id && relation.from !== focus.id).map(relation => relation.from),
  )
  const order = (ids: string[]) =>
    ids
      .flatMap(id => model.tables.get(id) ?? [])
      .toSorted((a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label))
  let rest = 0
  const kept = (list: Table[]) => {
    rest += Math.max(0, list.length - erdRowLimit)
    return list.slice(0, erdRowLimit)
  }
  const width = Math.max(1, Math.min(erdRowLimit, Math.max(above.length, below.length)))
  const centre = Math.floor((width - 1) / 2)
  const placed: PlacedTable[] = []
  const band = (list: Table[], row: number) => {
    const start = centre - Math.floor((list.length - 1) / 2)
    for (const [index, each] of list.entries()) placed.push({table: each, row, col: Math.max(0, start + index)})
  }
  const top = kept(order(above))
  band(top, 0)
  placed.push({table: focus, row: top.length ? 1 : 0, col: centre})
  band(kept(order(below)), top.length ? 2 : 1)
  return {placed, rest}
}

/** Every table, a row per context, at most six to a row. */
export function overview(model: DatabaseModel): PlacedTable[] {
  const placed: PlacedTable[] = []
  let row = 0
  let context: string | undefined
  let col = 0
  for (const table of tablesOf(model, false)) {
    if (context !== undefined && (table.context !== context || col === erdOverviewColumns)) {
      row++
      col = 0
    }
    context = table.context
    placed.push({table, row, col: col++})
  }
  return placed
}
