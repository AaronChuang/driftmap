import {useState, useSyncExternalStore} from 'react'
import type {InspectorJobProgress} from '../types.js'

/** A part's subject as people name it: a project's or program's folder or file name, or a database context's name. */
function subjectName(subject: string): string {
  const parts = subject.split('/').filter(Boolean)
  const file = parts.at(-1) ?? subject
  if (/^tsconfig.*\.json$/u.test(file)) return parts.at(-2) ?? file
  return file.replace(/\.(?:csproj|fsproj|vbproj)$/u, '')
}

/** Ticks once a second while a component reads the clock. */
const subscribeClock = (tick: () => void): (() => void) => {
  const timer = setInterval(tick, 1000)
  return () => {
    clearInterval(timer)
  }
}

/** The time, in whole seconds. */
const clockSeconds = (): number => Math.floor(Date.now() / 1000)

/** How long since `start`, as m:ss. */
function elapsed(start: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - start) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Under the viewer's "Extracting…": which part of a composed extraction runs, `step` of `steps`, and how long the
 * extraction has taken, so a first extraction that builds every project shows it is moving.
 */
export function ExtractionProgress({progress}: {progress: InspectorJobProgress | undefined}) {
  const [start] = useState(() => Date.now())
  const now = useSyncExternalStore(subscribeClock, clockSeconds) * 1000
  return (
    <span className="pj:flex pj:flex-col pj:items-center pj:gap-1 pj:text-xs pj:text-muted-foreground">
      {progress ? (
        <span>
          {subjectName(progress.subject) || progress.extractor} ({progress.step} / {progress.steps})
        </span>
      ) : null}
      <span>{elapsed(start, now)}</span>
    </span>
  )
}
