import type {Row} from './model.js'
import {drawingLocale, t} from './words.js'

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

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/** The tables, columns and foreign keys of a joined model, and which types and properties map to them. */
export function buildDatabaseModel(entities: readonly Row[], relationships: readonly Row[]): DatabaseModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const tables = new Map<string, Table>()
  for (const row of entities) {
    if (row.kind !== 'table') continue
    tables.set(row.id, {
      id: row.id,
      label: row.label,
      context: typeof row.data.context === 'string' ? row.data.context : '',
      status: row.status,
      columns: [],
      changed: row.status !== 'unchanged',
    })
  }
  const tableOfColumn = new Map<string, string>()
  const owner = new Map<string, string>()
  const columnsOf = new Map<string, string[]>()
  const relations: Relation[] = []
  for (const row of relationships) {
    if (!row.from || !row.to) continue
    if (row.kind === 'contains') {
      const table = tables.get(row.from)
      const column = byId.get(row.to)
      if (table && column?.kind === 'column') {
        const type = typeof column.data.type === 'string' ? column.data.type : ''
        const before = column.before && typeof column.before.data.type === 'string' ? column.before.data.type : undefined
        table.columns.push({
          id: column.id,
          label: column.label,
          type,
          previousType: before !== undefined && before !== type ? before : undefined,
          nullable: column.data.nullable === true,
          primaryKey: column.data.primaryKey === true,
          status: column.status,
          properties: [],
        })
        tableOfColumn.set(column.id, table.id)
        if (column.status !== 'unchanged') table.changed = true
      } else if (byId.get(row.from)?.kind === 'type') owner.set(row.to, row.from)
    } else if (row.kind === 'maps') {
      columnsOf.set(row.from, [...(columnsOf.get(row.from) ?? []), row.to])
    } else if (row.kind === 'relation' && tables.has(row.from) && tables.has(row.to)) {
      relations.push({
        id: row.id,
        from: row.from,
        to: row.to,
        columns: strings(row.data.columns),
        principalColumns: strings(row.data.principalColumns),
        status: row.status,
        optional: false,
        identifying: false,
      })
    }
  }
  const typesOfTable = new Map<string, Set<string>>()
  const tablesOfType = new Map<string, Set<string>>()
  for (const [property, columns] of columnsOf) {
    const type = owner.get(property)
    for (const column of columns) {
      const table = tableOfColumn.get(column)
      tables
        .get(table ?? '')
        ?.columns.find(each => each.id === column)
        ?.properties.push(property)
      if (!type || !table) continue
      typesOfTable.set(table, (typesOfTable.get(table) ?? new Set()).add(type))
      tablesOfType.set(type, (tablesOfType.get(type) ?? new Set()).add(table))
    }
  }
  for (const relation of relations) {
    const columns = tables.get(relation.from)?.columns ?? []
    const keys = relation.columns.map(name => columns.find(column => column.label === name))
    relation.optional = keys.length > 0 && keys.every(column => column?.nullable === true)
    relation.identifying = keys.length > 0 && keys.every(column => column?.primaryKey === true)
    if (relation.status !== 'unchanged') {
      const table = tables.get(relation.from)
      if (table) table.changed = true
    }
  }
  return {tables, relations, columnsOf, tableOfColumn, typesOfTable, tablesOfType}
}

/** The tables, by context, in a comparison the changed ones first. */
export function tablesOf(model: DatabaseModel, comparing: boolean): Table[] {
  return [...model.tables.values()].sort(
    (a, b) =>
      (comparing ? Number(b.changed) - Number(a.changed) : 0) ||
      a.context.localeCompare(b.context) ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  )
}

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

/** At most this many tables in a row of the focus diagram, and in the overview. */
const rowLimit = 5
const overviewColumns = 6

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
  const placed: {table: Table; row: number; col: number}[] = []
  let rest = 0
  let compact = false
  if (focus) {
    const table = model.tables.get(focus)
    if (!table) return undefined
    const above = unique(model.relations.filter(relation => relation.from === focus && relation.to !== focus).map(relation => relation.to))
    const below = unique(
      model.relations.filter(relation => relation.to === focus && relation.from !== focus).map(relation => relation.from),
    )
    const order = (ids: string[]) =>
      ids
        .map(id => model.tables.get(id)!)
        .sort((a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label))
    const kept = (list: Table[]) => {
      rest += Math.max(0, list.length - rowLimit)
      return list.slice(0, rowLimit)
    }
    const width = Math.max(1, Math.min(rowLimit, Math.max(above.length, below.length)))
    const centre = Math.floor((width - 1) / 2)
    const band = (list: Table[], row: number) => {
      const start = centre - Math.floor((list.length - 1) / 2)
      list.forEach((each, index) => placed.push({table: each, row, col: Math.max(0, start + index)}))
    }
    const top = kept(order(above))
    band(top, 0)
    placed.push({table, row: top.length ? 1 : 0, col: centre})
    band(kept(order(below)), top.length ? 2 : 1)
  } else {
    compact = true
    let row = 0
    let context: string | undefined
    let col = 0
    for (const table of tablesOf(model, false)) {
      if (context !== undefined && (table.context !== context || col === overviewColumns)) {
        row++
        col = 0
      }
      context = table.context
      placed.push({table, row, col: col++})
    }
  }
  const slugOf = new Map(placed.map(({table}, index) => [table.id, `t${index}`]))
  const tableOf = new Map(placed.map(({table}) => [slugOf.get(table.id)!, table.id]))
  const drawn = model.relations.filter(relation => slugOf.has(relation.from) && slugOf.has(relation.to))
  const references = new Map<string, string>()
  // The columns a drawn foreign key refers to, which a compact table keeps.
  const referenced = new Set<string>()
  for (const relation of drawn) {
    relation.columns.forEach((name, index) => {
      const target = relation.principalColumns[index]
      if (!target) return
      references.set(`${relation.from}|${name}`, `${slugOf.get(relation.to)}.${target}`)
      referenced.add(`${relation.to}|${target}`)
    })
  }
  const changeOf = (status: string): {change?: string} => (comparing && status !== 'unchanged' ? {change: status} : {})
  const diagram: ErdDiagram = {
    schema_version: 1,
    diagram_type: 'erd',
    meta: {
      title: focus ? (model.tables.get(focus)?.label ?? t('資料表', 'Tables')) : t('資料表', 'Tables'),
      locale: drawingLocale(),
      legend: {mode: 'hidden'},
    },
    layout: {mode: 'grid'},
    entities: placed.map(({table, row, col}) => {
      const keyed = (column: Column) => {
        const reference = references.get(`${table.id}|${column.label}`)
        const keys = [...(column.primaryKey ? ['pk'] : []), ...(reference ? ['fk'] : [])]
        return {keys, reference}
      }
      const columns = [...table.columns]
        .sort((a, b) => rank(keyed(a).keys) - rank(keyed(b).keys))
        .filter(
          column =>
            !compact ||
            expanded.has(table.id) ||
            keyed(column).keys.length ||
            referenced.has(`${table.id}|${column.label}`) ||
            (comparing && column.status !== 'unchanged'),
        )
      return {
        id: slugOf.get(table.id)!,
        label: table.label,
        ...(columns.length < table.columns.length
          ? {sublabel: t(`${table.columns.length} 個欄位`, `${table.columns.length} columns`)}
          : {}),
        row,
        col,
        ...(comparing && table.status === 'unchanged' && table.changed ? {change: 'modified'} : changeOf(table.status)),
        attributes: columns.map(column => {
          const {keys, reference} = keyed(column)
          return {
            name: column.label,
            ...(column.type ? {type: column.type} : {}),
            ...(keys.length ? {key: keys.length === 1 ? keys[0]! : keys} : {}),
            ...(reference ? {references: reference} : {}),
            ...changeOf(column.status),
            ...(comparing && column.previousType ? {previousType: column.previousType} : {}),
          }
        }),
      }
    }),
    relationships: drawn.map((relation, index) => ({
      id: `r${index}`,
      from: slugOf.get(relation.from)!,
      to: slugOf.get(relation.to)!,
      fromCardinality: 'many',
      toCardinality: 'one',
      ...(relation.optional ? {toOptional: true} : {}),
      ...(relation.identifying ? {} : {identifying: false}),
      ...changeOf(relation.status),
    })),
    cards: [],
  }
  return {diagram, tableOf, rest}
}

/** Key columns first: primary keys, then foreign keys, then the rest in their order. */
const rank = (keys: string[]) => (keys.includes('pk') ? 0 : keys.includes('fk') ? 1 : 2)

const unique = (ids: string[]) => [...new Set(ids)]

/**
 * Draws the ERD `make` builds with `render`, made to fit: a compact table whose side holds more relationship ends than
 * its height has room for shows every column, which makes it taller. Throws what is left otherwise.
 */
export function fitErd(
  make: (expanded: ReadonlySet<string>) => DrawnErd,
  render: (diagram: ErdDiagram) => string,
): {svg: string; drawn: DrawnErd} {
  const expanded = new Set<string>()
  for (;;) {
    const drawn = make(expanded)
    try {
      return {svg: render(structuredClone(drawn.diagram)), drawn}
    } catch (error) {
      const crowded = ((error as {archifyDiagnostics?: {code?: string; evidence?: {entity?: string}}[]}).archifyDiagnostics ?? [])
        .filter(each => each.code === 'layout/marker-capacity')
        .map(each => drawn.tableOf.get(each.evidence?.entity ?? ''))
        .filter((table): table is string => table !== undefined && !expanded.has(table))
      if (!crowded.length) throw error
      for (const table of crowded) expanded.add(table)
    }
  }
}
