// The analysis tab's findings, in two views: what a change did (its scale, spread, reach, structure, interfaces and
// growth) and how the project stands (its cycles, hubs, modules and sizes). Each view opens on an overview of its
// numbers, then its findings by the kind of problem, one row each. A cycle is a finding of its own, with the steps
// around it and the step with the fewest relationships behind it, where breaking it starts; the rest are a table each.
import {levels, type Analysis, type Cycle, type CycleChange, type Level} from './analysis.js'
import {analysisCycleLimit} from './constants.js'
import type {TypeEdge} from './model-types.js'

/** Which of the analysis's two views shows: what a comparison changed, or how the project stands. */
export type AnalysisView = 'change' | 'project'

/** The findings that are a table rather than a cycle. */
export type TableKind =
  | 'touched'
  | 'impact'
  | 'links'
  | 'api'
  | 'schema'
  | 'grown'
  | 'hubs'
  | 'modules'
  | 'dependent'
  | 'depended'
  | 'longest'
  | 'busiest'
  | 'complex'
  | 'largest'
  | 'unused'
  | 'entities'

export interface OverviewFinding {
  kind: 'overview'
  id: 'overview'
}

export interface CycleFinding {
  kind: 'cycle'
  id: string
  level: Level
  cycle: Cycle
  /** In a comparison, what the change did to it; none for a cycle it left as it was. */
  change?: CycleChange['status'] | undefined
  /** The before's cycle a changed one was matched with. */
  before?: Cycle | undefined
}

export interface TableFinding {
  kind: TableKind
  id: string
  /** How many rows its table has. */
  count: number
}

export type Finding = OverviewFinding | CycleFinding | TableFinding

/**
 * The groups of each view, in the order a reader works through them. A change: how far it spread and what it reaches
 * (the parts a line-by-line review misses most), the structure it changed, its interfaces, and its growth. A project:
 * its cycles between modules, the finer ones, its couplings, its sizes, and the entities' navigations an ORM expects.
 */
export type GroupKey = 'overview' | 'spread' | 'structure' | 'interface' | 'growth' | 'cycles' | 'finer' | 'coupling' | 'size' | 'entities'

export interface FindingGroup {
  key: GroupKey
  findings: Finding[]
}

/** The cycles between modules (projects and namespaces), and the finer ones (types and methods). */
const moduleLevels: readonly Level[] = ['project', 'namespace']
const finerLevels: readonly Level[] = ['type', 'method']

/** A cycle's finding id: its level and first member, which no other cycle of that level (a disjoint set) shares. */
export const cycleId = (level: Level, cycle: Cycle) => `cycle\n${level}\n${cycle.members[0] ?? ''}`

/** The order of a comparison's cycles: those the change touched first, each level's own order kept. */
const changeRank = (finding: CycleFinding) => (finding.change ? 0 : 1)

/** One level's cycles as findings: the first `analysisCycleLimit`, then in a comparison the ones it resolved. */
function cyclesAt(level: Level, analysis: Analysis): CycleFinding[] {
  const changes = (analysis.cycleChanges ?? []).filter(each => each.level === level)
  const changeOf = (cycle: Cycle) => changes.find(each => each.status !== 'removed' && each.cycle === cycle)
  const current = analysis.cycles[level].slice(0, analysisCycleLimit).map((cycle): CycleFinding => {
    const changed = changeOf(cycle)
    return {kind: 'cycle', id: cycleId(level, cycle), level, cycle, change: changed?.status, before: changed?.before}
  })
  const resolved = changes
    .filter(each => each.status === 'removed')
    .map((each): CycleFinding => ({kind: 'cycle', id: cycleId(level, each.cycle), level, cycle: each.cycle, change: 'removed'}))
  return [...current, ...resolved].toSorted((a, b) => changeRank(a) - changeRank(b))
}

/** A table finding, left out when its table would be empty. */
const table = (kind: TableKind, count: number): TableFinding[] => (count ? [{kind, id: kind, count}] : [])

/**
 * The public API's finding, counted as the overview's card and the summary's queue count it: without the members of
 * page components, which it folds under the rest. It is there while anything changed, those members alone included.
 */
const apiFinding = (api: readonly {ui?: boolean | undefined}[]): TableFinding[] =>
  api.length ? [{kind: 'api', id: 'api', count: api.filter(each => each.ui !== true).length}] : []

const overview: FindingGroup = {key: 'overview', findings: [{kind: 'overview', id: 'overview'}]}

/** The change view's groups: what a comparison changed, from how far it spread to how its methods grew. */
function changeGroups(analysis: Analysis): FindingGroup[] {
  const change = analysis.change
  const links = (analysis.newDependencies?.length ?? 0) + (analysis.droppedDependencies?.length ?? 0)
  const cycles = levels.filter(level => level !== 'entity').flatMap(level => cyclesAt(level, analysis).filter(each => each.change))
  return [
    overview,
    {key: 'spread', findings: [...table('touched', change?.touched.length ?? 0), ...table('impact', change?.impact.length ?? 0)]},
    {key: 'structure', findings: [...table('links', links), ...cycles]},
    {key: 'interface', findings: [...apiFinding(change?.api ?? []), ...table('schema', change?.schema.length ?? 0)]},
    {key: 'growth', findings: table('grown', analysis.grown?.length ?? 0)},
  ]
}

/** The project view's groups: how the code stands, its cycles between modules first. */
function projectGroups(analysis: Analysis, hasTables: boolean): FindingGroup[] {
  return [
    overview,
    {key: 'cycles', findings: moduleLevels.flatMap(level => cyclesAt(level, analysis))},
    {
      key: 'coupling',
      findings: [
        ...table('hubs', analysis.hubs.length),
        ...table('modules', analysis.modules.length),
        ...table('dependent', analysis.dependent.length),
        ...table('depended', analysis.depended.length),
      ],
    },
    {
      key: 'size',
      findings: [
        ...table('longest', analysis.longest.length),
        ...table('busiest', analysis.busiest.length),
        ...table('complex', analysis.complex.length),
        ...table('largest', analysis.largest.length),
        ...table('unused', analysis.unused.length),
      ],
    },
    {key: 'finer', findings: finerLevels.flatMap(level => cyclesAt(level, analysis))},
    {key: 'entities', findings: hasTables ? table('entities', analysis.cycles.entity.length) : []},
  ]
}

/** The view shown: the one chosen, in a comparison; a single revision has only the project's. */
export const viewShown = (comparing: boolean, chosen: AnalysisView | null): AnalysisView => (comparing ? (chosen ?? 'change') : 'project')

/** A view's findings by group, the groups without any left out. */
export function findingsOf(analysis: Analysis, view: AnalysisView, hasTables: boolean): FindingGroup[] {
  const groups = view === 'change' ? changeGroups(analysis) : projectGroups(analysis, hasTables)
  return groups.filter(group => group.findings.length)
}

/** The finding shown: the one chosen when the analysis still has it, else the first. */
export function shownFinding(groups: readonly FindingGroup[], chosen: string | null): Finding | undefined {
  const all = groups.flatMap(group => group.findings)
  return all.find(finding => finding.id === chosen) ?? all[0]
}

/** A step around a cycle: from one node to the next, and the relationships it comes from. */
export interface Step {
  from: string
  to: string
  edges: TypeEdge[]
}

/** The steps around a cycle's path, back to where it starts. */
export function stepsOf(cycle: Cycle, via: (from: string, to: string) => TypeEdge[]): Step[] {
  return cycle.path.map((from, index) => {
    const to = cycle.path[(index + 1) % cycle.path.length] ?? from
    return {from, to, edges: via(from, to)}
  })
}

/**
 * The step with the fewest relationships behind it, where breaking the cycle takes the least: only when the steps
 * differ, since among steps of the same weight none is the place to start. The first of the fewest when they tie.
 */
export function thinnestStep(steps: readonly Step[]): number | undefined {
  const sizes = steps.map(step => step.edges.length)
  const fewest = Math.min(...sizes)
  const most = Math.max(...sizes)
  return steps.length > 1 && fewest < most ? sizes.indexOf(fewest) : undefined
}
