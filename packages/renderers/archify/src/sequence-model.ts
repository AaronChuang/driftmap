// The flows a code model holds: its entries (a web action, a gRPC method, a hosted service or a page event), each member's steps in
// order, and what each flow reaches.
import {lateStepOrder} from './constants.js'
import type {Row} from './model.js'
import {flowChanged} from './sequence-reach.js'

export type EntryKind = 'http' | 'grpc' | 'background' | 'ui'

export interface Entry {
  id: string
  label: string
  kind: EntryKind
  /** The type it belongs to. */
  owner: string
  ownerLabel: string
  /** Its route (`GET api/x`) or what triggers it (`(click) <button>`). */
  detail?: string | undefined
  /** Whether the flow from it changed, in a comparison. */
  changed: boolean
  /** In a comparison, whether the entry itself was added or removed (`unchanged` otherwise, or in one revision). */
  status: string
  /** The removed entry this one replaces, of the same owner, name and route: its signature changed (`modified`). */
  replaces?: string | undefined
}

export interface Step {
  to: string
  kind: 'calls' | 'requests' | 'contacts' | 'runs' | 'persists'
  order: number
  status: string
  candidate: boolean
  operation?: string | undefined
}

export interface SequenceModel {
  entries: Entry[]
  byId: Map<string, Row>
  /** The type that declares each member. */
  owner: Map<string, string>
  steps: Map<string, Step[]>
  dispatches: Map<string, string[]>
  /** The outside services a request to a web action stands for: drawn as that request instead. */
  requested: Set<string>
  /** The members each type declares. */
  members: Map<string, string[]>
}

const entryKinds: readonly EntryKind[] = ['http', 'grpc', 'background', 'ui']
const stepKinds: readonly Step['kind'][] = ['calls', 'requests', 'contacts', 'runs', 'persists']

/** The step a relationship of this kind is, if any. */
const stepKindOf = (kind: string) => stepKinds.find(each => each === kind)

export function buildSequenceModel(entities: readonly Row[], relationships: readonly Row[], comparing: boolean): SequenceModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const owner = new Map<string, string>()
  const dispatches = new Map<string, string[]>()
  const requested = new Set<string>()
  for (const row of relationships) {
    const {from, to} = row
    if (!from || !to) continue
    if (row.kind === 'contains' && byId.get(to)?.kind === 'member') owner.set(to, from)
    else if (row.kind === 'dispatches') dispatches.set(from, [...(dispatches.get(from) ?? []), to])
    else if (row.kind === 'requests' && typeof row.data.external === 'string') requested.add(row.data.external)
  }
  const members = new Map<string, string[]>()
  for (const [member, type] of owner) members.set(type, [...(members.get(type) ?? []), member])
  const model: SequenceModel = {entries: [], byId, owner, steps: stepsOf(relationships), dispatches, requested, members}
  model.entries = entriesOf(model, entities, comparing)
  return model
}

/** Each member's steps: calls in the order the method makes them, the rest after them, in the extraction's order. */
function stepsOf(relationships: readonly Row[]): Map<string, Step[]> {
  const steps = new Map<string, Step[]>()
  relationships.forEach((row, index) => {
    const {from, to} = row
    const kind = stepKindOf(row.kind)
    if (!from || !to || !kind) return
    const list = steps.get(from) ?? []
    list.push({
      to,
      kind,
      order: typeof row.data.order === 'number' ? row.data.order : lateStepOrder + index,
      status: row.status,
      candidate: row.data.candidate === true,
      operation: typeof row.data.operation === 'string' ? row.data.operation : undefined,
    })
    steps.set(from, list)
  })
  for (const list of steps.values()) list.sort((a, b) => a.order - b.order)
  return steps
}

/** The entries, changed flows first in a comparison, then by kind, type and name. */
function entriesOf(model: SequenceModel, entities: readonly Row[], comparing: boolean): Entry[] {
  const entries: Entry[] = []
  for (const row of entities) {
    const kind = entryKinds.find(each => each === row.data.entry)
    if (row.kind !== 'member' || !kind) continue
    const type = model.owner.get(row.id)
    entries.push({
      id: row.id,
      label: row.label,
      kind,
      owner: type ?? '',
      ownerLabel: type ? (model.byId.get(type)?.label ?? '') : '',
      detail: entryDetail(row),
      changed: comparing && flowChanged(model, row.id),
      status: comparing ? row.status : 'unchanged',
    })
  }
  return entries.toSorted(
    (a, b) =>
      Number(b.changed) - Number(a.changed) ||
      entryKinds.indexOf(a.kind) - entryKinds.indexOf(b.kind) ||
      a.ownerLabel.localeCompare(b.ownerLabel) ||
      a.label.localeCompare(b.label),
  )
}

/** Words as they compare: without slashes, spaces and case. */
const bare = (text: string) => text.replaceAll(/[\s/]/gu, '').toLowerCase()

/**
 * The detail an entry shows beside its name: none when the name already says it, as a Ktor handler's does
 * (`GET /api/orders` for the route `GET api/orders`).
 */
export const shownDetail = (entry: Pick<Entry, 'label' | 'detail'>) =>
  entry.detail !== undefined && bare(entry.label) !== bare(entry.detail) ? entry.detail : undefined

function entryDetail(row: Row): string | undefined {
  if (typeof row.data.rpc === 'string') return row.data.rpc
  if (typeof row.data.route === 'string') {
    return [typeof row.data.httpMethod === 'string' ? row.data.httpMethod : undefined, row.data.route].filter(Boolean).join(' ')
  }
  const triggers = Array.isArray(row.data.triggers) ? row.data.triggers.filter(item => typeof item === 'string') : []
  return triggers.length ? triggers.join(', ') : undefined
}
