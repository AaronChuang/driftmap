// A data-flow diagram's nodes: each stage's busiest subjects, the rest folded into one, and the flows between them.
import {dataflowRows, dataflowStages} from './constants.js'
import type {DatabaseModel} from './database.js'
import {fitted} from './dataflow-labels.js'
import type {DataflowDiagram} from './dataflow.js'
import {t} from './words.js'

/** What moves from one subject (a type or a table) to another, whether any of it changed, and how it is drawn. */
export interface SubjectEdge {
  from: string
  to: string
  names: Set<string>
  changed: boolean
  variant?: string | undefined
}

export interface LaidNodes {
  nodes: DataflowDiagram['nodes']
  /** The node each subject is drawn in, its own or a folded one. */
  nodeOf: Map<string, string>
  /** The subject each node of its own stands for. */
  subjectOf: Map<string, string>
  /** How many subjects went into folded nodes. */
  folded: number
}

/**
 * The nodes of the stages `present`, each a column: its first subjects in `kept` order, at most five to a stage, the
 * rest folded into one node.
 */
export function layNodes({
  kept,
  present,
  database,
  labels,
  changed,
  comparing,
}: {
  kept: readonly (readonly string[])[]
  present: readonly number[]
  database: DatabaseModel
  labels: (id: string) => string
  changed: ReadonlySet<string>
  comparing: boolean
}): LaidNodes {
  const laid: LaidNodes = {nodes: [], nodeOf: new Map(), subjectOf: new Map(), folded: 0}
  present.forEach((stage, column) => {
    const list = kept[stage] ?? []
    const shown = list.length > dataflowRows ? list.slice(0, dataflowRows - 1) : list
    shown.forEach((subject, row) => {
      const id = `n${laid.nodes.length}`
      laid.nodeOf.set(subject, id)
      laid.subjectOf.set(id, subject)
      const table = database.tables.get(subject)
      laid.nodes.push({
        id,
        type: nodeType(Boolean(table), stage),
        ...fitted(labels(subject)),
        ...(table ? {sublabel: table.context.replace(/DbContext$/u, '')} : {}),
        stage: column,
        row,
        ...(comparing && changed.has(subject) ? {change: 'modified'} : {}),
      })
    })
    const rest = list.slice(shown.length)
    if (!rest.length) return
    const id = `n${laid.nodes.length}`
    laid.folded += rest.length
    for (const subject of rest) laid.nodeOf.set(subject, id)
    laid.nodes.push({
      id,
      type: stage === dataflowStages.tables ? 'database' : 'backend',
      ...fitted(t(`其他 ${rest.length} 個`, `${rest.length} others`)),
      stage: column,
      row: shown.length,
    })
  })
  return laid
}

/** A node's kind: a table is the database, a source the front end, the rest the back end. */
function nodeType(table: boolean, stage: number): string {
  if (table) return 'database'
  return stage === dataflowStages.source ? 'frontend' : 'backend'
}

/** Edges between the same two nodes (folded ones) as one, with every name they carry. */
export function joinEdges(edges: readonly SubjectEdge[], nodeOf: ReadonlyMap<string, string>): SubjectEdge[] {
  const joined = new Map<string, SubjectEdge>()
  for (const edge of edges) {
    const from = nodeOf.get(edge.from)
    const to = nodeOf.get(edge.to)
    if (!from || !to || from === to) continue
    const known = joined.get(`${from}->${to}`)
    if (!known) {
      joined.set(`${from}->${to}`, {...edge, from, to, names: new Set(edge.names)})
      continue
    }
    for (const name of edge.names) known.names.add(name)
    known.changed ||= edge.changed
    known.variant ??= edge.variant
  }
  return [...joined.values()]
}
