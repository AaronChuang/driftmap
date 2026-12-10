import {useState, useSyncExternalStore} from 'react'
import {msPerSecond, secondsPerMinute} from '../constants.js'
import type {InspectorJobProgress} from '../types.js'

/** A part's subject as people name it: a project's or program's folder or file name, or a database context's name. */
function subjectName(subject: string): string {
  const parts = subject.split('/').filter(Boolean)
  const file = parts.at(-1) ?? subject
  if (/^tsconfig.*\.json$/u.test(file)) return parts.slice(0, -1).at(-1) ?? file
  return file.replace(/\.(?:csproj|fsproj|vbproj)$/u, '')
}

/** Ticks once a second while a component reads the clock. */
const subscribeClock = (tick: () => void): (() => void) => {
  const timer = setInterval(tick, msPerSecond)
  return () => {
    clearInterval(timer)
  }
}

/** The time, in whole seconds. */
const clockSeconds = (): number => Math.floor(Date.now() / msPerSecond)

/** How long `ms` milliseconds is, as m:ss. */
function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / msPerSecond))
  return `${Math.floor(seconds / secondsPerMinute)}:${String(seconds % secondsPerMinute).padStart(2, '0')}`
}

type Part = NonNullable<InspectorJobProgress['parts']>[number]

/** Where a part is: finished, failed, running or still to come. */
type PartState = 'done' | 'failed' | 'running' | 'waiting'

function partState(part: Part, running: boolean): PartState {
  if (part.failed) return 'failed'
  if (part.ms !== undefined) return 'done'
  return running ? 'running' : 'waiting'
}

/** Each state's mark and look. */
const marks: Record<PartState, string> = {done: '✓', failed: '✕', running: '›', waiting: '·'}
const looks: Record<PartState, string> = {
  done: 'pj:contents',
  failed: 'pj:contents',
  running: 'pj:contents pj:font-medium pj:text-foreground',
  waiting: 'pj:contents pj:opacity-60',
}

/** A part's row: done or failed (with its time), running (with its time so far) or still to come. */
function PartRow({part, running, since, now}: {part: Part; running: boolean; since: number; now: number}) {
  const state = partState(part, running)
  let time = ''
  if (part.ms !== undefined) time = duration(part.ms)
  else if (state === 'running') time = duration(now - since)
  return (
    <li className={looks[state]}>
      <span aria-hidden="true">{marks[state]}</span>
      <span className="pj:truncate">{subjectName(part.subject) || part.extractor}</span>
      <span className="pj:tabular-nums">{time}</span>
    </li>
  )
}

/**
 * Under the viewer's "Extracting…": every part of a composed extraction, each finished one with how long it took and
 * the running one with its time so far, and how long the extraction has taken, so a first extraction that builds every
 * project shows where its time goes.
 */
export function ExtractionProgress({progress}: {progress: InspectorJobProgress | undefined}) {
  const [start] = useState(() => Date.now())
  const now = useSyncExternalStore(subscribeClock, clockSeconds) * msPerSecond
  // When the running part started, as this page saw it: reset whenever the step moves on.
  const [current, setCurrent] = useState(() => ({step: progress?.step, since: Date.now()}))
  if (current.step !== progress?.step) setCurrent({step: progress?.step, since: now})
  const parts = progress?.parts ?? []
  return (
    <div className="pj:flex pj:flex-col pj:items-center pj:gap-2 pj:text-xs pj:text-muted-foreground">
      {parts.length > 0 && (
        <>
          <ol className="pj:m-0 pj:grid pj:max-w-[28rem] pj:list-none pj:grid-cols-[auto_minmax(0,1fr)_auto] pj:gap-x-3 pj:gap-y-1 pj:p-0">
            {parts.map((part, index) => (
              <PartRow
                key={`${part.extractor}:${part.subject}`}
                part={part}
                running={!progress?.joining && index === (progress?.step ?? 0) - 1}
                since={current.since}
                now={now}
              />
            ))}
          </ol>
          {progress?.joining ? <span>Joining the parts…</span> : null}
          <span>The first extraction reads every project; later ones reuse what hasn't changed.</span>
        </>
      )}
      {!parts.length && progress && (
        <span>
          {subjectName(progress.subject) || progress.extractor} ({progress.step} / {progress.steps})
        </span>
      )}
      <span className="pj:tabular-nums">{duration(now - start)}</span>
    </div>
  )
}
