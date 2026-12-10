// The relationships between a model's types, one per direction, and which members touch which.
import {relationshipStrength} from './constants.js'
import type {RelationshipKind, Row, Type, TypeEdge} from './model-types.js'
import {t} from './words.js'

/** What a dependency is made of where the cards don't show it: a request across languages, a call, or a parameter type. */
interface Made {
  requests: Set<string>
  calls: Set<string>
  parameters: Set<string>
}

/**
 * The strongest relationship between each two types, its status when every edge behind it agrees, and which members
 * each member calls, reads, requests or assigns, either way.
 */
export function typeEdges(
  types: Map<string, Type>,
  owner: ReadonlyMap<string, string>,
  byId: ReadonlyMap<string, Row>,
  relationships: readonly Row[],
): {edges: TypeEdge[]; touches: Map<string, Set<string>>} {
  const byPair = new Map<string, {edge: TypeEdge; statuses: Set<string>}>()
  const relate = (from: string | undefined, to: string | undefined, kind: RelationshipKind, status: string, label?: string) => {
    if (!from || !to || from === to || !types.has(from) || !types.has(to)) return
    const known = byPair.get(`${from}->${to}`)
    if (!known) {
      byPair.set(`${from}->${to}`, {edge: {from, to, kind, label, status}, statuses: new Set([status])})
      return
    }
    known.statuses.add(status)
    if (relationshipStrength[kind] > relationshipStrength[known.edge.kind]) known.edge = {...known.edge, kind, label}
  }
  const made: Made = {requests: new Set(), calls: new Set(), parameters: new Set()}
  const touches = new Map<string, Set<string>>()
  const touch = (a: string, b: string) => {
    for (const [one, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = touches.get(one) ?? new Set<string>()
      set.add(other)
      touches.set(one, set)
    }
  }
  for (const row of relationships) {
    if (row.from && row.to) relateRow(row, row.from, row.to, {types, owner, byId, relate, touch, made})
  }
  for (const type of types.values()) {
    for (const member of type.members) {
      for (const read of Array.isArray(member.data.reads) ? member.data.reads : []) if (typeof read === 'string') touch(member.id, read)
    }
  }
  const edges = [...byPair].map(([key, {edge, statuses}]) => ({
    ...edge,
    label: edge.kind === 'dependency' ? dependencyLabel(made, key) : edge.label,
    status: statuses.size === 1 ? ([...statuses][0] ?? 'unchanged') : 'unchanged',
  }))
  return {edges, touches}
}

interface Relating {
  types: Map<string, Type>
  owner: ReadonlyMap<string, string>
  byId: ReadonlyMap<string, Row>
  relate: (from: string | undefined, to: string | undefined, kind: RelationshipKind, status: string, label?: string) => void
  touch: (a: string, b: string) => void
  made: Made
}

/** What one relationship adds: a type relationship, a member touching another, or what a dependency is made of. */
function relateRow(row: Row, from: string, to: string, {types, owner, byId, relate, touch, made}: Relating): void {
  switch (row.kind) {
    case 'inherits':
      relate(from, to, 'inheritance', row.status)
      break
    case 'implements':
      relate(from, to, types.get(to)?.data.typeKind === 'interface' ? 'realization' : 'inheritance', row.status)
      break
    case 'holds':
      relate(from, to, 'association', row.status, typeof row.data.member === 'string' ? byId.get(row.data.member)?.label : undefined)
      break
    case 'uses':
      relate(from, to, 'dependency', row.status)
      made.parameters.add(`${from}->${to}`)
      break
    case 'resolves':
      // The container's choice: the implementation realizes the service type.
      if (types.get(from)?.data.typeKind === 'interface') relate(to, from, 'realization', row.status)
      break
    case 'calls':
    case 'requests':
      touch(from, to)
      relate(owner.get(from), owner.get(to), 'dependency', row.status)
      ;(row.kind === 'requests' ? made.requests : made.calls).add(`${owner.get(from) ?? ''}->${owner.get(to) ?? ''}`)
      break
    case 'assigns':
    case 'writes':
      touch(from, to)
      break
  }
}

/**
 * A dependency's label: HTTP for a request across languages, or a parameter type no call explains. The members a call
 * reaches are already listed on the called type's card, so a call needs no label; a label also claims a corridor of
 * its own, which sends the line the long way round.
 */
function dependencyLabel(made: Made, key: string): string | undefined {
  if (made.requests.has(key)) return 'HTTP'
  return !made.calls.has(key) && made.parameters.has(key) ? t('參數', 'parameter') : undefined
}
