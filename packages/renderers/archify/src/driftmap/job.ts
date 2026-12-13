// What Driftmap's own page shows and how it gets there: the projection at the working tree, or compared with a commit,
// asked of the viewer server as a job and followed until it ends, the last result staying up meanwhile.
import {useEffect, useState} from 'react'
import {pollMs, watchRetryMs} from '../constants.js'
import {t} from '../words.js'
import {changes, compare, extract, job, last, type Changes, type Compared, type Extracted, type Job, type Progress} from './api.js'

/** What is drawn: one revision's extraction, or a comparison of two. */
export type Presented = {kind: 'extraction'; extracted: Extracted} | {kind: 'comparison'; compared: Compared; base: string}

/** What the page shows: what is drawn (the last result while a new one runs), how far that has got, or why not. */
export interface Shown {
  presented?: Presented | undefined
  running: boolean
  progress?: Progress | undefined
  problem?: string | undefined
}

/** A job's result as what is drawn: its comparison with `base`, or its extraction. */
function presentedOf(answer: Job, base: string | null): Presented | undefined {
  if (base !== null && answer.compared) return {kind: 'comparison', compared: answer.compared, base}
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

/**
 * Extracts `projection` at the working tree, or compares `base` with it, and reports each answer until it ends; again
 * each time `staleness` grows.
 */
export function useJob(projection: string, base: string | null, staleness: number): Shown {
  // What the last job answered, and the base it was for: an answer for another base says a new job runs.
  const [shown, setShown] = useState<Shown & {for?: string | null}>({running: true})
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const fail = (error: unknown) => {
      if (!stopped) {
        setShown(current => ({...current, for: base, running: false, problem: error instanceof Error ? error.message : String(error)}))
      }
    }
    const follow = (answer: Job) => {
      if (stopped) return
      const done = answer.status !== 'running'
      setShown(current => ({
        for: base,
        presented: presentedOf(answer, base) ?? current.presented,
        running: !done,
        progress: done ? undefined : answer.progress,
        problem: answer.status === 'failed' ? (answer.problem ?? t('抽取失敗。', 'The extraction failed.')) : undefined,
      }))
      if (!done) timer = setTimeout(() => void job(answer.id).then(follow, fail), pollMs)
    }
    if (base === null) {
      void last(projection).then(kept => {
        if (!stopped && kept) setShown(current => ({...current, presented: current.presented ?? {kind: 'extraction', extracted: kept}}))
      })
    }
    void (base === null ? extract(projection) : compare(projection, base)).then(follow, fail)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [projection, base, staleness])
  return shown.for === base ? shown : {presented: shown.presented, running: true}
}
