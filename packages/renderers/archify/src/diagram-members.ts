// A class diagram's members and type kinds, as Archify draws them.
import type {DiagramMember} from './class-diagram.js'
import type {Member, Type} from './model-types.js'
import {parametersOf, shortType} from './signatures.js'

export function typeChange(type: Type): string | undefined {
  if (type.status === 'added' || type.status === 'removed') return type.status
  return type.changed ? 'modified' : undefined
}

export function typeKind(type: Type): string {
  const kind = typeof type.data.typeKind === 'string' ? type.data.typeKind : 'class'
  if (kind === 'interface') return 'interface'
  if (kind === 'enum') return 'enum'
  if (kind.includes('record')) return 'record'
  return type.data.abstract === true ? 'abstract' : 'class'
}

const visibilities: Record<string, string> = {
  Public: 'public',
  Private: 'private',
  Protected: 'protected',
  Internal: 'package',
  ProtectedOrInternal: 'protected',
  ProtectedAndInternal: 'protected',
}

function common(member: Member, comparing: boolean): Partial<DiagramMember> {
  const visibility = visibilities[String(member.data.accessibility)]
  return {
    ...(visibility ? {visibility} : {}),
    ...(member.data.static === true ? {static: true} : {}),
    ...(comparing && member.status !== 'unchanged' ? {change: member.status} : {}),
  }
}

export function attribute(member: Member, comparing: boolean): DiagramMember {
  const type = shortType(member.data.type)
  return {name: member.label, ...(type ? {type} : {}), ...common(member, comparing)}
}

export function method(member: Member, typeLabel: string, comparing: boolean): DiagramMember {
  const constructor = member.data.memberKind === 'constructor'
  const parameters = parametersOf(member.data.signature)
  const returns = constructor ? undefined : shortType(member.data.returns)
  return {
    name: constructor ? typeLabel : member.label,
    ...(parameters !== undefined ? {parameters} : {}),
    ...(returns ? {returns} : {}),
    ...common(member, comparing),
  }
}
