// The model a code model's rows make: types with their members, and the relationships between them.

/** A presented item: its status in a comparison (`unchanged` in one revision) and its fields. */
export interface Row {
  id: string
  status: string
  kind: string
  label: string
  from?: string | undefined
  to?: string | undefined
  data: Record<string, unknown>
  /** Where it is (`evidence`), in its After version, else its Before one. */
  evidence?: unknown
  /** Its Before version, for an item both versions have. */
  before?: {data: Record<string, unknown>; evidence?: unknown} | undefined
}

export interface Member {
  id: string
  label: string
  status: string
  data: Record<string, unknown>
  /** Where it is declared, in its After version, else its Before one. */
  evidence?: unknown
  /** Its Before version, for a member both versions have. */
  before?: {data: Record<string, unknown>; evidence?: unknown} | undefined
}

export interface Type {
  id: string
  label: string
  status: string
  data: Record<string, unknown>
  members: Member[]
  /** Whether it or any of its members changed. */
  changed: boolean
  /** Where it is declared, in its After version, else its Before one. */
  evidence?: unknown
  /** Its Before version, for a type both versions have. */
  before?: {data: Record<string, unknown>; evidence?: unknown} | undefined
}

/** A relationship between two types, the strongest one per direction; its status when every edge behind it agrees. */
export interface TypeEdge {
  from: string
  to: string
  kind: RelationshipKind
  label?: string | undefined
  status: string
}

export type RelationshipKind = 'inheritance' | 'realization' | 'association' | 'dependency'

export interface Model {
  types: Map<string, Type>
  edges: TypeEdge[]
  /** Which members each member calls, reads, requests or assigns, either way: a diagram shows the ones it touches. */
  touches: Map<string, Set<string>>
  /** Private and internal members nothing in the model reaches: possibly unused (see `possiblyUnused`). */
  unused: Set<string>
  /** Types nothing outside them refers to: possibly unused (see `unreferencedTypes`). */
  unusedTypes: Set<string>
}

/**
 * Where a type is, as people name it: a C# type's project, otherwise its namespace (a Java package, a TypeScript
 * file's folder), since a Java or TypeScript project's build file or tsconfig says little.
 */
export function placeOf(data: Row['data']): string | undefined {
  const project = typeof data.project === 'string' ? data.project : undefined
  const namespace = typeof data.namespace === 'string' && data.namespace ? data.namespace : undefined
  if (project?.endsWith('.csproj')) return project.split('/').at(-1)
  return namespace ?? project
}

/** Whether a type runs in a browser: a TypeScript program's, whose project is its tsconfig. */
export function isFrontend(data: Row['data']): boolean {
  return typeof data.project === 'string' && /(?:^|\/)tsconfig[^/]*\.json$/u.test(data.project)
}

/** The types to list: changed ones first in a comparison, then by name. */
export function typesOf(model: Model, comparing: boolean): Type[] {
  return [...model.types.values()].toSorted(
    (a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
  )
}
