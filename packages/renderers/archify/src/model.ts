// A code model (one revision, or a comparison of two) as types with their members and the relationships between
// them, and the class diagram of one type and the types around it, in Archify's class diagram format.

import {drawingLocale, t} from './words.js'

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

/** Relationships that use the member they reach. */
const USES = new Set(['calls', 'requests', 'reads', 'writes', 'sets', 'assigns'])

/** Accessibilities a member nothing in its own code reaches can be unused at: others may be used from outside. */
const HIDDEN = new Set(['Private', 'Internal', 'ProtectedAndInternal'])

/**
 * Names frameworks and runtimes call by convention, which no relationship shows: Go's `init` and `main`, a C#
 * program's `Main`, Java's serialization hooks and fields, Python's dunder methods, Angular's lifecycle hooks and Vue's
 * `setup`.
 */
const CALLED_BY_CONVENTION =
  /^(?:init|main|Main|<Main>\$|setup|serialVersionUID|readObject|writeObject|readObjectNoData|readResolve|writeReplace|__\w+__|ng[A-Z]\w*)$/u

/**
 * Annotations, attributes and decorators that say nothing about who uses a member. Any other one (`@Bean`,
 * `@PostConstruct`, `@Autowired`, `@JsonProperty`, `@field_validator`, `[JsonInclude]`, `@Input`, `@ViewChild`) means a
 * framework calls, fills or reads it, so the member is not possibly unused.
 */
const NEUTRAL_ANNOTATIONS = new Set([
  // Java and Kotlin
  'Override',
  'Deprecated',
  'SuppressWarnings',
  'SafeVarargs',
  'Nullable',
  'NonNull',
  'NotNull',
  'Nonnull',
  'Transient',
  'JvmStatic',
  'JvmOverloads',
  'Synchronized',
  'Throws',
  // Python
  'staticmethod',
  'classmethod',
  'abstractmethod',
  'override',
  // C#
  'Obsolete',
  'Pure',
  'MethodImpl',
  'DebuggerStepThrough',
  'DebuggerHidden',
  'CompilerGenerated',
  'ExcludeFromCodeCoverage',
  'SuppressMessage',
  'MemberNotNull',
  'NotNullWhen',
  'MaybeNullWhen',
  'AllowNull',
  'DisallowNull',
])

/**
 * Type annotations under which a framework reads and writes the fields: Lombok's generated accessors, JPA and document
 * mappings, configuration binding and serialization.
 */
const FIELDS_USED_BY = new Set([
  'Data',
  'Getter',
  'Setter',
  'Value',
  'Builder',
  'SuperBuilder',
  'AllArgsConstructor',
  'RequiredArgsConstructor',
  'NoArgsConstructor',
  'ToString',
  'EqualsAndHashCode',
  'Entity',
  'Embeddable',
  'MappedSuperclass',
  'Document',
  'Table',
  'ConfigurationProperties',
  'Serializable',
  'DataContract',
])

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
  const byName = new Map<string, string[]>()
  for (const type of types.values()) byName.set(type.label, [...(byName.get(type.label) ?? []), type.id])
  for (const type of types.values()) {
    for (const member of type.members) {
      const written = [member.data.signature, member.data.type, member.data.returns].filter(text => typeof text === 'string').join(' ')
      for (const name of written.match(/[A-Za-z_$][\w$]*/gu) ?? []) {
        for (const id of byName.get(name) ?? []) if (id !== type.id) referenced.add(id)
      }
    }
  }
  const implementsUsed = new Set<string>()
  for (const row of relationships) {
    if (row.kind === 'implements' && row.from && row.to && referenced.has(row.to)) implementsUsed.add(row.from)
  }
  const unused = new Set<string>()
  for (const type of types.values()) {
    const data = type.data
    if (
      referenced.has(type.id) ||
      implementsUsed.has(type.id) ||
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
    ) {
      continue
    }
    unused.add(type.id)
  }
  return unused
}

/** A declaration's annotations, attributes or decorators, as the extractor names them. */
function annotationsOf(data: Record<string, unknown>): string[] {
  return Array.isArray(data.annotations) ? data.annotations.filter((each): each is string => typeof each === 'string') : []
}

/**
 * The private and internal members nothing in the model calls, reads, writes or assigns: not an entry, a
 * constructor, a component, a name a framework calls by convention, nor one a supertype declares (an override or an
 * implementation is called through its supertype); nor one a framework uses, as its annotations say, or a field of a
 * type whose annotations hand its fields to one. A static reading can't see all reflection, serialization or a container
 * wiring things up, so these are possibly unused, not unused.
 */
export function possiblyUnused(types: Map<string, Type>, relationships: readonly Row[], supertypes: Map<string, Set<string>>): Set<string> {
  const used = new Set<string>()
  for (const row of relationships) {
    if (!USES.has(row.kind) || row.status === 'removed') continue
    if (row.to) used.add(row.to)
    // `assigns` moves data from one member to another: the source is read.
    if (row.kind === 'assigns' && row.from) used.add(row.from)
  }
  for (const type of types.values()) {
    for (const member of type.members) {
      for (const read of Array.isArray(member.data.reads) ? member.data.reads : []) if (typeof read === 'string') used.add(read)
    }
  }
  const declaredAbove = (type: Type, label: string): boolean => {
    const seen = new Set<string>()
    const pending = [...(supertypes.get(type.id) ?? [])]
    while (pending.length) {
      const id = pending.pop()!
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
      const data = member.data
      if (
        used.has(member.id) ||
        member.status === 'removed' ||
        !HIDDEN.has(String(data.accessibility)) ||
        data.memberKind === 'constructor' ||
        data.entry !== undefined ||
        data.component !== undefined ||
        CALLED_BY_CONVENTION.test(member.label) ||
        annotationsOf(data).some(name => !NEUTRAL_ANNOTATIONS.has(name)) ||
        (fieldsUsed && ['field', 'property'].includes(String(data.memberKind))) ||
        declaredAbove(type, member.label)
      ) {
        continue
      }
      unused.add(member.id)
    }
  }
  return unused
}

const strength: Record<RelationshipKind, number> = {inheritance: 4, realization: 3, association: 2, dependency: 1}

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

export function buildModel(entities: readonly Row[], relationships: readonly Row[]): Model {
  const byId = new Map(entities.map(row => [row.id, row]))
  const types = new Map<string, Type>()
  for (const row of entities) {
    if (row.kind === 'type' && row.data.stub !== true) {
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

  const byPair = new Map<string, {edge: TypeEdge; statuses: Set<string>}>()
  const relate = (from: string | undefined, to: string | undefined, kind: RelationshipKind, status: string, label?: string) => {
    if (!from || !to || from === to || !types.has(from) || !types.has(to)) return
    const key = `${from}->${to}`
    const known = byPair.get(key)
    if (!known) byPair.set(key, {edge: {from, to, kind, label, status}, statuses: new Set([status])})
    else {
      known.statuses.add(status)
      if (strength[kind] > strength[known.edge.kind]) known.edge = {...known.edge, kind, label}
    }
  }
  // What a dependency is made of where the cards don't show it: a request across languages, or a parameter type.
  const requests = new Set<string>()
  const calls = new Set<string>()
  const parameters = new Set<string>()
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
    const {from, to} = row
    if (!from || !to) continue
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
        parameters.add(`${from}->${to}`)
        break
      case 'resolves':
        // The container's choice: the implementation realizes the service type.
        if (types.get(from)?.data.typeKind === 'interface') relate(to, from, 'realization', row.status)
        break
      case 'calls':
      case 'requests':
      case 'assigns':
      case 'writes':
        touch(from, to)
        if (row.kind === 'calls' || row.kind === 'requests') {
          relate(owner.get(from), owner.get(to), 'dependency', row.status)
          ;(row.kind === 'requests' ? requests : calls).add(`${owner.get(from)}->${owner.get(to)}`)
        }
        break
    }
  }
  for (const type of types.values()) {
    for (const member of type.members) {
      for (const read of Array.isArray(member.data.reads) ? member.data.reads : []) if (typeof read === 'string') touch(member.id, read)
    }
  }
  // The members a call reaches are already listed on the called type's card, so a call needs no label; a label also
  // claims a corridor of its own, which sends the line the long way round.
  const dependencyLabel = (key: string) =>
    requests.has(key) ? 'HTTP' : !calls.has(key) && parameters.has(key) ? t('參數', 'parameter') : undefined
  const edges = [...byPair].map(([key, {edge, statuses}]) => ({
    ...edge,
    label: edge.kind === 'dependency' ? dependencyLabel(key) : edge.label,
    status: statuses.size === 1 ? [...statuses][0]! : 'unchanged',
  }))
  const supertypes = new Map<string, Set<string>>()
  for (const row of relationships) {
    if ((row.kind === 'inherits' || row.kind === 'implements') && row.from && row.to) {
      const set = supertypes.get(row.from) ?? new Set<string>()
      set.add(row.to)
      supertypes.set(row.from, set)
    }
  }
  return {
    types,
    edges,
    touches,
    unused: possiblyUnused(types, relationships, supertypes),
    unusedTypes: unreferencedTypes(types, relationships),
  }
}

/** The types to list: changed ones first in a comparison, then by name. */
export function typesOf(model: Model, comparing: boolean): Type[] {
  return [...model.types.values()].sort(
    (a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
  )
}

/** An Archify class diagram: what `compileClass` reads. */
export interface ClassDiagram {
  schema_version: 1
  diagram_type: 'class'
  meta: {title: string; subtitle?: string; locale?: string; quality_profile?: string; legend?: {mode: 'hidden'}}
  layout: {mode: 'grid'; typeMaxW?: number}
  types: DiagramType[]
  relationships: DiagramRelationship[]
}

interface DiagramMember {
  name: string
  type?: string
  parameters?: string
  returns?: string
  visibility?: string
  static?: boolean
  change?: string
  /** Drawn faintly: possibly unused. */
  dimmed?: boolean
}

interface DiagramType {
  id: string
  label: string
  kind: string
  sublabel?: string
  row: number
  col: number
  change?: string
  emphasis?: string
  attributes?: DiagramMember[]
  methods?: DiagramMember[]
}

interface DiagramRelationship {
  id: string
  from: string
  to: string
  kind: RelationshipKind
  label?: string
  /** How far the label moves down from where Archify puts it, to clear a type it would cover. */
  labelDy?: number
  change?: string
}

/**
 * `diagram` with the line labels `problems` say cover a type moved by the distance Archify suggests, or left out when
 * it suggests none or they were moved already; undefined when no problem is about such a label.
 */
export function clearLabels(diagram: ClassDiagram, problems: readonly string[]): ClassDiagram | undefined {
  const moves = new Map<string, number | undefined>()
  for (const problem of problems) {
    const label = /Label "([^"]+)" overlaps type/u.exec(problem)?.[1]
    if (label === undefined || moves.has(label)) continue
    const distance = /set labelDy (-?\d+(?:\.\d+)?)/u.exec(problem)?.[1]
    moves.set(label, distance === undefined ? undefined : Number(distance))
  }
  if (!moves.size) return undefined
  const next = structuredClone(diagram)
  next.relationships = next.relationships.map(relationship => {
    if (relationship.label === undefined || !moves.has(relationship.label)) return relationship
    const distance = moves.get(relationship.label)
    if (distance === undefined || relationship.labelDy !== undefined) {
      const {label: _label, labelDy: _labelDy, ...unlabelled} = relationship
      return unlabelled
    }
    return {...relationship, labelDy: distance}
  })
  return next
}

export interface FocusDiagram {
  diagram: ClassDiagram
  /** The type each diagram type ID stands for. */
  typeOf: Map<string, string>
  /** How many of the focus's members are left out, unchanged, in a comparison. */
  hidden: number
  /** How many of the members drawn are possibly unused, dimmed or not. */
  unused: number
}

/** How wide a type box may grow before its members wrap: most signatures fit on one line. */
const typeMaxWidth = 520

/**
 * The class diagram of `focus` and the types most strongly related to it, at most `limit` in all. Supertypes and
 * callers stand above it, the types it holds beside it, and the types it uses and its subtypes below; between two
 * other types, only inheritance, realization and association are drawn. The focus shows
 * every member, or in a comparison only the changed ones unless `allMembers`; the others the members it touches and
 * the ones that changed, or their first public ones.
 */
export function focusDiagram(
  model: Model,
  focusId: string,
  {limit = 10, comparing = false, allMembers = false, dimUnused = true} = {},
): FocusDiagram | undefined {
  const focus = model.types.get(focusId)
  if (!focus) return undefined
  // Each related type, by how strongly it is related in all; it is placed by its strongest relationship.
  const around = new Map<string, {score: number; strongest: number; place: 'above' | 'beside' | 'below'}>()
  const note = (id: string, score: number, place: 'above' | 'beside' | 'below') => {
    const known = around.get(id)
    if (!known) around.set(id, {score, strongest: score, place})
    else {
      known.score += score
      if (score > known.strongest) Object.assign(known, {strongest: score, place})
    }
  }
  for (const edge of model.edges) {
    const out = edge.from === focusId
    const other = out ? edge.to : edge.to === focusId ? edge.from : undefined
    if (!other) continue
    const score = strength[edge.kind] + (model.types.get(other)?.changed && comparing ? 2 : 0)
    if (edge.kind === 'inheritance' || edge.kind === 'realization') note(other, score, out ? 'above' : 'below')
    else if (edge.kind === 'association') note(other, score, 'beside')
    else note(other, score, out ? 'below' : 'above')
  }
  const chosen = [...around].sort((a, b) => b[1].score - a[1].score).slice(0, limit - 1)

  // Five columns, the focus in the middle one: each type stands in the row next to the focus's, the strongest nearest
  // the middle column, so every relationship with the focus is a short line across one gap. Held types stand on
  // either side of the focus; past those two, and past five in a row, types take the next row out.
  const at = (place: string) => chosen.filter(([, info]) => info.place === place).map(([id]) => id)
  const beside = at('beside')
  const bands = {above: chunk(at('above')), below: chunk([...at('below'), ...beside.slice(2)])}
  const middle = bands.above.length
  const placement = new Map<string, {row: number; col: number}>([[focusId, {row: middle, col: 2}]])
  if (beside[0]) placement.set(beside[0], {row: middle, col: 1})
  if (beside[1]) placement.set(beside[1], {row: middle, col: 3})
  const outward = [2, 1, 3, 0, 4]
  bands.above.forEach((row, index) => row.forEach((id, column) => placement.set(id, {row: middle - 1 - index, col: outward[column]!})))
  bands.below.forEach((row, index) => row.forEach((id, column) => placement.set(id, {row: middle + 1 + index, col: outward[column]!})))

  const shown = [focusId, ...chosen.map(([id]) => id)]
  const diagramIds = new Map(shown.map((id, index) => [id, `t${index}`]))
  const changedOnly = comparing && !allMembers && focus.members.some(member => member.status !== 'unchanged')
  const focusMembers = changedOnly ? focus.members.filter(member => member.status !== 'unchanged') : focus.members
  const touched = new Set(focusMembers.flatMap(member => [...(model.touches.get(member.id) ?? [])]))
  let unused = 0
  const types: DiagramType[] = shown.map(id => {
    const type = model.types.get(id)!
    const picked =
      id === focusId ? focusMembers : type.members.filter(member => touched.has(member.id) || (comparing && member.status !== 'unchanged'))
    const members = picked.length ? picked : type.members.filter(member => member.data.accessibility === 'Public').slice(0, 5)
    unused += members.filter(member => model.unused.has(member.id)).length
    const dim = (member: Member): Partial<DiagramMember> => (dimUnused && model.unused.has(member.id) ? {dimmed: true} : {})
    const attributes = members
      .filter(member => ['field', 'property', 'event'].includes(String(member.data.memberKind)))
      .map(member => ({...attribute(member, comparing), ...dim(member)}))
    const methods = members
      .filter(member => ['method', 'constructor'].includes(String(member.data.memberKind)))
      .map(member => ({...method(member, type.label, comparing), ...dim(member)}))
    const where = placeOf(type.data)
    const change = comparing ? typeChange(type) : undefined
    return {
      id: diagramIds.get(id)!,
      label: type.label,
      kind: typeKind(type),
      ...(typeof where === 'string' ? {sublabel: where} : {}),
      ...placement.get(id)!,
      ...(change ? {change} : {}),
      ...(id === focusId ? {emphasis: 'primary'} : {}),
      ...(attributes.length ? {attributes} : {}),
      ...(methods.length ? {methods} : {}),
    }
  })
  // Between two other types only the structural relationships are drawn: their calls would cross the focus's lines.
  const relationships: DiagramRelationship[] = model.edges
    .filter(edge => diagramIds.has(edge.from) && diagramIds.has(edge.to))
    .filter(edge => edge.from === focusId || edge.to === focusId || edge.kind !== 'dependency')
    .map((edge, index) => ({
      id: `r${index}`,
      from: diagramIds.get(edge.from)!,
      to: diagramIds.get(edge.to)!,
      kind: edge.kind,
      ...(edge.label ? {label: edge.label} : {}),
      ...(comparing && edge.status !== 'unchanged' ? {change: edge.status} : {}),
    }))
  return {
    diagram: {
      schema_version: 1,
      diagram_type: 'class',
      // The view shows the legend beside its controls, where it stays in place as the diagram scrolls and zooms.
      meta: {title: focus.label, locale: drawingLocale(), quality_profile: 'standard', legend: {mode: 'hidden'}},
      layout: {mode: 'grid', typeMaxW: typeMaxWidth},
      types,
      relationships,
    },
    typeOf: new Map([...diagramIds].map(([id, diagramId]) => [diagramId, id])),
    hidden: focus.members.length - focusMembers.length,
    unused,
  }
}

/** `ids` in rows of at most five. */
function chunk(ids: string[]): string[][] {
  const rows: string[][] = []
  for (let index = 0; index < ids.length; index += 5) rows.push(ids.slice(index, index + 5))
  return rows
}

function typeChange(type: Type): string | undefined {
  if (type.status === 'added' || type.status === 'removed') return type.status
  return type.changed ? 'modified' : undefined
}

function typeKind(type: Type): string {
  const kind = String(type.data.typeKind ?? 'class')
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

function attribute(member: Member, comparing: boolean): DiagramMember {
  const type = shortType(member.data.type)
  return {name: member.label, ...(type ? {type} : {}), ...common(member, comparing)}
}

function method(member: Member, typeLabel: string, comparing: boolean): DiagramMember {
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

/** A type without its namespaces: `System.Collections.Generic.List<Shop.Order>` reads `List<Order>`. */
export function shortType(text: unknown): string | undefined {
  return typeof text === 'string' && text ? text.replace(/(?:[A-Za-z_][\w]*\.)+([A-Za-z_][\w]*)/gu, '$1') : undefined
}

/**
 * A signature's parameters as UML writes them, `name: Type`: C# spells them `Type name`, TypeScript already
 * `name: Type`. A cancellation token is left out: nearly every asynchronous method takes one.
 */
export function parametersOf(signature: unknown): string | undefined {
  if (typeof signature !== 'string') return undefined
  const start = signature.indexOf('(')
  const end = signature.lastIndexOf(')')
  if (start < 0 || end < start) return undefined
  return splitTopLevel(signature.slice(start + 1, end))
    .map(parameter => {
      const text = parameter.trim().replace(/\s*=.*$/u, '')
      if (!text || text.includes(':')) return shortType(text) ?? text
      const space = text.lastIndexOf(' ')
      return space < 0 ? (shortType(text) ?? text) : `${text.slice(space + 1)}: ${shortType(text.slice(0, space))}`
    })
    .filter(parameter => !/(?:^|:\s*)CancellationToken\??$/u.test(parameter))
    .join(', ')
}

/** `text` split at commas outside brackets and parentheses. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index++) {
    const character = text[index]
    if (character === '<' || character === '(' || character === '[' || character === '{') depth++
    else if (character === '>' || character === ')' || character === ']' || character === '}') depth--
    else if (character === ',' && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  if (text.trim()) parts.push(text.slice(start))
  return parts
}
