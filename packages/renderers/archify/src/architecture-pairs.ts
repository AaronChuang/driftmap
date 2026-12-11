// The calls between an architecture diagram's components, counted by pair and by component.
import type {ArchitectureModel, Component, Scope} from './architecture-model.js'
import {describe, isInner, keyOfType} from './architecture-scope.js'

/** The calls between two components, by status, and whether a request across languages is among them. */
export interface Pair {
  from: string
  to: string
  http: boolean
  statuses: Map<string, number>
}

export const total = (pair: Pair) => [...pair.statuses.values()].reduce((sum, count) => sum + count, 0)
export const changedPair = (pair: Pair) => [...pair.statuses.keys()].some(status => status !== 'unchanged')

/** The inner components of `scope`, each with how many types it holds and whether any changed. */
export function innerComponents(model: ArchitectureModel, scope: Scope): Map<string, Component> {
  const components = new Map<string, Component>()
  for (const [type, info] of model.types) {
    const key = keyOfType(model, scope, type)
    if (!key || !isInner(scope, key)) continue
    const known = components.get(key)
    if (known) {
      known.changed ||= info.changed
      known.size++
    } else components.set(key, {...describe(model, scope, key, type), changed: info.changed, size: 1})
  }
  return components
}

/** Each pair of components the model's links join, at least one of them inner, by how many calls of each status. */
export function pairsOf(model: ArchitectureModel, scope: Scope): Map<string, Pair> {
  const pairs = new Map<string, Pair>()
  for (const link of model.links) {
    const from = keyOfType(model, scope, model.owner.get(link.from) ?? link.from)
    const outside = link.kind === 'database' || link.kind === 'external'
    const to = outside ? link.to : keyOfType(model, scope, model.owner.get(link.to) ?? link.to)
    if (!from || !to || from === to || (!isInner(scope, from) && !isInner(scope, to))) continue
    addPair(pairs, from, to, link.kind === 'requests', [[link.status, 1]])
  }
  return pairs
}

export function addPair(
  pairs: Map<string, Pair>,
  from: string,
  to: string,
  http: boolean,
  statuses: Iterable<readonly [string, number]>,
): void {
  const key = `${from}>${to}`
  const known = pairs.get(key) ?? {from, to, http: false, statuses: new Map<string, number>()}
  known.http ||= http
  for (const [status, count] of statuses) known.statuses.set(status, (known.statuses.get(status) ?? 0) + count)
  pairs.set(key, known)
}

/** How many calls each component makes and takes. */
export function activityOf(pairs: Iterable<Pair>): Map<string, number> {
  const activity = new Map<string, number>()
  for (const pair of pairs) {
    const count = total(pair)
    for (const end of [pair.from, pair.to]) activity.set(end, (activity.get(end) ?? 0) + count)
  }
  return activity
}

/**
 * The lines drawn, at most `limit`, from `lines` in the order they are preferred: the ones `first` picks (what a
 * comparison changed); then each line that reaches a component no line drawn so far reaches, so every component that
 * has a line keeps its strongest; then the rest. Drawn in the order given.
 */
export function chooseLines(lines: readonly Pair[], limit: number, first: (line: Pair) => boolean = () => false): Pair[] {
  const chosen = new Set<Pair>()
  const reached = new Set<string>()
  const take = (line: Pair) => {
    chosen.add(line)
    reached.add(line.from).add(line.to)
  }
  for (const line of lines) if (chosen.size < limit && first(line)) take(line)
  for (const line of lines) if (chosen.size < limit && !(reached.has(line.from) && reached.has(line.to))) take(line)
  for (const line of lines) if (chosen.size < limit) take(line)
  return lines.filter(line => chosen.has(line))
}
