// What a participant is to a flow, which decides whether a sequence diagram draws it or notes it.
import type {SequenceModel} from './sequence-model.js'

/** What a participant is to a flow: see `roleOf`; the database and an outside service are `store` and `external`. */
export type Role = 'actor' | 'data' | 'utility' | 'store' | 'external'

export interface Reached {
  /** A type's ID, `database`, or `external:` and the service's name. */
  key: string
  label: string
  role: Role
  shown: boolean
}

/** Whether a reached participant is drawn; a hidden one is noted under the messages it takes part in. */
export type Shows = (key: string, role: Role) => boolean

/** Draws what does work, the database and outside services; notes data objects and utility classes. */
export const showsActors: Shows = (_key, role) => role !== 'data' && role !== 'utility'

const dataMembers = new Set(['field', 'property', 'constructor', 'event'])

/**
 * What a type is to a flow: `data`, an object that carries values (a record, an enum, a class of fields, properties
 * and constructors); `utility`, a static class; else `actor`, an object that does work.
 */
export function roleOf(model: SequenceModel, type: string): Role {
  const row = model.byId.get(type)
  const kind = typeof row?.data.typeKind === 'string' ? row.data.typeKind : ''
  if (row?.data.static === true && kind !== 'module') return 'utility'
  if (kind.startsWith('record') || kind === 'enum' || kind === 'struct') return 'data'
  if (kind !== 'class') return 'actor'
  const members = model.members.get(type) ?? []
  return members.length && members.every(member => dataMembers.has(String(model.byId.get(member)?.data.memberKind))) ? 'data' : 'actor'
}

/** How a type changed: added or removed, or modified when a member of it changed. */
export function typeChange(model: SequenceModel, type: string): string | undefined {
  const status = model.byId.get(type)?.status
  if (status === 'added' || status === 'removed') return status
  for (const [member, owner] of model.owner) if (owner === type && model.byId.get(member)?.status !== 'unchanged') return 'modified'
  return undefined
}
