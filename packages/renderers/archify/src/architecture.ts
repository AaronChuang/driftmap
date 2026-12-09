// A code model at three depths, as Archify architecture diagrams: the projects, the namespaces of one project, and the
// types of one namespace, each with what it calls outside it, the database and outside services, and how often.

import type {Row} from './model.js'
import {drawingLocale, t} from './words.js'

/** What an architecture diagram shows: all projects, one project's namespaces, or one namespace's types. */
export type Scope = {level: 'projects'} | {level: 'project'; project: string} | {level: 'namespace'; project: string; namespace: string}

interface TypeInfo {
  project: string
  namespace: string
  changed: boolean
}

interface Link {
  from: string
  to: string
  kind: 'calls' | 'requests' | 'database' | 'external'
  status: string
}

export interface ArchitectureModel {
  byId: Map<string, Row>
  /** The type that declares each member. */
  owner: Map<string, string>
  types: Map<string, TypeInfo>
  /** Every call, request, statement, entity write and outside contact, from the element that makes it. */
  links: Link[]
}

export function buildArchitectureModel(entities: readonly Row[], relationships: readonly Row[]): ArchitectureModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const owner = new Map<string, string>()
  for (const row of relationships)
    if (row.kind === 'contains' && row.from && row.to && byId.get(row.to)?.kind === 'member') owner.set(row.to, row.from)
  const types = new Map<string, TypeInfo>()
  for (const row of entities) {
    if (row.kind !== 'type' || row.data.stub === true || typeof row.data.project !== 'string') continue
    types.set(row.id, {project: row.data.project, namespace: namespaceOf(row), changed: row.status !== 'unchanged'})
  }
  for (const [member, type] of owner) {
    const info = types.get(type)
    if (info && byId.get(member)?.status !== 'unchanged') info.changed = true
  }
  // An outside call a request to a web action stands for is that request.
  const requested = new Set<string>()
  for (const row of relationships) if (row.kind === 'requests' && typeof row.data.external === 'string') requested.add(row.data.external)
  const links: Link[] = []
  for (const row of relationships) {
    const {from, to} = row
    if (!from || !to) continue
    if (row.kind === 'calls' || row.kind === 'requests') links.push({from, to, kind: row.kind, status: row.status})
    else if (row.kind === 'runs' || row.kind === 'persists') links.push({from, to: 'database', kind: 'database', status: row.status})
    else if (row.kind === 'contacts' && !requested.has(to)) {
      const external = byId.get(to)
      const name =
        external?.data.category === 'package' && typeof external.data.assembly === 'string'
          ? external.data.assembly
          : t('外部 HTTP', 'Outside HTTP')
      links.push({from, to: `external:${name}`, kind: 'external', status: row.status})
    }
  }
  return {byId, owner, types, links}
}

/** A C# type's namespace, or the folder of a TypeScript type's file. */
function namespaceOf(row: Row): string {
  const namespace = typeof row.data.namespace === 'string' ? row.data.namespace : ''
  if (String(row.data.project).endsWith('.csproj')) return namespace || '(global)'
  return namespace.includes('/') ? namespace.slice(0, namespace.lastIndexOf('/')) : namespace || '(root)'
}

/** An Archify architecture diagram: what `compileArchitecture` reads. */
export interface ArchitectureDiagram {
  schema_version: 1
  diagram_type: 'architecture'
  meta: {title: string; output: string; locale: string; legend: {mode: 'hidden'}}
  components: {
    id: string
    type: string
    label: string
    sublabel?: string
    change?: string
    emphasis?: string
    pos: [number, number]
    size: [number, number]
  }[]
  boundaries?: {kind: 'region'; label: string; wraps: string[]}[]
  connections: {from: string; to: string; label?: string; variant?: string; change?: string}[]
  cards: []
}

/** Where a component leads: a deeper scope, or a type's class diagram. */
export type Drill = {scope: Scope} | {type: string}

export interface DrawnArchitecture {
  diagram: ArchitectureDiagram
  drill: Map<string, Drill>
  /** How many inner components were folded into the one for the rest. */
  rest: number
  /** How many of the quietest lines are left out to keep the diagram readable. */
  thinned: number
}

/** At most this many inner and outer boxes, and lines: Archify routes every line clear of every box. */
const innerLimit = 12
const outerLimit = 6
const lineLimit = 24

interface Component {
  key: string
  type: string
  label: string
  sublabel?: string | undefined
  inner: boolean
  changed: boolean
  drill?: Drill | undefined
  size: number
}

/**
 * The diagram of `scope`: its inner components (projects, a project's namespaces, a namespace's types; twelve, the
 * rest as one), the outer projects, namespaces, database and outside services they reach or are reached from (six, the
 * rest as one), and a line for each pair labelled with how many calls it carries (a request across languages
 * `HTTP · n`) and in a comparison how many of them were added and removed (24 lines). Components and lines are kept
 * by what a comparison changed first, then by how much they call and are called.
 */
export function architectureDiagram(model: ArchitectureModel, scope: Scope, {comparing = false, spacing = 1} = {}): DrawnArchitecture {
  const components = new Map<string, Component>()
  const keyOfType = (type: string): string | undefined => {
    const info = model.types.get(type)
    if (!info) return undefined
    if (scope.level === 'projects' || info.project !== scope.project) return `project:${info.project}`
    if (scope.level === 'project' || info.namespace !== scope.namespace) return `namespace:${info.namespace}`
    return `type:${type}`
  }
  const note = (key: string, type?: string) => {
    const known = components.get(key)
    if (known) {
      if (type && model.types.get(type)?.changed) known.changed = true
      known.size++
      return
    }
    components.set(key, {...describe(model, scope, key, type), changed: Boolean(type && model.types.get(type)?.changed), size: 1})
  }
  for (const type of model.types.keys()) {
    const key = keyOfType(type)!
    if (isInner(scope, key)) note(key, type)
  }

  // Each pair of components, by how many calls of each status it carries.
  const pairs = new Map<string, {from: string; to: string; http: boolean; statuses: Map<string, number>}>()
  for (const link of model.links) {
    const fromType = model.owner.get(link.from) ?? link.from
    const from = keyOfType(fromType)
    const to = link.kind === 'database' || link.kind === 'external' ? link.to : keyOfType(model.owner.get(link.to) ?? link.to)
    if (!from || !to || from === to || (!isInner(scope, from) && !isInner(scope, to))) continue
    const pair = `${from}>${to}`
    const known = pairs.get(pair) ?? {from, to, http: false, statuses: new Map()}
    known.http ||= link.kind === 'requests'
    known.statuses.set(link.status, (known.statuses.get(link.status) ?? 0) + 1)
    pairs.set(pair, known)
  }
  const activity = new Map<string, number>()
  for (const {from, to, statuses} of pairs.values()) {
    const count = [...statuses.values()].reduce((sum, each) => sum + each, 0)
    for (const end of [from, to]) activity.set(end, (activity.get(end) ?? 0) + count)
  }

  // In a comparison, what a change reaches: the changed components and the pairs whose calls were added or removed.
  const changedPair = (pair: {statuses: Map<string, number>}) =>
    comparing && [...pair.statuses.keys()].some(status => status !== 'unchanged')
  const touched = new Set<string>()
  for (const pair of pairs.values()) if (changedPair(pair)) touched.add(pair.from).add(pair.to)
  const weight = (key: string) => (comparing ? Number(components.get(key)?.changed ?? false) * 2 + Number(touched.has(key)) : 0)

  // The changed and busiest inner components; the rest stand as one.
  const inner = [...components.values()].filter(each => each.inner)
  const kept = new Set(
    inner
      .sort(
        (a, b) =>
          weight(b.key) - weight(a.key) || (activity.get(b.key) ?? 0) - (activity.get(a.key) ?? 0) || a.label.localeCompare(b.label),
      )
      .slice(0, inner.length > innerLimit ? innerLimit - 1 : innerLimit)
      .map(each => each.key),
  )
  const restKey = 'rest'
  const rest = inner.filter(each => !kept.has(each.key))
  // The busiest outer components; the rest stand as one too.
  const outer = new Set(
    [...activity.keys()]
      .filter(key => !isInner(scope, key))
      .sort((a, b) => weight(b) - weight(a) || activity.get(b)! - activity.get(a)!)
      .slice(0, outerLimit),
  )
  const elsewhereKey = 'elsewhere'
  const elsewhere = new Set([...activity.keys()].filter(key => !isInner(scope, key) && !outer.has(key)))
  if (elsewhere.size)
    components.set(elsewhereKey, {
      key: elsewhereKey,
      type: 'external',
      label: t(`其他 ${elsewhere.size} 處`, `${elsewhere.size} elsewhere`),
      inner: false,
      changed: false,
      size: 0,
    })
  const placeOf = (key: string) => (isInner(scope, key) ? (kept.has(key) ? key : restKey) : elsewhere.has(key) ? elsewhereKey : key)
  if (rest.length) {
    components.set(restKey, {
      key: restKey,
      type: inner[0]!.type,
      label: t(
        `其他 ${rest.length} 個${scope.level === 'projects' ? '專案' : scope.level === 'project' ? '命名空間' : '型別'}`,
        `${rest.length} other ${scope.level === 'projects' ? 'projects' : scope.level === 'project' ? 'namespaces' : 'types'}`,
      ),
      inner: true,
      changed: rest.some(each => each.changed),
      size: rest.reduce((sum, each) => sum + each.size, 0),
    })
  }

  const merged = new Map<string, {from: string; to: string; http: boolean; statuses: Map<string, number>}>()
  for (const pair of pairs.values()) {
    const from = placeOf(pair.from)
    const to = placeOf(pair.to)
    if (from === to) continue
    for (const end of [from, to]) if (!components.has(end)) components.set(end, {...describe(model, scope, end), changed: false, size: 0})
    const key = `${from}>${to}`
    const known = merged.get(key) ?? {from, to, http: false, statuses: new Map()}
    known.http ||= pair.http
    for (const [status, count] of pair.statuses) known.statuses.set(status, (known.statuses.get(status) ?? 0) + count)
    merged.set(key, known)
  }

  const shown = [...components.values()].filter(each => !isInner(scope, each.key) || kept.has(each.key) || each.key === restKey)
  const ids = new Map(shown.map((each, index) => [each.key, `c${index}`]))
  const drill = new Map<string, Drill>()
  for (const each of shown) if (each.drill) drill.set(ids.get(each.key)!, each.drill)
  const innerIds = shown.filter(each => each.inner).map(each => ids.get(each.key)!)
  const total = (each: {statuses: Map<string, number>}) => [...each.statuses.values()].reduce((sum, count) => sum + count, 0)
  const every = [...merged.values()].filter(each => ids.has(each.from) && ids.has(each.to))
  const connections = every
    .sort((a, b) => Number(changedPair(b)) - Number(changedPair(a)) || Number(b.http) - Number(a.http) || total(b) - total(a))
    .slice(0, lineLimit)
  // An outer component stands above the inner ones when it mostly calls into them, else below; stores at the bottom.
  const bandOf = (key: string): Band => {
    if (isInner(scope, key)) return 'inner'
    if (key === 'database' || key.startsWith('external:') || key === elsewhereKey) return 'store'
    const calling = connections.filter(each => each.from === key).reduce((sum, each) => sum + total(each), 0)
    const called = connections.filter(each => each.to === key).reduce((sum, each) => sum + total(each), 0)
    return calling > called ? 'above' : 'below'
  }
  const placed = place(
    shown.map(each => ({id: ids.get(each.key)!, width: boxWidth(each), band: bandOf(each.key)})),
    connections.map(each => ({from: ids.get(each.from)!, to: ids.get(each.to)!})),
    spacing,
  )
  const title =
    scope.level === 'projects' ? t('專案', 'Projects') : scope.level === 'project' ? projectLabel(scope.project) : scope.namespace
  return {
    diagram: {
      schema_version: 1,
      diagram_type: 'architecture',
      meta: {title, output: 'architecture.html', locale: drawingLocale(), legend: {mode: 'hidden'}},
      components: shown.map(each => ({
        id: ids.get(each.key)!,
        type: each.type,
        label: each.label,
        ...(each.sublabel
          ? {sublabel: each.sublabel}
          : each.inner && each.size && !each.key.startsWith('type:')
            ? {sublabel: t(`${each.size} 個型別`, `${each.size} types`)}
            : {}),
        ...(comparing && each.changed ? {change: 'modified'} : {}),
        ...placed.get(ids.get(each.key)!)!,
      })),
      ...(scope.level !== 'projects' && innerIds.length && innerIds.length < shown.length
        ? {boundaries: [{kind: 'region' as const, label: title, wraps: innerIds}]}
        : {}),
      connections: connections.map(each => {
        const total = [...each.statuses.values()].reduce((sum, count) => sum + count, 0)
        const added = each.statuses.get('added') ?? 0
        const removed = each.statuses.get('removed') ?? 0
        const counted =
          comparing && (added || removed)
            ? `${total}（${[added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ')}）`
            : String(total)
        const change = !comparing
          ? undefined
          : added === total
            ? 'added'
            : removed === total
              ? 'removed'
              : added || removed
                ? 'modified'
                : undefined
        return {
          from: ids.get(each.from)!,
          to: ids.get(each.to)!,
          label: each.http ? `HTTP · ${counted}` : counted,
          ...(each.http ? {variant: 'emphasis'} : each.to.startsWith('external:') ? {variant: 'dashed'} : {}),
          ...(change ? {change} : {}),
        }
      }),
      cards: [],
    },
    drill,
    rest: rest.length,
    thinned: every.length - connections.length,
  }
}

type Band = 'above' | 'inner' | 'below' | 'store'

const boxHeight = 64
const baseLayerGap = 110
const baseColumnGap = 64
const layerWidth = 6

/** A component's box, wide enough for its name and its sublabel. */
function boxWidth(component: Component): number {
  const sublabel = component.sublabel ?? (component.size ? t(`${component.size} 個型別`, `${component.size} types`) : '')
  return Math.max(150, Math.ceil(Math.max(component.label.length * 7.4, sublabel.length * 5.5) + 48))
}

/**
 * Positions for the boxes, in bands top to bottom: the outer ones that call in, the inner ones, the outer ones called,
 * then the database and outside services, at most six to a row. The inner ones stand in layers along the calls, each
 * below every box that calls it (cycles broken where a depth-first walk meets them), the ones without lines last;
 * within a row boxes follow the average position of their callers, so lines run down rather than across.
 */
function place(boxes: readonly {id: string; width: number; band: Band}[], lines: readonly {from: string; to: string}[], spacing: number) {
  const columnGap = baseColumnGap * spacing
  const layerGap = baseLayerGap * spacing
  const out = new Map(boxes.map(box => [box.id, [] as string[]]))
  const into = new Map(boxes.map(box => [box.id, [] as string[]]))
  for (const {from, to} of lines) {
    out.get(from)?.push(to)
    into.get(to)?.push(from)
  }
  // Depth: the longest path of calls into a box, over the edges a depth-first walk keeps.
  const state = new Map<string, number>()
  const kept = new Set<string>()
  const visit = (id: string) => {
    state.set(id, 1)
    for (const next of out.get(id)!) {
      if (!state.get(next)) {
        kept.add(`${id}>${next}`)
        visit(next)
      } else if (state.get(next) === 2) kept.add(`${id}>${next}`)
    }
    state.set(id, 2)
  }
  for (const box of [...boxes].sort((a, b) => into.get(a.id)!.length - into.get(b.id)!.length)) if (!state.get(box.id)) visit(box.id)
  const depth = new Map<string, number>()
  const depthOf = (id: string): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    depth.set(id, 0)
    const value = Math.max(
      0,
      ...into
        .get(id)!
        .filter(from => kept.has(`${from}>${id}`))
        .map(from => depthOf(from) + 1),
    )
    depth.set(id, value)
    return value
  }
  const of = (band: Band) => boxes.filter(box => box.band === band).map(box => box.id)
  const connected = (id: string) => out.get(id)!.length + into.get(id)!.length > 0
  const layers: string[][] = []
  for (const id of of('inner').filter(connected)) (layers[depthOf(id)] ??= []).push(id)
  const rows = [
    ...chunk(of('above'), layerWidth),
    ...layers.filter(Boolean).flatMap(layer => chunk(layer, layerWidth)),
    ...chunk(
      of('inner').filter(id => !connected(id)),
      layerWidth,
    ),
    ...chunk(of('below'), layerWidth),
    ...chunk(of('store'), layerWidth),
  ]

  const width = new Map(boxes.map(box => [box.id, box.width]))
  const centre = new Map<string, number>()
  const rowWidth = (row: readonly string[]) => row.reduce((sum, id) => sum + width.get(id)! + columnGap, -columnGap)
  const widest = Math.max(...rows.map(rowWidth))
  const positions = new Map<string, {pos: [number, number]; size: [number, number]}>()
  rows.forEach((row, index) => {
    if (index) {
      const average = (id: string) => {
        const placedCallers = into.get(id)!.filter(from => centre.has(from))
        return placedCallers.length ? placedCallers.reduce((sum, from) => sum + centre.get(from)!, 0) / placedCallers.length : widest / 2
      }
      row.sort((a, b) => average(a) - average(b))
    }
    let x = 40 + (widest - rowWidth(row)) / 2
    for (const id of row) {
      positions.set(id, {pos: [Math.round(x), 80 + index * (boxHeight + layerGap)], size: [width.get(id)!, boxHeight]})
      centre.set(id, x + width.get(id)! / 2)
      x += width.get(id)! + columnGap
    }
  })
  return positions
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size))
  return rows
}

/** Whether a component is what `scope` is about rather than something it reaches. */
function isInner(scope: Scope, key: string): boolean {
  if (key === 'rest') return true
  if (scope.level === 'projects') return key.startsWith('project:')
  if (scope.level === 'project') return key.startsWith('namespace:')
  return key.startsWith('type:')
}

function projectLabel(project: string): string {
  // A project whose build file is at the repository's root (`pom.xml`), or a model of the whole repository (`.`).
  if (!project.includes('/') && !project.endsWith('.csproj')) return t('根目錄', '(root)')
  return project.endsWith('.csproj')
    ? project
        .split('/')
        .at(-1)!
        .replace(/\.csproj$/u, '')
    : project.split('/').slice(0, -1).join('/') || project
}

/** A namespace by its last two parts: `Shop.Api.Services` reads `Api.Services`, `src/app/core` reads `app/core`. */
function namespaceLabel(namespace: string): string {
  const parts = namespace.split(/[./]/u).filter(Boolean)
  return parts.length > 2
    ? `…${namespace.includes('/') ? '/' : '.'}${parts.slice(-2).join(namespace.includes('/') ? '/' : '.')}`
    : namespace
}

function describe(model: ArchitectureModel, scope: Scope, key: string, type?: string): Omit<Component, 'changed' | 'size'> {
  if (key === 'database') return {key, type: 'database', label: t('資料庫', 'Database'), inner: false}
  if (key.startsWith('external:')) return {key, type: 'external', label: key.slice('external:'.length), inner: false}
  const inner = isInner(scope, key)
  if (key.startsWith('project:')) {
    const project = key.slice('project:'.length)
    return {key, type: kindOf(project), label: projectLabel(project), inner, drill: {scope: {level: 'project', project}}}
  }
  const project = scope.level === 'projects' ? '' : scope.project
  if (key.startsWith('namespace:')) {
    const namespace = key.slice('namespace:'.length)
    return {
      key,
      type: kindOf(project),
      label: namespaceLabel(namespace),
      ...(inner ? {} : {sublabel: projectLabel(project)}),
      inner,
      drill: {scope: {level: 'namespace', project, namespace}},
    }
  }
  const id = type ?? key.slice('type:'.length)
  const kind = model.byId.get(id)?.data.typeKind
  return {
    key,
    type: kindOf(project),
    label: model.byId.get(id)?.label ?? id,
    ...(typeof kind === 'string' ? {sublabel: kind} : {}),
    inner,
    drill: {type: id},
  }
}

function kindOf(project: string): string {
  return project.endsWith('.csproj') ? 'backend' : 'frontend'
}

interface Diagnostic {
  code?: string
  message?: string
  subject?: {collection?: string; index?: number}
}

export interface FittedArchitecture {
  svg: string
  /** How many lines are drawn without their label, and how many are left out, for want of room. */
  unlabelled: number
  omitted: number
}

/**
 * `render(make(spacing))`, made to fit: a label Archify finds overlapping is dropped, and a line it cannot route
 * clear of other boxes is tried again with the boxes spread wider (`spacing` 1, 1.8, 2.6), then left out. Any other
 * problem is thrown as Archify reported it.
 */
export function fitArchitecture(
  make: (spacing: number) => ArchitectureDiagram,
  render: (diagram: ArchitectureDiagram) => string,
): FittedArchitecture {
  const spacings = [1, 1.8, 2.6]
  for (const [round, spacing] of spacings.entries()) {
    const diagram = make(spacing)
    const original = diagram.connections
    const unlabelled = new Set<number>()
    const omitted = new Set<number>()
    for (let attempt = 0; attempt < 12; attempt++) {
      // The connections drawn this attempt, by their index in `original`.
      const drawn = original.map((_, index) => index).filter(index => !omitted.has(index))
      const connections = drawn.map(index => {
        const connection = original[index]!
        if (!unlabelled.has(index)) return connection
        const {label: _label, ...rest} = connection
        return rest
      })
      try {
        const svg = render({...diagram, connections})
        return {svg, unlabelled: unlabelled.size, omitted: omitted.size}
      } catch (error) {
        const diagnostics = (error as {archifyDiagnostics?: Diagnostic[]}).archifyDiagnostics ?? []
        const overlaps = diagnostics.filter(
          ({code, subject}) => code === 'architecture/connection-label-overlap' && subject?.collection === 'connections',
        )
        const blocked = diagnostics.filter(
          ({code, message}) => code === 'layout/constraint' && message?.includes('[clean-flow/edge-through-node]'),
        )
        if (!diagnostics.length || overlaps.length + blocked.length < diagnostics.length) throw error
        if (overlaps.length) {
          for (const {subject} of overlaps) unlabelled.add(drawn[subject!.index!]!)
          continue
        }
        if (round < spacings.length - 1) break
        for (const {message} of blocked) {
          const index = Number(/connections\[(\d+)\]/u.exec(message ?? '')?.[1])
          if (Number.isInteger(index) && drawn[index] !== undefined) omitted.add(drawn[index]!)
        }
      }
    }
  }
  throw new Error('Archify could not fit the diagram: its lines cannot be routed clear of the boxes.')
}

export interface Child {
  key: string
  label: string
  /** Its project, for a namespace; its kind, for a type. */
  detail: string
  types: number
  changed: boolean
  drill: Drill
}

/** What `scope` holds, one level down: its projects, namespaces or types, changed ones first in a comparison. */
export function childrenOf(model: ArchitectureModel, scope: Scope, comparing: boolean): Child[] {
  const children = new Map<string, Child>()
  for (const [type, info] of model.types) {
    if (scope.level !== 'projects' && info.project !== scope.project) continue
    if (scope.level === 'namespace' && info.namespace !== scope.namespace) continue
    const key =
      scope.level === 'projects' ? `project:${info.project}` : scope.level === 'project' ? `namespace:${info.namespace}` : `type:${type}`
    const known = children.get(key)
    if (known) {
      known.types++
      known.changed ||= info.changed
      continue
    }
    const described = describe(model, scope, key, type)
    children.set(key, {
      key,
      label: described.label,
      detail: scope.level === 'namespace' ? (described.sublabel ?? '') : scope.level === 'project' ? info.namespace : info.project,
      types: 1,
      changed: info.changed,
      drill: described.drill!,
    })
  }
  return [...children.values()].sort((a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label))
}

/** The scopes from all projects down to `scope`, for a breadcrumb, each with its label. */
export function trailOf(scope: Scope): {scope: Scope; label: string}[] {
  const trail: {scope: Scope; label: string}[] = [{scope: {level: 'projects'}, label: t('全部專案', 'All projects')}]
  if (scope.level !== 'projects') trail.push({scope: {level: 'project', project: scope.project}, label: projectLabel(scope.project)})
  if (scope.level === 'namespace') trail.push({scope, label: namespaceLabel(scope.namespace)})
  return trail
}
