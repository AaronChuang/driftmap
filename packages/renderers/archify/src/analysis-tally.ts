// What the summary's cycle and dependency cards and the analysis tab's count in the tab bar say, from the analysis.
import {levels, type Analysis, type CycleChange, type Level} from './analysis.js'
import type {Count} from './scope.js'
import type {Tally} from './summary.js'

/** The levels of code the cycles are counted at: the entities' navigations, which an ORM expects both ways, are apart. */
const codeLevel = (level: Level) => level !== 'entity'

/** How many cycles there are at the levels of code. */
export function cycleCount(analysis: Analysis): number {
  return levels.filter(codeLevel).reduce((sum, level) => sum + analysis.cycles[level].length, 0)
}

/** The cycles a comparison added, changed and removed at the levels of code, out of how many there are now. */
export function cycleTally(analysis: Analysis): Tally {
  const changes = (analysis.cycleChanges ?? []).filter(each => codeLevel(each.level))
  const of = (status: CycleChange['status']) => changes.filter(each => each.status === status).length
  return {added: of('added'), modified: of('modified'), removed: of('removed'), total: cycleCount(analysis)}
}

/** The dependencies between namespaces a comparison added and removed, out of how many there are now. */
export function dependencyTally(analysis: Analysis): Tally {
  return {
    added: analysis.newDependencies?.length ?? 0,
    modified: 0,
    removed: analysis.droppedDependencies?.length ?? 0,
    total: analysis.dependencies,
  }
}

/** The analysis tab's count in the tab bar: its cycles, and in a comparison how many of them changed. */
export function analysisCount(analysis: Analysis): Count {
  const tally = cycleTally(analysis)
  return {total: tally.total, changed: tally.added + tally.modified + tally.removed}
}
