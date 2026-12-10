// Private and internal members nothing reaches, for the possibly unused marks.
import type {Member, Row, Type} from './model-types.js'
import {annotationsOf, CALLED_BY_CONVENTION, FIELDS_USED_BY, HIDDEN, NEUTRAL_ANNOTATIONS, USES} from './unused-rules.js'

/**
 * The private and internal members nothing in the model calls, reads, writes or assigns: not an entry, a
 * constructor, a component, a name a framework calls by convention, nor one a supertype declares (an override or an
 * implementation is called through its supertype); nor one a framework uses, as its annotations say, or a field of a
 * type whose annotations hand its fields to one. A static reading can't see all reflection, serialization or a container
 * wiring things up, so these are possibly unused, not unused.
 */
export function possiblyUnused(types: Map<string, Type>, relationships: readonly Row[], supertypes: Map<string, Set<string>>): Set<string> {
  const used = usedMembers(types, relationships)
  const declaredAbove = (type: Type, label: string): boolean => {
    const seen = new Set<string>()
    const pending = [...(supertypes.get(type.id) ?? [])]
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      if (seen.has(id)) continue
      seen.add(id)
      if (types.get(id)?.members.some(member => member.label === label)) return true
      pending.push(...(supertypes.get(id) ?? []))
    }
    return false
  }
  const unused = new Set<string>()
  for (const type of types.values()) {
    if (type.data.typeKind === 'interface') continue
    const fieldsUsed = annotationsOf(type.data).some(name => FIELDS_USED_BY.has(name))
    for (const member of type.members) {
      if (used.has(member.id) || keptAnyway(member, fieldsUsed) || declaredAbove(type, member.label)) continue
      unused.add(member.id)
    }
  }
  return unused
}

/** The members a relationship uses or a member reads. `assigns` moves data from one member to another: its source is read. */
function usedMembers(types: Map<string, Type>, relationships: readonly Row[]): Set<string> {
  const used = new Set<string>()
  for (const row of relationships) {
    if (!USES.has(row.kind) || row.status === 'removed') continue
    if (row.to) used.add(row.to)
    if (row.kind === 'assigns' && row.from) used.add(row.from)
  }
  for (const type of types.values()) {
    for (const member of type.members) {
      for (const read of Array.isArray(member.data.reads) ? member.data.reads : []) if (typeof read === 'string') used.add(read)
    }
  }
  return used
}

/** Whether a member is left out of the possibly unused ones whether or not anything uses it. */
function keptAnyway(member: Member, fieldsUsed: boolean): boolean {
  const data = member.data
  return (
    member.status === 'removed' ||
    !HIDDEN.has(String(data.accessibility)) ||
    data.memberKind === 'constructor' ||
    data.entry !== undefined ||
    data.component !== undefined ||
    CALLED_BY_CONVENTION.test(member.label) ||
    annotationsOf(data).some(name => !NEUTRAL_ANNOTATIONS.has(name)) ||
    (fieldsUsed && ['field', 'property'].includes(String(data.memberKind)))
  )
}
