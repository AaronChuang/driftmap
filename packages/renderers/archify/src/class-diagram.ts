// The class diagram of one type and the types around it, in Archify's class diagram format.
import {classDiagramLimit, publicMembersShown, typeMaxWidth} from './constants.js'
import {attribute, method, typeChange, typeKind} from './diagram-members.js'
import {placeAround, relatedTypes} from './focus-layout.js'
import {placeOf, type Member, type Model, type RelationshipKind, type Type} from './model-types.js'
import {drawingLocale} from './words.js'

/** Whether a type is an interface, by the kind its extractor gives it. */
const isInterface = (model: Model, id: string) => model.types.get(id)?.data.typeKind === 'interface'

/**
 * The kind a relationship is drawn as. Archify draws a realization only from a type that is not an interface to an
 * interface; one interface extending another (TypeScript's `interface A extends B`, which an extractor may report as
 * implementing it), or a type "implementing" a class, is the inheritance it is.
 */
function drawnKind(model: Model, edge: {from: string; to: string; kind: RelationshipKind}): RelationshipKind {
  if (edge.kind !== 'realization') return edge.kind
  return !isInterface(model, edge.from) && isInterface(model, edge.to) ? 'realization' : 'inheritance'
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

export interface DiagramMember {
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

export interface DiagramType {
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

export interface DiagramRelationship {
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
  {limit = classDiagramLimit, comparing = false, allMembers = false, dimUnused = true} = {},
): FocusDiagram | undefined {
  const focus = model.types.get(focusId)
  if (!focus) return undefined
  const related = relatedTypes(model, focusId, limit - 1, comparing)
  const placement = placeAround(focusId, related)
  const shown = [focus, ...related.flatMap(each => model.types.get(each.id) ?? [])]
  const diagramIds = new Map(shown.map((type, index) => [type.id, `t${index}`]))
  const diagramId = (id: string) => diagramIds.get(id) ?? id
  const changedOnly = comparing && !allMembers && focus.members.some(member => member.status !== 'unchanged')
  const focusMembers = changedOnly ? focus.members.filter(member => member.status !== 'unchanged') : focus.members
  const touched = new Set(focusMembers.flatMap(member => [...(model.touches.get(member.id) ?? [])]))
  const membersOf = (type: Type) => {
    if (type.id === focusId) return focusMembers
    const picked = type.members.filter(member => touched.has(member.id) || (comparing && member.status !== 'unchanged'))
    return picked.length ? picked : type.members.filter(member => member.data.accessibility === 'Public').slice(0, publicMembersShown)
  }
  let unused = 0
  const types: DiagramType[] = shown.map(type => {
    const members = membersOf(type)
    unused += members.filter(member => model.unused.has(member.id)).length
    return {
      ...diagramType(type, members, {model, comparing, dimUnused}),
      id: diagramId(type.id),
      ...(placement.get(type.id) ?? {row: 0, col: 0}),
      ...(type.id === focusId ? {emphasis: 'primary'} : {}),
    }
  })
  // Between two other types only the structural relationships are drawn: their calls would cross the focus's lines.
  const relationships: DiagramRelationship[] = model.edges
    .filter(edge => diagramIds.has(edge.from) && diagramIds.has(edge.to))
    .filter(edge => edge.from === focusId || edge.to === focusId || edge.kind !== 'dependency')
    .map((edge, index) => ({
      id: `r${index}`,
      from: diagramId(edge.from),
      to: diagramId(edge.to),
      kind: drawnKind(model, edge),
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
    typeOf: new Map([...diagramIds].map(([id, shownId]) => [shownId, id])),
    hidden: focus.members.length - focusMembers.length,
    unused,
  }
}

/** A type's box without its place: its kind, where it is, how it changed, and its members split into attributes and methods. */
function diagramType(
  type: Type,
  members: readonly Member[],
  {model, comparing, dimUnused}: {model: Model; comparing: boolean; dimUnused: boolean},
): Omit<DiagramType, 'id' | 'row' | 'col'> {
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
    label: type.label,
    kind: typeKind(type),
    ...(typeof where === 'string' ? {sublabel: where} : {}),
    ...(change ? {change} : {}),
    ...(attributes.length ? {attributes} : {}),
    ...(methods.length ? {methods} : {}),
  }
}
