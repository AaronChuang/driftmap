// A code model's rows as types with their members, the relationships between the types, and the possibly unused ones.
import type {Model, Row, Type} from './model-types.js'
import {possiblyUnused} from './possibly-unused.js'
import {typeEdges} from './type-edges.js'
import {unreferencedTypes} from './unreferenced.js'

export function buildModel(entities: readonly Row[], relationships: readonly Row[]): Model {
  const byId = new Map(entities.map(row => [row.id, row]))
  const {types, owner} = typesOf(entities, relationships, byId)
  const {edges, touches} = typeEdges(types, owner, byId, relationships)
  return {
    types,
    edges,
    touches,
    unused: possiblyUnused(types, relationships, supertypesOf(relationships)),
    unusedTypes: unreferencedTypes(types, relationships),
  }
}

/** The types, each with its members, and the type that declares each member. Stubs are left out. */
function typesOf(
  entities: readonly Row[],
  relationships: readonly Row[],
  byId: ReadonlyMap<string, Row>,
): {types: Map<string, Type>; owner: Map<string, string>} {
  const types = new Map<string, Type>()
  for (const row of entities) {
    if (row.kind !== 'type' || row.data.stub === true) continue
    types.set(row.id, {
      id: row.id,
      label: row.label,
      status: row.status,
      data: row.data,
      members: [],
      changed: row.status !== 'unchanged',
      evidence: row.evidence,
      before: row.before,
    })
  }
  const owner = new Map<string, string>()
  for (const row of relationships) {
    if (row.kind !== 'contains' || !row.from || !row.to) continue
    const type = types.get(row.from)
    const member = byId.get(row.to)
    if (!type || member?.kind !== 'member' || member.data.stub === true) continue
    owner.set(member.id, type.id)
    type.members.push({
      id: member.id,
      label: member.label,
      status: member.status,
      data: member.data,
      evidence: member.evidence,
      before: member.before,
    })
    if (member.status !== 'unchanged') type.changed = true
  }
  return {types, owner}
}

/** The types each type inherits or implements. */
function supertypesOf(relationships: readonly Row[]): Map<string, Set<string>> {
  const supertypes = new Map<string, Set<string>>()
  for (const row of relationships) {
    if ((row.kind === 'inherits' || row.kind === 'implements') && row.from && row.to) {
      const set = supertypes.get(row.from) ?? new Set<string>()
      set.add(row.to)
      supertypes.set(row.from, set)
    }
  }
  return supertypes
}
