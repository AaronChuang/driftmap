// The analysis the view shares: worked out once per model and comparison, and read by the analysis tab, its count in
// the tab bar, and the change summary's cycle and dependency cards (their counts are in analysis-tally.ts).
import {useMemo} from 'react'
import {analyze, type Analysis, type AnalysisSource} from './analysis.js'
import {reachOf, type Reach} from './review-queue.js'
import type {Models} from './view-models.js'

/** The model's analysis and what it was worked out from (which the names and each step's relationships read). */
export interface Analysed {
  source: AnalysisSource
  analysis: Analysis
  /** In a comparison, how many entries pass each member and namespace: what a change to it reaches. */
  reach?: Reach | undefined
}

/** What the analysis reads from the view's models. */
export function analysisSourceOf(models: Models): AnalysisSource {
  return {
    code: models.code,
    places: models.structure.types,
    calls: models.flows.steps,
    owner: models.flows.owner,
    entities: new Set(models.database.tablesOfType.keys()),
    tables: [...models.database.tables.values()],
  }
}

/**
 * The analysis, once per model and comparison, when something shows it: the analysis tab, or in a comparison the
 * summary and the tab bar too; none otherwise, so a single revision pays for it only on its tab.
 */
export function useAnalysis(models: Models, comparing: boolean, shown: boolean): Analysed | undefined {
  const wanted = comparing || shown
  const source = useMemo(() => analysisSourceOf(models), [models])
  return useMemo(() => {
    if (!wanted) return undefined
    const order = (a: string, b: string) => (models.labelOf.get(a) ?? a).localeCompare(models.labelOf.get(b) ?? b)
    return {
      source,
      analysis: analyze(source, comparing, order),
      reach: comparing ? reachOf(models.flows, models.structure.types, models.flows.entries) : undefined,
    }
  }, [wanted, source, models, comparing])
}
