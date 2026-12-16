// A joined model's database as Archify ERDs: one table and the tables its foreign keys join it to, or every table.
import {changeOf, tableCard} from './erd-entities.js'
import {aroundFocus, overview, type PlacedTable} from './erd-layout.js'
import {hubsOf} from './erd-groups.js'
import type {DatabaseModel} from './database-model.js'
import {drawingLocale, t} from './words.js'

export {buildDatabaseModel, tablesOf, type Column, type DatabaseModel, type Relation, type Table} from './database-model.js'
export {fitErd} from './erd-fit.js'

/** An Archify ERD: what `compileErd` reads. */
export interface ErdDiagram {
  schema_version: 1
  diagram_type: 'erd'
  meta: {title: string; locale: string; legend: {mode: 'hidden'}}
  layout: {mode: 'grid'}
  entities: {
    id: string
    label: string
    sublabel?: string
    tag?: string
    row: number
    col: number
    change?: string
    attributes: {name: string; type?: string; key?: string | string[]; references?: string; change?: string; previousType?: string}[]
  }[]
  relationships: {
    id: string
    from: string
    to: string
    label?: string
    fromCardinality: 'one' | 'many'
    toCardinality: 'one' | 'many'
    toOptional?: boolean
    identifying?: boolean
    change?: string
  }[]
  cards: []
}

export interface DrawnErd {
  diagram: ErdDiagram
  /** The table each card stands for. */
  tableOf: Map<string, string>
  /** How many neighbouring tables are left out. */
  rest: number
}

/**
 * The ERD of one table and the tables its foreign keys join it to: the tables it refers to above it, the tables that
 * refer to it below, every column shown; or, without a focus, every table by context, showing only key columns (and
 * changed ones in a comparison). A foreign key's column names its target only where that table is drawn.
 */
export function erdDiagram(
  model: DatabaseModel,
  focus: string | null,
  {comparing = false, expanded = new Set<string>()}: {comparing?: boolean; expanded?: ReadonlySet<string>} = {},
): DrawnErd | undefined {
  const table = focus === null ? undefined : model.tables.get(focus)
  if (focus !== null && !table) return undefined
  // In the overview, the tables most others refer to keep their keys but not their lines.
  const hubs = table ? new Map<string, number>() : hubsOf(model)
  const {placed, rest} = table ? aroundFocus(model, table, comparing) : {placed: overview(model, hubs), rest: 0}
  const slugOf = new Map(placed.map(({table: each}, index) => [each.id, `t${index}`]))
  const slug = (id: string) => slugOf.get(id) ?? id
  // A table's foreign key to itself is no line between two cards; its column shows it.
  const shown = model.relations.filter(relation => slugOf.has(relation.from) && slugOf.has(relation.to))
  const drawn = shown.filter(relation => relation.from !== relation.to && !hubs.has(relation.to))
  const {references, referenced} = foreignKeys(shown, slug)
  const context = {references, referenced, compact: !table, expanded, comparing, hubs}
  const diagram: ErdDiagram = {
    schema_version: 1,
    diagram_type: 'erd',
    meta: {title: table?.label ?? t('資料表', 'Tables'), locale: drawingLocale(), legend: {mode: 'hidden'}},
    layout: {mode: 'grid'},
    entities: placed.map(({table: each, row, col}: PlacedTable) => tableCard(each, slug(each.id), row, col, context)),
    relationships: drawn.map((relation, index) => ({
      id: `r${index}`,
      from: slug(relation.from),
      to: slug(relation.to),
      fromCardinality: 'many',
      toCardinality: 'one',
      ...(relation.optional ? {toOptional: true} : {}),
      ...(relation.identifying ? {} : {identifying: false}),
      ...changeOf(comparing, relation.status),
    })),
    cards: [],
  }
  return {diagram, tableOf: new Map(placed.map(({table: each}) => [slug(each.id), each.id])), rest}
}

/** What each shown foreign-key column refers to, and the columns referred to, by `table|column`. */
function foreignKeys(
  drawn: readonly DatabaseModel['relations'][number][],
  slug: (id: string) => string,
): {references: Map<string, string>; referenced: Set<string>} {
  const references = new Map<string, string>()
  const referenced = new Set<string>()
  for (const relation of drawn) {
    relation.columns.forEach((name, index) => {
      const target = relation.principalColumns[index]
      if (!target) return
      references.set(`${relation.from}|${name}`, `${slug(relation.to)}.${target}`)
      referenced.add(`${relation.to}|${target}`)
    })
  }
  return {references, referenced}
}
