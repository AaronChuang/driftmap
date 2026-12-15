// A code model at three depths, as Archify architecture diagrams: the projects, the namespaces of one project, and the
// types of one namespace, each with what it calls outside it, the database and outside services, and how often.
import {boxWidth, place, type Placed} from './architecture-layout.js'
import type {ArchitectureModel, Component, Drill, Scope} from './architecture-model.js'
import {
  activityOf,
  addPair,
  changedPair,
  chooseLines,
  emphasized,
  innerComponents,
  pairsOf,
  total,
  type Pair,
} from './architecture-pairs.js'
import {
  bandOf,
  connectionOf,
  elsewhereComponent,
  hiddenEnds,
  elsewhereKey,
  restComponent,
  restKey,
  scopeTitle,
  sublabelOf,
  withHidden,
} from './architecture-parts.js'
import {describe, isInner} from './architecture-scope.js'
import {innerLimit, lineLimit, outerLimit} from './constants.js'
import {drawingLocale} from './words.js'

export {buildArchitectureModel, type ArchitectureModel, type Drill, type Scope} from './architecture-model.js'
export {childrenOf, trailOf, type Child} from './architecture-children.js'
export {fitArchitecture, type FittedArchitecture} from './architecture-fit.js'

const unplaced: Placed = {pos: [0, 0], size: [0, 0]}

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

export interface DrawnArchitecture {
  diagram: ArchitectureDiagram
  drill: Map<string, Drill>
  /** How many inner components were folded into the one for the rest. */
  rest: number
  /** How many of the quietest lines are left out to keep the diagram readable. */
  thinned: number
  /** Each box's component key, by its ID. */
  keys: Map<string, string>
  /** The ID of the box whose every line is drawn, when one is. */
  focused?: string | undefined
  /** What each box that stands for several holds ("Other", "elsewhere"), by its ID, by name. */
  folded: Map<string, FoldedPart[]>
}

/** One of the components a box stands for: its name, and where it leads. */
export type FoldedPart = Pick<Component, 'label' | 'sublabel' | 'drill'>

/**
 * The diagram of `scope`: its inner components (projects, a project's namespaces, a namespace's types; twelve, the
 * rest as one), the outer projects, namespaces, database and outside services they reach or are reached from (six, the
 * rest as one), and a line for each pair labelled with how many calls it carries (a request across languages
 * `HTTP · n`) and in a comparison how many of them were added and removed (24 lines). Components and lines are kept
 * by what a comparison changed first, then by how much they call and are called; every component with a line keeps
 * its strongest one, so none looks unused because its lines were the quietest. Each box says how many of its lines are
 * left out. `focus`, a component's key, draws all of that component's lines too, without moving any box.
 */
export function architectureDiagram(
  model: ArchitectureModel,
  scope: Scope,
  {comparing = false, spacing = 1, focus}: {comparing?: boolean; spacing?: number; focus?: string | undefined} = {},
): DrawnArchitecture {
  const components = innerComponents(model, scope)
  const pairs = pairsOf(model, scope)
  const activity = activityOf(pairs.values())
  // In a comparison, what a change reaches: the changed components and the pairs whose calls were added or removed.
  const touched = new Set<string>()
  if (comparing) for (const pair of pairs.values()) if (changedPair(pair)) touched.add(pair.from).add(pair.to)
  const weight = (key: string) => (comparing ? Number(components.get(key)?.changed ?? false) * 2 + Number(touched.has(key)) : 0)
  const busiest = (a: string, b: string) => weight(b) - weight(a) || (activity.get(b) ?? 0) - (activity.get(a) ?? 0)

  // The changed and busiest inner components, and outer ones; the rest of each stand as one.
  const inner = [...components.values()]
  const kept = new Set(
    inner
      .toSorted((a, b) => busiest(a.key, b.key) || a.label.localeCompare(b.label))
      .slice(0, inner.length > innerLimit ? innerLimit - 1 : innerLimit)
      .map(each => each.key),
  )
  const rest = inner.filter(each => !kept.has(each.key))
  const outerKeys = [...activity.keys()].filter(key => !isInner(scope, key))
  const outer = new Set([...outerKeys].toSorted(busiest).slice(0, outerLimit))
  const elsewhere = new Set(outerKeys.filter(key => !outer.has(key)))
  if (elsewhere.size) components.set(elsewhereKey, elsewhereComponent(elsewhere.size))
  if (rest.length) components.set(restKey, restComponent(scope, rest))
  const placeOf = (key: string) => {
    if (isInner(scope, key)) return kept.has(key) ? key : restKey
    return elsewhere.has(key) ? elsewhereKey : key
  }
  const merged = new Map<string, Pair>()
  for (const pair of pairs.values()) {
    const from = placeOf(pair.from)
    const to = placeOf(pair.to)
    if (from === to) continue
    for (const end of [from, to]) if (!components.has(end)) components.set(end, {...describe(model, scope, end), changed: false, size: 0})
    addPair(merged, from, to, pair.http, pair.statuses, pair)
  }

  const shown = [...components.values()].filter(each => !isInner(scope, each.key) || kept.has(each.key) || each.key === restKey)
  const ids = new Map(shown.map((each, index) => [each.key, `c${index}`]))
  const id = (key: string) => ids.get(key) ?? key
  const every = [...merged.values()].filter(each => ids.has(each.from) && ids.has(each.to))
  const connections = chooseLines(
    every.toSorted(
      (a, b) =>
        Number(comparing && changedPair(b)) - Number(comparing && changedPair(a)) ||
        Number(emphasized(b)) - Number(emphasized(a)) ||
        total(b) - total(a),
    ),
    lineLimit,
    each => comparing && changedPair(each),
  )
  // The boxes stand where the chosen lines put them, as wide as their most lines left out, so a focus moves none.
  const leftOut = hiddenEnds(every, new Set(connections))
  const placed = place(
    shown.map(each => ({
      id: id(each.key),
      width: boxWidth({...each, ...withHidden(sublabelOf(each), leftOut.get(each.key) ?? 0)}),
      band: bandOf(scope, each.key, connections),
    })),
    connections.map(each => ({from: id(each.from), to: id(each.to)})),
    spacing,
  )
  const focused = focus !== undefined && ids.has(focus) ? focus : undefined
  const drawn =
    focused === undefined ? connections : every.filter(each => connections.includes(each) || each.from === focused || each.to === focused)
  const hidden = hiddenEnds(every, new Set(drawn))
  const title = scopeTitle(scope)
  const innerIds = shown.filter(each => each.inner).map(each => id(each.key))
  return {
    diagram: {
      schema_version: 1,
      diagram_type: 'architecture',
      meta: {title, output: 'architecture.html', locale: drawingLocale(), legend: {mode: 'hidden'}},
      components: shown.map(each => ({
        id: id(each.key),
        type: each.type,
        label: each.label,
        ...withHidden(sublabelOf(each), hidden.get(each.key) ?? 0),
        ...(comparing && each.changed ? {change: 'modified'} : {}),
        ...(placed.get(id(each.key)) ?? unplaced),
      })),
      ...(scope.level !== 'projects' && innerIds.length && innerIds.length < shown.length
        ? {boundaries: [{kind: 'region' as const, label: title, wraps: innerIds}]}
        : {}),
      connections: drawn.map(each => connectionOf(each, comparing, id)),
      cards: [],
    },
    drill: new Map(shown.flatMap(each => (each.drill ? [[id(each.key), each.drill] as const] : []))),
    rest: rest.length,
    thinned: every.length - drawn.length,
    keys: new Map(shown.map(each => [id(each.key), each.key])),
    focused: focused === undefined ? undefined : id(focused),
    folded: foldedParts(
      id,
      rest,
      [...elsewhere].map(key => describe(model, scope, key)),
    ),
  }
}

/** The parts of the box for the rest of the inner components and of the one for the rest elsewhere, by name. */
function foldedParts(
  id: (key: string) => string,
  rest: readonly FoldedPart[],
  elsewhere: readonly FoldedPart[],
): Map<string, FoldedPart[]> {
  const byName = (parts: readonly FoldedPart[]) => parts.toSorted((a, b) => a.label.localeCompare(b.label))
  const folded = new Map<string, FoldedPart[]>()
  if (rest.length) folded.set(id(restKey), byName(rest))
  if (elsewhere.length) folded.set(id(elsewhereKey), byName(elsewhere))
  return folded
}
