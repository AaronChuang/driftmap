// What a type is related to, either way: the types that use it and the types it uses, for the panel under the diagram.
import {relationshipStrength} from './constants.js'
import type {Model, RelationshipKind} from './model.js'

/** Another type at the far end of one of a type's relationships. */
export interface Relation {
  type: string
  label: string
  kind: RelationshipKind
  /** The relationship's status in a comparison: `unchanged` in one revision. */
  status: string
}

/** The types that use a type (`users`) and the types it uses (`used`). */
export interface Relations {
  users: Relation[]
  used: Relation[]
}

/** Changed relationships first, then the strongest kinds, then by name. */
function ordered(relations: Relation[]): Relation[] {
  return relations.toSorted(
    (a, b) =>
      Number(b.status !== 'unchanged') - Number(a.status !== 'unchanged') ||
      relationshipStrength[b.kind] - relationshipStrength[a.kind] ||
      a.label.localeCompare(b.label),
  )
}

/** A type's relationships to the other types of the model, either way. */
export function relationsOf(code: Pick<Model, 'types' | 'edges'>, type: string): Relations {
  const users: Relation[] = []
  const used: Relation[] = []
  const labelOf = (id: string) => code.types.get(id)?.label ?? id
  for (const edge of code.edges) {
    if (edge.to === type) users.push({type: edge.from, label: labelOf(edge.from), kind: edge.kind, status: edge.status})
    if (edge.from === type) used.push({type: edge.to, label: labelOf(edge.to), kind: edge.kind, status: edge.status})
  }
  return {users: ordered(users), used: ordered(used)}
}
