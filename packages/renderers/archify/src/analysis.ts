// What the analysis tab reads from the code model: dependency cycles between projects, namespaces, types, methods and entities,
// with a path around each, and the sizes and couplings that say where code grew too large or too tangled; in a
// comparison, what the change added to them.
import {analysisLimit, grownCallsMin, grownLinesMin, longMethodLines} from './constants.js'
import {linksOf, type AnalysisSource, type Level} from './analysis-links.js'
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

/** A namespace's coupling: the namespaces that depend on it (Ca), those it depends on (Ce), and Ce / (Ca + Ce). */
export interface NamespaceMetric {
  key: string
  ca: number
  ce: number
  instability: number
}

export interface Analysis {
  cycles: Record<Level, Cycle[]>
  /** In a comparison: cycles the after has and the before hadn't (or that grew), and those it no longer has. */
  introduced?: Record<Level, Cycle[]> | undefined
  resolved?: Record<Level, Cycle[]> | undefined
  /** The longest methods, those calling the most, and in a comparison those that grew. */
  longest: MethodMetric[]
  busiest: MethodMetric[]
  grown?: MethodMetric[] | undefined
  /** How many methods there are, and how many reach `longMethodLines`. */
  methods: {count: number; long: number}
  largest: TypeMetric[]
  dependent: TypeMetric[]
  depended: TypeMetric[]
  namespaces: NamespaceMetric[]
  /** In a comparison: dependencies between namespaces the after has and the before hadn't. */
  newDependencies?: Link[] | undefined
}

/** A cycle's set, as the key its before and after are matched by. */
const setKey = (cycle: Cycle) => cycle.members.join('\n')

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

/** The first `analysisLimit` of `items` by `score`, highest first, those scoring nothing left out. */
const top = <T>(items: readonly T[], score: (item: T) => number) =>
  items
    .filter(item => score(item) > 0)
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

/** Each namespace's afferent and efferent couplings and its instability, the most unstable of the depended-on first. */
function namespacesOf(links: readonly Link[]): NamespaceMetric[] {
  const graph = graphOf(links, 'after')
  const into = new Map<string, number>()
  for (const targets of graph.values()) for (const to of targets) into.set(to, (into.get(to) ?? 0) + 1)
  return [...graph.keys()]
    .map(key => {
      const ce = graph.get(key)?.size ?? 0
      const ca = into.get(key) ?? 0
      return {key, ca, ce, instability: ca + ce ? ce / (ca + ce) : 0}
    })
    .toSorted((a, b) => b.ca * b.instability - a.ca * a.instability || b.ca - a.ca)
}

/** The analysis of a code model, ordered by `order` where names tie; in a comparison, what the change added. */
export function analyze(source: AnalysisSource, comparing: boolean, order: (a: string, b: string) => number): Analysis {
  const links = linksOf(source)
  const at = (side: Side) => byLevel(level => cyclesOf(graphOf(links[level], side), order))
  const cycles = at(comparing ? 'after' : 'now')
  const methods = methodsOf(source.code.types.values(), source.calls, comparing)
  const current = methods.filter(method => method.status !== 'removed')
  const types = typesOf(source.code)
  const analysis: Analysis = {
    cycles,
    longest: top(current, method => method.lines ?? 0),
    busiest: top(current, method => method.calls),
    methods: {count: current.length, long: current.filter(method => (method.lines ?? 0) >= longMethodLines).length},
    largest: top(types, type => type.members),
    dependent: top(types, type => type.fanOut),
    depended: top(types, type => type.fanIn),
    namespaces: namespacesOf(links.namespace).slice(0, analysisLimit),
  }
  if (!comparing) return analysis
  const before = at('before')
  const differ = (one: Record<Level, Cycle[]>, other: Record<Level, Cycle[]>) =>
    byLevel(level => {
      const known = new Set(other[level].map(setKey))
      return one[level].filter(cycle => !known.has(setKey(cycle)))
    })
  const existed = graphOf(links.namespace, 'before')
  return {
    ...analysis,
    introduced: differ(cycles, before),
    resolved: differ(before, cycles),
    grown: methods
      .filter(grew)
      .toSorted((a, b) => growth(b) - growth(a))
      .slice(0, analysisLimit),
    newDependencies: links.namespace.filter(
      (link, index, all) =>
        link.status !== 'removed' &&
        !existed.get(link.from)?.has(link.to) &&
        all.findIndex(other => other.from === link.from && other.to === link.to) === index,
    ),
  }
}
