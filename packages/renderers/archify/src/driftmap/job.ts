// What Driftmap's own page shows and how it gets there: the projection at the working tree, or a comparison of two
// revisions, asked of the viewer server as a job and followed until it ends, the last result staying up meanwhile.
import {useEffect, useState} from 'react'
import {pollMs, watchRetryMs} from '../constants.js'
import {report} from '../diagnostics.js'
import {t} from '../words.js'
import {
  changes,
  compare,
  extract,
  job,
  last,
  workingTree,
  type Changes,
  type Compared,
  type Extracted,
  type Job,
  type Pair,
  type Progress,
} from './api.js'

/** What is drawn: one revision's extraction, or a comparison of two. */
export type Presented = {kind: 'extraction'; extracted: Extracted} | {kind: 'comparison'; compared: Compared; pair: Pair}

/** How long the last finished extraction took, in all and by part as the server last reported them. */
export interface Timing {
  ms: number
  parts: Progress['parts']
}

/**
 * What the page shows: what is drawn (the last result while a new one runs), how far that has got, or why not, and how
 * long the last one that finished took.
 */
export interface Shown {
  presented?: Presented | undefined
  running: boolean
  progress?: Progress | undefined
  problem?: string | undefined
  timing?: Timing | undefined
}

/** A job's result as what is drawn: its comparison of `pair`, or its extraction. */
function presentedOf(answer: Job, pair: Pair | null): Presented | undefined {
  if (pair !== null && answer.compared) return {kind: 'comparison', compared: answer.compared, pair}
  return answer.extracted ? {kind: 'extraction', extracted: answer.extracted} : undefined
}

/** Whether a change makes the projection's working-tree extraction stale: its files, its definition or its extractor. */
function stales({changes: kinds, complete}: Changes, projection: string): boolean {
  return !complete || kinds.some(kind => kind === 'working-tree' || kind === 'definitions' || kind === `extractor:${projection}`)
}

/**
 * How many times the repository has changed in a way that makes the projection's extraction stale since the page
 * opened, from the server's watch of the working tree; it stays 0 where the server doesn't watch.
 */
export function useStaleness(projection: string): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // Each answer is a generation to wait on next; a failed wait is tried again after a pause.
    const watch = (since: number | undefined) => {
      changes(since ?? 0).then(
        answer => {
          if (stopped || answer === null) return
          if (since !== undefined && answer.generation !== since && stales(answer, projection)) setCount(current => current + 1)
          watch(answer.generation)
        },
        () => {
          if (!stopped) timer = setTimeout(() => watch(since), watchRetryMs)
        },
      )
    }
    watch(undefined)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [projection])
  return count
}

/** A key naming what a job is for: the working tree alone, or a pair. */
const keyOf = (pair: Pair | null) => (pair ? `${pair.before}..${pair.after}` : workingTree)

/** Whether what `pair` shows changes with the working tree, so a change there asks for it again. */
export const followsWorkingTree = (pair: Pair | null) => pair === null || pair.after === workingTree

/**
 * Extracts `projection` at the working tree, or compares `pair`, and reports each answer until it ends; again each time
 * `staleness` grows.
 */
export function useJob(projection: string, pair: Pair | null, staleness: number): Shown {
  // What the last job answered, and what it was for: an answer for another pair says a new job runs.
  const [shown, setShown] = useState<Shown & {for?: string}>({running: true})
  const key = keyOf(pair)
  // Read by value, so a new object naming the same revisions asks nothing again.
  const before = pair?.before
  const after = pair?.after
  useEffect(() => {
    const asked = before !== undefined && after !== undefined ? {before, after} : null
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // When the job began, and the parts as last reported: the last report may come before the last part ends.
    const began = performance.now()
    let seen: Progress | undefined
    const fail = (error: unknown) => {
      report('job-error', {message: error instanceof Error ? error.message : String(error)})
      if (!stopped) {
        setShown(current => ({...current, for: key, running: false, problem: error instanceof Error ? error.message : String(error)}))
      }
    }
    const follow = (answer: Job) => {
      if (stopped) return
      const done = answer.status !== 'running'
      seen = answer.progress ?? seen
      const finished = answer.status === 'completed'
      if (done) {
        report('job', {
          asked: asked === null ? 'extract' : 'compare',
          status: answer.status,
          ms: Math.round(performance.now() - began),
          problem: answer.problem,
          parts: seen?.parts ?? [],
        })
      }
      setShown(current => ({
        for: key,
        presented: presentedOf(answer, asked) ?? current.presented,
        running: !done,
        progress: done ? undefined : answer.progress,
        problem: answer.status === 'failed' ? (answer.problem ?? t('抽取失敗。', 'The extraction failed.')) : undefined,
        timing: finished ? {ms: performance.now() - began, parts: seen?.parts ?? []} : current.timing,
      }))
      if (!done) timer = setTimeout(() => void job(answer.id).then(follow, fail), pollMs)
    }
    if (asked === null) {
      void last(projection).then(kept => {
        if (!stopped && kept) setShown(current => ({...current, presented: current.presented ?? {kind: 'extraction', extracted: kept}}))
      })
    }
    void (asked === null ? extract(projection) : compare(projection, asked)).then(follow, fail)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [projection, key, before, after, staleness])
  return shown.for === key ? shown : {presented: shown.presented, running: true, timing: shown.timing}
}
