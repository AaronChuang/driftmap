// What the analysis tab reads from the code model: dependency cycles between projects, namespaces, types, methods and entities,
// with a path around each, and the sizes and couplings that say where code grew too large or too tangled; in a
// comparison, what the change added to them.
import {analysisLimit, grownCallsMin, grownLinesMin, longMethodLines} from './constants.js'
import {changeOf, type ChangeMetrics} from './analysis-change.js'
import {levels, linksOf, type AnalysisSource, type Level} from './analysis-links.js'
import {hubsOf, modulesOf, type ModuleMetric} from './analysis-modules.js'
import {cyclesOf, graphOf, type Cycle, type Link, type Side} from './cycles.js'
import type {Type} from './model-types.js'
import {declaredOf} from './source.js'

export type {Cycle, Link} from './cycles.js'
export {levels, namespaceKey, viaOf, type AnalysisSource, type Level} from './analysis-links.js'

/** One value for each level. */
const byLevel = <T>(each: (level: Level) => T): Record<Level, T> => ({
  project: each('project'),
  namespace: each('namespace'),
  type: each('type'),
  method: each('method'),
  entity: each('entity'),
})

/** A method's size and how many methods it calls, now and, in a comparison, before. */
export interface MethodMetric {
  id: string
  owner: string
  lines: number | undefined
  linesBefore?: number | undefined
  calls: number
  callsBefore?: number | undefined
  status: string
}

/** A type's size and coupling: its members, the types it depends on and the types that depend on it. */
export interface TypeMetric {
  id: string
  members: number
  fanOut: number
  fanIn: number
}

/**
 * A cycle a comparison changed: one the after has and no cycle of the before shares a member with (`added`), one whose
 * set changed (`modified`, with the before's cycle it shares the most members with), or one the before had and no
 * cycle of the after shares a member with (`removed`: its cycle is the before's).
 */
export interface CycleChange {
  level: Level
  status: 'added' | 'modified' | 'removed'
  cycle: Cycle
  before?: Cycle | undefined
}

export interface Analysis {
  cycles: Record<Level, Cycle[]>
  /** In a comparison: the cycles it added, changed and removed, level by level. */
  cycleChanges?: CycleChange[] | undefined
  /** The longest methods, those calling the most, and in a comparison those that grew. */
  longest: MethodMetric[]
  busiest: MethodMetric[]
  grown?: MethodMetric[] | undefined
  /** How many methods there are, how many have a line count (an extractor that locates them), and how many reach `longMethodLines`. */
  methods: {count: number; measured: number; long: number}
  largest: TypeMetric[]
  dependent: TypeMetric[]
  depended: TypeMetric[]
  /** Every namespace as a module: its couplings, its reach and its size; and the hubs among them. */
  modules: ModuleMetric[]
  hubs: ModuleMetric[]
  /** The types nothing in the model reaches: possibly unused. */
  unused: string[]
  /** How many dependencies between namespaces there are, in the revision shown (a comparison's after). */
  dependencies: number
  /** In a comparison: dependencies between namespaces the after has and the before hadn't, and the other way round. */
  newDependencies?: Link[] | undefined
  droppedDependencies?: Link[] | undefined
  /** In a comparison: how much it changed, how far, what it reaches, and the interfaces it changed. */
  change?: ChangeMetrics | undefined
}

/** A cycle's set, as the key its before and after are matched by. */
const setKey = (cycle: Cycle) => cycle.members.join('\n')

/** The cycle of `others` sharing the most members with `cycle`, if any shares one. */
function counterpart(cycle: Cycle, others: readonly Cycle[]): Cycle | undefined {
  const members = new Set(cycle.members)
  const [best] = others
    .map(other => ({other, shared: other.members.filter(member => members.has(member)).length}))
    .filter(each => each.shared > 0)
    .toSorted((a, b) => b.shared - a.shared)
  return best?.other
}

/**
 * The cycles a comparison changed at one level, matched by their sets: a set in both is unchanged, one in the after
 * only is a changed cycle when a cycle of the before shares a member with it, else new; one in the before only that no
 * cycle of the after shares a member with is gone (one that does is told by the after's changed cycle).
 */
function cycleChangesOf(level: Level, before: readonly Cycle[], after: readonly Cycle[]): CycleChange[] {
  const keysBefore = new Set(before.map(setKey))
  const keysAfter = new Set(after.map(setKey))
  const changed = after
    .filter(cycle => !keysBefore.has(setKey(cycle)))
    .map((cycle): CycleChange => {
      const was = counterpart(cycle, before)
      return was ? {level, status: 'modified', cycle, before: was} : {level, status: 'added', cycle}
    })
  const removed = before
    .filter(cycle => !keysAfter.has(setKey(cycle)) && !counterpart(cycle, after))
    .map((cycle): CycleChange => ({level, status: 'removed', cycle}))
  return [...changed, ...removed]
}

/** Each distinct dependency of `links` once, by its two ends. */
const distinct = (links: readonly Link[]) =>
  links.filter((link, index, all) => all.findIndex(other => other.from === link.from && other.to === link.to) === index)

/** The lines a declaration spans, when its evidence says. */
function linesOf(evidence: unknown): number | undefined {
  const declared = declaredOf(evidence)
  return declared ? declared.to - declared.from + 1 : undefined
}

/** Each method's size and calls, in each revision a comparison has. */
function methodsOf(types: Iterable<Type>, calls: AnalysisSource['calls'], comparing: boolean): MethodMetric[] {
  const callsOf = (id: string, side: Side) =>
    new Set(
      (calls.get(id) ?? []).flatMap(step => {
        const absent = (side === 'before' && step.status === 'added') || (side === 'after' && step.status === 'removed')
        return step.kind === 'calls' && !absent ? [step.to] : []
      }),
    ).size
  return [...types].flatMap(type =>
    type.members
      .filter(member => member.data.memberKind === 'method' || member.data.memberKind === 'constructor')
      .map(member => ({
        id: member.id,
        owner: type.id,
        lines: member.status === 'removed' ? undefined : linesOf(member.evidence),
        calls: callsOf(member.id, comparing ? 'after' : 'now'),
        status: member.status,
        ...(comparing
          ? {
              linesBefore: member.status === 'added' ? undefined : linesOf(member.before?.evidence ?? member.evidence),
              callsBefore: member.status === 'added' ? undefined : callsOf(member.id, 'before'),
            }
          : {}),
      })),
  )
}

/**
 * A method whose signature changed reads as one removed and one added, its id holding its parameters: an added one
 * with a removed one of the same name in the same type is that method re-signed, measured against the one it replaced.
 */
function pairResigned(methods: readonly MethodMetric[], code: AnalysisSource['code']): MethodMetric[] {
  const labelOf = (method: MethodMetric) => code.types.get(method.owner)?.members.find(each => each.id === method.id)?.label
  const keyOf = (method: MethodMetric) => `${method.owner}\n${labelOf(method) ?? method.id}`
  const removed = new Map(methods.filter(each => each.status === 'removed').map(each => [keyOf(each), each]))
  const replaced = new Set<MethodMetric>()
  const paired = methods.map(method => {
    const before = method.status === 'added' ? removed.get(keyOf(method)) : undefined
    if (!before || replaced.has(before)) return method
    replaced.add(before)
    return {...method, status: 'resigned', linesBefore: before.linesBefore, callsBefore: before.callsBefore}
  })
  return paired.filter(method => !replaced.has(method))
}

/** Whether a method grew enough to be told: longer or calling more by the thresholds, or new and already long. */
function grew(method: MethodMetric): boolean {
  if (method.status === 'removed') return false
  if (method.status === 'added') return (method.lines ?? 0) >= longMethodLines
  const lines = (method.lines ?? 0) - (method.linesBefore ?? method.lines ?? 0)
  const calls = method.calls - (method.callsBefore ?? method.calls)
  return lines >= grownLinesMin || calls >= grownCallsMin
}

/** The growth a method is ranked by: its lines added, else its own lines when it is new. */
const growth = (method: MethodMetric) => (method.status === 'added' ? (method.lines ?? 0) : (method.lines ?? 0) - (method.linesBefore ?? 0))

/** The first `analysisLimit` of `items` by `score`, highest first (ties by `tie`), those scoring nothing left out. */
const top = <T>(items: readonly T[], score: (item: T) => number, tie: (item: T) => number = () => 0) =>
  items
    .filter(item => score(item) > 0)
    // Sorting is stable: by the tie first, then by the score, the tie orders what scores the same.
    .toSorted((a, b) => tie(b) - tie(a))
    .toSorted((a, b) => score(b) - score(a))
    .slice(0, analysisLimit)

/** Each type's members and its fan-out and fan-in among the model's types. */
function typesOf(code: AnalysisSource['code']): TypeMetric[] {
  const out = new Map<string, Set<string>>()
  const into = new Map<string, Set<string>>()
  for (const {from, to, status} of code.edges) {
    if (status === 'removed') continue
    out.set(from, (out.get(from) ?? new Set()).add(to))
    into.set(to, (into.get(to) ?? new Set()).add(from))
  }
  return [...code.types.values()]
    .filter(type => type.status !== 'removed')
    .map(type => ({id: type.id, members: type.members.length, fanOut: out.get(type.id)?.size ?? 0, fanIn: into.get(type.id)?.size ?? 0}))
}

/** The analysis of a code model, ordered by `order` where names tie; in a comparison, what the change added. */
export function analyze(source: AnalysisSource, comparing: boolean, order: (a: string, b: string) => number): Analysis {
  const links = linksOf(source)
  const at = (side: Side) => byLevel(level => cyclesOf(graphOf(links[level], side), order))
  const cycles = at(comparing ? 'after' : 'now')
  const methods = methodsOf(source.code.types.values(), source.calls, comparing)
  const current = methods.filter(method => method.status !== 'removed')
  const types = typesOf(source.code)
  const shown = graphOf(links.namespace, comparing ? 'after' : 'now')
  const modules = modulesOf(source, shown)
  const analysis: Analysis = {
    cycles,
    longest: top(current, method => method.lines ?? 0),
    // Methods calling as many: the longer first, as the longest are ranked.
    busiest: top(
      current,
      method => method.calls,
      method => method.lines ?? 0,
    ),
    methods: {
      count: current.length,
      measured: current.filter(method => method.lines !== undefined).length,
      long: current.filter(method => (method.lines ?? 0) >= longMethodLines).length,
    },
    largest: top(types, type => type.members),
    dependent: top(types, type => type.fanOut),
    depended: top(types, type => type.fanIn),
    modules,
    hubs: hubsOf(modules),
    unused: [...(source.code.unusedTypes ?? [])],
    dependencies: [...shown.values()].reduce((sum, targets) => sum + targets.size, 0),
  }
  if (!comparing) return analysis
  const before = at('before')
  const existed = graphOf(links.namespace, 'before')
  const remains = graphOf(links.namespace, 'after')
  return {
    ...analysis,
    change: changeOf(source, shown, source.tables),
    cycleChanges: levels.flatMap(level => cycleChangesOf(level, before[level], cycles[level])),
    grown: pairResigned(methods, source.code)
      .filter(grew)
      .toSorted((a, b) => growth(b) - growth(a))
      .slice(0, analysisLimit),
    newDependencies: distinct(links.namespace.filter(link => link.status !== 'removed' && !existed.get(link.from)?.has(link.to))),
    droppedDependencies: distinct(links.namespace.filter(link => link.status !== 'added' && !remains.get(link.from)?.has(link.to))),
  }
}
