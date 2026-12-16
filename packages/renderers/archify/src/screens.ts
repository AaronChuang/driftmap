// The screens a comparison affects, for a reader who isn't an engineer: each page (its route) and the components and
// controls on it whose flow reaches a change. A component is on the pages its router shows it at (`data.routes`), or,
// when no route names it, on those of the components that render or call it, nearest first.
import {screenSearchDepth} from './constants.js'
import type {Model} from './model-types.js'
import type {Entry, SequenceModel} from './sequence-model.js'
import type {AffectedEntry} from './summary.js'

/** An affected control or other entry of a component, with whether it is new or gone. */
export interface ScreenEntry {
  entry: Entry
  status: string
}

export interface ScreenComponent {
  owner: string
  label: string
  entries: ScreenEntry[]
}

/** A page by its route, or the components no route reaches (`path` undefined). */
export interface Screen {
  path?: string | undefined
  components: ScreenComponent[]
}

const routesOf = (code: Pick<Model, 'types'>, type: string): string[] => {
  const routes = code.types.get(type)?.data.routes
  return Array.isArray(routes) ? routes.filter(route => typeof route === 'string') : []
}

/** The types whose members call each type's members: a parent rendering a child component calls its setup. */
function callersOf(flows: Pick<SequenceModel, 'steps' | 'owner'>): Map<string, Set<string>> {
  const callers = new Map<string, Set<string>>()
  for (const [member, steps] of flows.steps) {
    const from = flows.owner.get(member)
    for (const step of steps) {
      const to = step.kind === 'calls' ? flows.owner.get(step.to) : undefined
      if (!from || !to || from === to) continue
      const known = callers.get(to) ?? new Set<string>()
      known.add(from)
      callers.set(to, known)
    }
  }
  return callers
}

/** The routes a type is shown at: its own, else the nearest routed types' that call it, within `screenSearchDepth`. */
function pagesOf(code: Pick<Model, 'types'>, callers: ReadonlyMap<string, ReadonlySet<string>>, type: string): string[] {
  const seen = new Set([type])
  let level = [type]
  for (let depth = 0; depth <= screenSearchDepth && level.length; depth++) {
    const routed = [...new Set(level.flatMap(each => routesOf(code, each)))]
    if (routed.length) return routed.toSorted()
    level = level.flatMap(each => [...(callers.get(each) ?? [])].filter(caller => !seen.has(caller)))
    for (const each of level) seen.add(each)
  }
  return []
}

/** Pages by their route, the components no route reaches last. */
function byPath(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined)
  return a.localeCompare(b)
}

/** The pages the affected UI entries are on, by route, each with its components and their entries; unrouted ones last. */
export function screensOf(
  affected: readonly AffectedEntry[],
  code: Pick<Model, 'types'>,
  flows: Pick<SequenceModel, 'steps' | 'owner'>,
): Screen[] {
  const callers = callersOf(flows)
  const byPage = new Map<string | undefined, Map<string, ScreenComponent>>()
  for (const {entry, status} of affected) {
    const pages = pagesOf(code, callers, entry.owner)
    for (const page of pages.length ? pages : [undefined]) {
      const components = byPage.get(page) ?? new Map<string, ScreenComponent>()
      byPage.set(page, components)
      const component = components.get(entry.owner) ?? {owner: entry.owner, label: entry.ownerLabel, entries: []}
      components.set(entry.owner, component)
      component.entries.push({entry, status})
    }
  }
  return [...byPage]
    .toSorted(([a], [b]) => byPath(a, b))
    .map(([path, components]) => ({...(path === undefined ? {} : {path}), components: [...components.values()]}))
}
