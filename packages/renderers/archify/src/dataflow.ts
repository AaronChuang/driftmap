import type {DatabaseModel} from './database.js'
import type {Row} from './model.js'
import {reached, type SequenceModel} from './sequence.js'
import {drawingLocale, t} from './words.js'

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

/** An Archify data-flow diagram: what `compileDataflow` reads. */
export interface DataflowDiagram {
  schema_version: 1
  diagram_type: 'dataflow'
  meta: {title: string; output: string; locale: string; legend: {mode: 'hidden'}}
  stages: {label: string}[]
  nodes: {id: string; type: string; label: string; sublabel?: string; stage: number; row: number; width: number; change?: string}[]
  flows: {id: string; from: string; to: string; label: string; variant?: string; change?: string}[]
  cards: []
}

export interface DrawnDataflow {
  diagram: DataflowDiagram
  /** The type or table each node stands for. */
  subjectOf: Map<string, string>
  /** How many nodes went into "其他" boxes, and how many flows run back (a response filled from an entity). */
  folded: number
  backward: number
}

/** The stages' names, from where data comes in to the tables it lands in. */
const stages = () => [t('來源', 'Source'), t('處理', 'Processing'), t('實體', 'Entities'), t('資料表', 'Tables')]
/** Archify places at most five rows in a stage. */
const rowLimit = 5

/**
 * Where an entry's flow puts data: the values moving from type to type (request and DTO properties into entity
 * properties), and the columns the entity properties it writes map to, by table, with the ORM writes (`Add`, `Update`)
 * on them. Types that only give values are sources, types mapped to tables are entities, the rest process; a stage
 * shows its busiest five (changed ones first in a comparison) and folds the rest into one box. Movements that run
 * back to an earlier stage are left out and counted.
 */
export function dataflowDiagram(
  flows: SequenceModel,
  database: DatabaseModel,
  movements: Map<string, Movement[]>,
  labels: (id: string) => string,
  typeStatus: (id: string) => string,
  entry: string,
  {comparing = false}: {comparing?: boolean} = {},
): DrawnDataflow | undefined {
  if (!flows.byId.has(entry)) return undefined
  const members = reached(flows, entry).members
  // Edges between subjects (types and tables): what moves along them, and whether any of it changed.
  const edges = new Map<string, {from: string; to: string; names: Set<string>; changed: boolean; variant?: string | undefined}>()
  const add = (from: string | undefined, to: string | undefined, name: string, status: string, variant?: string) => {
    if (!from || !to || from === to) return
    const key = `${from}->${to}`
    const edge = edges.get(key) ?? {from, to, names: new Set<string>(), changed: false, variant}
    edge.names.add(name)
    if (status !== 'unchanged') edge.changed = true
    edges.set(key, edge)
  }
  for (const member of members) {
    for (const movement of movements.get(member) ?? []) {
      if (movement.kind === 'assigns') {
        add(flows.owner.get(movement.from), flows.owner.get(movement.to), labels(movement.to), movement.status)
      } else if (movement.kind === 'writes') {
        for (const column of database.columnsOf.get(movement.to) ?? []) {
          add(flows.owner.get(movement.to), database.tableOfColumn.get(column), labels(column), movement.status)
        }
      } else {
        for (const table of database.tablesOfType.get(movement.to) ?? []) {
          add(movement.to, table, movement.operation ?? t('寫入', 'write'), movement.status, 'emphasis')
        }
      }
    }
  }
  if (!edges.size) return undefined

  const stageOf = (subject: string) => {
    if (database.tables.has(subject)) return 3
    if (database.tablesOfType.has(subject)) return 2
    return [...edges.values()].some(edge => edge.to === subject) ? 1 : 0
  }
  let backward = 0
  const forward = [...edges.values()].filter(edge => {
    const ahead = stageOf(edge.from) < stageOf(edge.to)
    if (!ahead) backward++
    return ahead
  })
  const weight = new Map<string, number>()
  const changed = new Set<string>()
  for (const edge of forward) {
    for (const end of [edge.from, edge.to]) {
      weight.set(end, (weight.get(end) ?? 0) + edge.names.size)
      if (edge.changed) changed.add(end)
    }
  }
  for (const subject of weight.keys()) {
    const status = database.tables.get(subject)?.status ?? typeStatus(subject)
    if (status !== 'unchanged' || database.tables.get(subject)?.changed) changed.add(subject)
  }
  // Each stage's busiest subjects, the rest folded into one node.
  const nodeOf = new Map<string, string>()
  const nodes: DataflowDiagram['nodes'] = []
  const subjectOf = new Map<string, string>()
  let folded = 0
  const used = stages().map((_, stage) => [...weight.keys()].filter(subject => stageOf(subject) === stage))
  const kept = used.map(list =>
    list.sort(
      (a, b) =>
        (comparing ? Number(changed.has(b)) - Number(changed.has(a)) : 0) ||
        weight.get(b)! - weight.get(a)! ||
        labels(a).localeCompare(labels(b)),
    ),
  )
  // Empty stages are dropped: Archify draws two to five.
  const present = kept.map((list, stage) => (list.length ? stage : -1)).filter(stage => stage >= 0)
  if (present.length < 2) return undefined
  for (const stage of present) {
    const list = kept[stage]!
    const shown = list.length > rowLimit ? list.slice(0, rowLimit - 1) : list
    const column = present.indexOf(stage)
    shown.forEach((subject, row) => {
      const id = `n${nodes.length}`
      nodeOf.set(subject, id)
      subjectOf.set(id, subject)
      const table = database.tables.get(subject)
      nodes.push({
        id,
        type: table ? 'database' : stage === 0 ? 'frontend' : 'backend',
        ...fitted(labels(subject)),
        ...(table ? {sublabel: table.context.replace(/DbContext$/u, '')} : {}),
        stage: column,
        row,
        ...(comparing && changed.has(subject) ? {change: 'modified'} : {}),
      })
    })
    if (list.length > shown.length) {
      const id = `n${nodes.length}`
      const rest = list.slice(shown.length)
      folded += rest.length
      for (const subject of rest) nodeOf.set(subject, id)
      nodes.push({
        id,
        type: stage === 3 ? 'database' : 'backend',
        ...fitted(t(`其他 ${rest.length} 個`, `${rest.length} others`)),
        stage: column,
        row: shown.length,
      })
    }
  }
  // Edges between the same two nodes (folded ones) join.
  const joined = new Map<string, {from: string; to: string; names: Set<string>; changed: boolean; variant?: string | undefined}>()
  for (const edge of forward) {
    const from = nodeOf.get(edge.from)
    const to = nodeOf.get(edge.to)
    if (!from || !to || from === to) continue
    const key = `${from}->${to}`
    const known = joined.get(key)
    if (known) {
      for (const name of edge.names) known.names.add(name)
      known.changed ||= edge.changed
      known.variant ??= edge.variant
    } else joined.set(key, {...edge, from, to, names: new Set(edge.names)})
  }
  const diagram: DataflowDiagram = {
    schema_version: 1,
    diagram_type: 'dataflow',
    meta: {title: labels(entry), output: 'dataflow.html', locale: drawingLocale(), legend: {mode: 'hidden'}},
    stages: present.map(stage => ({label: stages()[stage]!})),
    nodes,
    flows: [...joined.values()].map((edge, index) => ({
      id: `f${index}`,
      from: edge.from,
      to: edge.to,
      label: named([...edge.names]),
      ...(edge.variant ? {variant: edge.variant} : {}),
      ...(comparing && edge.changed ? {change: 'modified'} : {}),
    })),
    cards: [],
  }
  return {diagram, subjectOf, folded, backward}
}

/** Archify's stage band is 168 wide; a node's default is 112. */
const widest = 150
/** A name's width in Archify's node label type, roughly: wide characters count double. */
const textWidth = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e80 ? 13 : 7), 0)

/** A node's label and a width that holds it, the label shortened with an ellipsis where even the widest won't. */
function fitted(label: string): {label: string; width: number} {
  const width = textWidth(label) + 28
  if (width <= widest) return {label, width: Math.max(112, width)}
  let short = label
  while (short.length > 1 && textWidth(`${short}…`) + 28 > widest) short = short.slice(0, -1)
  return {label: `${short}…`, width: widest}
}

/**
 * Draws a data-flow diagram with `render`, made to fit: its flow labels as written, then each a single name or a
 * count, then counts alone; then, while Archify reports a flow crossing a node or a label overlapping, that flow is
 * left out. Throws what is left when nothing more can be left out.
 */
export function fitDataflow(diagram: DataflowDiagram, render: (diagram: DataflowDiagram) => string): {svg: string; omitted: number} {
  const counted = (label: string) => t(`${countOf(label)} 項`, `${countOf(label)} fields`)
  const attempts: ((label: string) => string)[] = [
    label => label,
    label => (many.test(label) || textWidth(label) > 84 ? counted(label) : label),
    counted,
  ]
  let last: unknown
  for (const relabel of attempts) {
    const current = {...diagram, flows: diagram.flows.map(flow => ({...flow, label: relabel(flow.label)}))}
    try {
      return {svg: render(structuredClone(current)), omitted: 0}
    } catch (error) {
      last = error
    }
  }
  const current = {...diagram, flows: diagram.flows.map(flow => ({...flow, label: counted(flow.label)}))}
  for (let omitted = 1; omitted <= 10; omitted++) {
    const messages = ((last as {archifyDiagnostics?: {message?: string}[]}).archifyDiagnostics ?? []).map(each => each.message ?? '')
    const crossing = messages.map(message => /id "([^"]+)" "[^"]+" -> "[^"]+" crosses node/u.exec(message)?.[1]).find(Boolean)
    const label = messages.map(message => /^Labels? "[^"]+"(?: and "([^"]+)" overlap| overlaps node)/u.exec(message)).find(Boolean)
    const overlapping = label ? (label[1] ?? /^Labels? "([^"]+)"/u.exec(label[0])?.[1]) : undefined
    const index = crossing
      ? current.flows.findIndex(flow => flow.id === crossing)
      : overlapping
        ? current.flows.findLastIndex(flow => flow.label === overlapping)
        : -1
    if (index < 0) break
    current.flows.splice(index, 1)
    try {
      return {svg: render(structuredClone(current)), omitted}
    } catch (error) {
      last = error
    }
  }
  throw last
}

/** What moves along a flow, in a few words: one name, or the first and how many in all. */
function named(names: string[]): string {
  const sorted = names.sort((a, b) => a.localeCompare(b))
  return sorted.length === 1 ? sorted[0]! : t(`${sorted[0]} 等 ${sorted.length} 個`, `${sorted[0]} and ${sorted.length - 1} more`)
}

/** A label `named` wrote for several names. */
const many = / 等 \d+ 個$| and \d+ more$/u

/** How many names a flow's label stands for. */
function countOf(label: string): number {
  const chinese = /等 (\d+) 個$/u.exec(label)?.[1]
  if (chinese) return Number(chinese)
  const english = / and (\d+) more$/u.exec(label)?.[1]
  return english ? Number(english) + 1 : 1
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
  const writers = new Set<string>()
  for (const [member, list] of movements) {
    if (
      list.some(
        movement => (movement.kind === 'writes' && properties.has(movement.to)) || (movement.kind === 'persists' && types.has(movement.to)),
      )
    ) {
      writers.add(member)
    }
  }
  if (!writers.size) return []
  return flows.entries.filter(entry => [...reached(flows, entry.id).members].some(member => writers.has(member))).map(entry => entry.id)
}
