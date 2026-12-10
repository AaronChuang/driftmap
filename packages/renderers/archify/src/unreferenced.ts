// Types nothing outside them refers to, for the possibly unused marks.
import type {Row, Type} from './model-types.js'
import {annotationsOf, CALLED_BY_CONVENTION, NEUTRAL_ANNOTATIONS} from './unused-rules.js'

/**
 * The types nothing outside them refers to: no other type's code calls, reads, writes, creates, inherits, implements,
 * holds or takes them or their members, none of their members is read, and no other type's member names them in its
 * signature, type or return type (`Response() CommentResponse`, which the models record as text only). A name two
 * types share counts for both. Left out are modules (a file or package,
 * which its runtime loads), stubs, types a framework uses as their annotations say (an Angular or Spring component, a
 * JPA entity), types holding an entry, a component or a name the runtime calls by convention (`main`), and the
 * implementations of an interface something refers to, which a container may create and hand out under it. A public
 * type of a library may be used by its callers, and reflection can't be seen, so these are possibly unused.
 */
export function unreferencedTypes(types: Map<string, Type>, relationships: readonly Row[]): Set<string> {
  const referenced = referencedTypes(types, relationships)
  const implementsUsed = new Set<string>()
  for (const row of relationships) {
    if (row.kind === 'implements' && row.from && row.to && referenced.has(row.to)) implementsUsed.add(row.from)
  }
  const unused = new Set<string>()
  for (const type of types.values()) {
    if (referenced.has(type.id) || implementsUsed.has(type.id) || keptAnyway(type)) continue
    unused.add(type.id)
  }
  return unused
}

/** The types something outside them refers to: by a relationship, a read, or by name in a member's signature. */
function referencedTypes(types: Map<string, Type>, relationships: readonly Row[]): Set<string> {
  const owner = new Map<string, string>()
  for (const type of types.values()) {
    owner.set(type.id, type.id)
    for (const member of type.members) owner.set(member.id, type.id)
  }
  const referenced = new Set<string>()
  for (const row of relationships) {
    if (row.kind === 'contains' || row.status === 'removed' || !row.to) continue
    const target = owner.get(row.to)
    if (target && owner.get(row.from ?? '') !== target) referenced.add(target)
  }
  for (const type of types.values()) {
    for (const member of type.members) {
      for (const read of Array.isArray(member.data.reads) ? member.data.reads : []) {
        const target = typeof read === 'string' ? owner.get(read) : undefined
        if (target && target !== type.id) referenced.add(target)
      }
    }
  }
  for (const id of namedTypes(types)) referenced.add(id)
  return referenced
}

/** The types another type's member names in its signature, type or return type. */
function namedTypes(types: Map<string, Type>): Set<string> {
  const byName = new Map<string, string[]>()
  for (const type of types.values()) byName.set(type.label, [...(byName.get(type.label) ?? []), type.id])
  const named = new Set<string>()
  for (const type of types.values()) {
    for (const member of type.members) {
      const written = [member.data.signature, member.data.type, member.data.returns].filter(text => typeof text === 'string').join(' ')
      for (const name of written.match(/[A-Za-z_$][\w$]*/gu) ?? []) {
        for (const id of byName.get(name) ?? []) if (id !== type.id) named.add(id)
      }
    }
  }
  return named
}

/** Whether a type is left out of the possibly unused ones whether or not anything refers to it. */
function keptAnyway(type: Type): boolean {
  const data = type.data
  return (
    type.status === 'removed' ||
    data.typeKind === 'module' ||
    data.stub === true ||
    data.decorator !== undefined ||
    annotationsOf(data).some(name => !NEUTRAL_ANNOTATIONS.has(name)) ||
    type.members.some(
      member =>
        member.data.entry !== undefined ||
        member.data.component !== undefined ||
        (CALLED_BY_CONVENTION.test(member.label) && member.data.memberKind === 'method'),
    )
  )
}
