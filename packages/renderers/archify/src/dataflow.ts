// An entry's flow as an Archify data-flow diagram: the values it moves from type to type and the columns it writes.
import {dataflowStages} from './constants.js'
import type {DatabaseModel} from './database.js'
import {named} from './dataflow-labels.js'
import type {Movement} from './dataflow-moves.js'
import {joinEdges, layNodes, type SubjectEdge} from './dataflow-nodes.js'
import {reached, type SequenceModel} from './sequence.js'
import {drawingLocale, t} from './words.js'

export {fitDataflow} from './dataflow-fit.js'
export {entriesWriting, entriesWritingTable, movementsOf, type Movement} from './dataflow-moves.js'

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
  const edges = subjectEdges(flows, database, movements, labels, entry)
  if (!edges.length) return undefined
  const stageOf = (subject: string) => stageOfSubject(database, edges, subject)
  const forward = edges.filter(edge => stageOf(edge.from) < stageOf(edge.to))
  const {weight, changed} = weigh(forward, database, typeStatus)
  const order = (a: string, b: string) =>
    (comparing ? Number(changed.has(b)) - Number(changed.has(a)) : 0) ||
    (weight.get(b) ?? 0) - (weight.get(a) ?? 0) ||
    labels(a).localeCompare(labels(b))
  const kept = stages().map((_, stage) => [...weight.keys()].filter(subject => stageOf(subject) === stage).toSorted(order))
  // Empty stages are dropped: Archify draws two to five.
  const present = kept.flatMap((list, stage) => (list.length ? [stage] : []))
  if (present.length < 2) return undefined
  const laid = layNodes({kept, present, database, labels, changed, comparing})
  const names = stages()
  const diagram: DataflowDiagram = {
    schema_version: 1,
    diagram_type: 'dataflow',
    meta: {title: labels(entry), output: 'dataflow.html', locale: drawingLocale(), legend: {mode: 'hidden'}},
    stages: present.map(stage => ({label: names[stage] ?? ''})),
    nodes: laid.nodes,
    flows: joinEdges(forward, laid.nodeOf).map((edge, index) => ({
      id: `f${index}`,
      from: edge.from,
      to: edge.to,
      label: named([...edge.names]),
      ...(edge.variant ? {variant: edge.variant} : {}),
      ...(comparing && edge.changed ? {change: 'modified'} : {}),
    })),
    cards: [],
  }
  return {diagram, subjectOf: laid.subjectOf, folded: laid.folded, backward: edges.length - forward.length}
}

/** The edges between subjects (types and tables) the entry's flow moves data along, with what moves and whether it changed. */
function subjectEdges(
  flows: SequenceModel,
  database: DatabaseModel,
  movements: Map<string, Movement[]>,
  labels: (id: string) => string,
  entry: string,
): SubjectEdge[] {
  const edges = new Map<string, SubjectEdge>()
  const add = (from: string | undefined, to: string | undefined, name: string, status: string, variant?: string) => {
    if (!from || !to || from === to) return
    const edge = edges.get(`${from}->${to}`) ?? {from, to, names: new Set<string>(), changed: false, variant}
    edge.names.add(name)
    if (status !== 'unchanged') edge.changed = true
    edges.set(`${from}->${to}`, edge)
  }
  for (const member of reached(flows, entry).members) {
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
  return [...edges.values()]
}

/** A subject's stage: a table, an entity mapped to one, a type something moves into, or a source. */
function stageOfSubject(database: DatabaseModel, edges: readonly SubjectEdge[], subject: string): number {
  if (database.tables.has(subject)) return dataflowStages.tables
  if (database.tablesOfType.has(subject)) return dataflowStages.entities
  return edges.some(edge => edge.to === subject) ? dataflowStages.processing : dataflowStages.source
}

/** How much moves through each subject, and which subjects changed or carry a change. */
function weigh(
  forward: readonly SubjectEdge[],
  database: DatabaseModel,
  typeStatus: (id: string) => string,
): {weight: Map<string, number>; changed: Set<string>} {
  const weight = new Map<string, number>()
  const changed = new Set<string>()
  for (const edge of forward) {
    for (const end of [edge.from, edge.to]) {
      weight.set(end, (weight.get(end) ?? 0) + edge.names.size)
      if (edge.changed) changed.add(end)
    }
  }
  for (const subject of weight.keys()) {
    const table = database.tables.get(subject)
    if ((table?.status ?? typeStatus(subject)) !== 'unchanged' || table?.changed) changed.add(subject)
  }
  return {weight, changed}
}
