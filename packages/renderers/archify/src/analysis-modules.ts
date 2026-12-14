// Each namespace as a module: how many depend on it and how many it depends on, how unstable it is, how many depend on
// it directly or not (what a change to it reaches), and its size; the hubs among them, both depended on and depending.
import {namespaceKey, type AnalysisSource} from './analysis-links.js'
import {analysisLimit} from './constants.js'

/** A module's couplings, reach and size. */
export interface ModuleMetric {
  key: string
  /** The modules that depend on it (afferent coupling). */
  ca: number
  /** The modules it depends on (efferent coupling). */
  ce: number
  /** Ce ÷ (Ca + Ce): 0 when it depends on nothing, 1 when nothing depends on it. */
  instability: number
  /** The modules that depend on it directly or through others: what a change to it can reach. */
  reach: number
  types: number
  members: number
}

/** Each node's dependents, the graph turned round. */
export function reversed(graph: ReadonlyMap<string, ReadonlySet<string>>): Map<string, Set<string>> {
  const back = new Map<string, Set<string>>()
  for (const [from, targets] of graph) {
    for (const to of targets) back.set(to, (back.get(to) ?? new Set()).add(from))
  }
  return back
}

/** The nodes that reach any of `starts` through `back` (a graph's dependents), the starts left out. */
export function dependentsOf(back: ReadonlyMap<string, ReadonlySet<string>>, starts: Iterable<string>): Set<string> {
  const from = new Set(starts)
  const seen = new Set<string>()
  const queue = [...from]
  // The array's iterator reads its length each step, so it also walks what is pushed while it runs.
  for (const node of queue) {
    for (const dependent of back.get(node) ?? []) {
      if (seen.has(dependent) || from.has(dependent)) continue
      seen.add(dependent)
      queue.push(dependent)
    }
  }
  return seen
}

/** Each module's types and members, those a comparison removed left out. */
function sizesOf({code, places}: AnalysisSource): Map<string, {types: number; members: number}> {
  const sizes = new Map<string, {types: number; members: number}>()
  for (const type of code.types.values()) {
    const place = places.get(type.id)
    if (!place || type.status === 'removed') continue
    const key = namespaceKey(place.project, place.namespace)
    const size = sizes.get(key) ?? {types: 0, members: 0}
    sizes.set(key, {types: size.types + 1, members: size.members + type.members.filter(member => member.status !== 'removed').length})
  }
  return sizes
}

/** Every module, with or without dependencies, the most reaching first. */
export function modulesOf(source: AnalysisSource, graph: ReadonlyMap<string, ReadonlySet<string>>): ModuleMetric[] {
  const back = reversed(graph)
  const sizes = sizesOf(source)
  const keys = new Set([...sizes.keys(), ...graph.keys()])
  return [...keys]
    .map(key => {
      const ce = graph.get(key)?.size ?? 0
      const ca = back.get(key)?.size ?? 0
      const size = sizes.get(key) ?? {types: 0, members: 0}
      return {key, ca, ce, instability: ca + ce ? ce / (ca + ce) : 0, reach: dependentsOf(back, [key]).size, ...size}
    })
    .toSorted((a, b) => b.reach - a.reach || b.ca - a.ca)
}

/**
 * The hubs: modules both depended on and depending, the most of both first (Ca × Ce), which know much and are known
 * by many, so a change to one spreads both ways.
 */
export const hubsOf = (modules: readonly ModuleMetric[]) =>
  modules
    .filter(each => each.ca > 0 && each.ce > 0)
    .toSorted((a, b) => b.ca * b.ce - a.ca * a.ce || b.reach - a.reach)
    .slice(0, analysisLimit)
