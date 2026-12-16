// Driftmap's own page's part of the diagnostic log: what it runs on, its errors, the stalls of its thread and slow
// answers to input, its memory, and what the view reports (drawings, jobs), handed to the app every few seconds.
import {diagnosticsFlushMs, diagnosticsMemoryMs, diagnosticsQueued, diagnosticsSlowMs} from '../constants.js'
import {listenToDiagnostics} from '../diagnostics.js'
import {invoke, isRecord} from './api.js'

type Entry = Record<string, unknown> & {kind: string}

let queued: Entry[] = []
let dropped = 0
// Why handing entries to the app last failed, and how many were lost then: told to the log once it takes them again.
let unsent: {count: number; reason: string} | undefined

function record(kind: string, data: Record<string, unknown> = {}): void {
  if (queued.length >= diagnosticsQueued) {
    dropped += 1
    return
  }
  queued.push({...data, kind, at: Math.round(performance.now())})
}

function flush(): void {
  if (dropped > 0) {
    queued.push({kind: 'dropped', count: dropped})
    dropped = 0
  }
  if (unsent) {
    queued.push({kind: 'unsent', ...unsent})
    unsent = undefined
  }
  if (queued.length === 0) return
  const entries = queued
  queued = []
  void invoke('diagnostics_record', {entries}).catch((error: unknown) => {
    unsent = {count: (unsent?.count ?? 0) + entries.length, reason: error instanceof Error ? error.message : String(error)}
  })
}

const rounded = (value: number) => Math.round(value)

/** The property `name` of `holder`, where it is a number. */
function numberIn(holder: unknown, name: string): number | undefined {
  const value: unknown = isRecord(holder) ? holder[name] : undefined
  return typeof value === 'number' ? value : undefined
}

function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) return {message: error.message, stack: error.stack}
  return {message: String(error)}
}

function observe(type: string, seen: (entry: PerformanceEntry) => void, options: PerformanceObserverInit): void {
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) {
    record('unobserved', {type})
    return
  }
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) seen(entry)
  }).observe(options)
}

function recordMemory(): void {
  const memory: unknown = Reflect.get(performance, 'memory')
  const used = numberIn(memory, 'usedJSHeapSize')
  if (used !== undefined) record('memory', {used, limit: numberIn(memory, 'jsHeapSizeLimit')})
}

/** Event Timing's option for the shortest answer to report, which the DOM's types don't know yet. */
const slowInputs: PerformanceObserverInit & {durationThreshold: number} = {
  type: 'event',
  buffered: true,
  durationThreshold: diagnosticsSlowMs,
}

/** Starts recording: from now on the page's events reach the app's diagnostic log. */
export function startDiagnostics(): void {
  record('environment', {
    cores: navigator.hardwareConcurrency,
    memoryGb: numberIn(navigator, 'deviceMemory'),
    screen: `${screen.width}x${screen.height}`,
    viewport: `${innerWidth}x${innerHeight}`,
    pixelRatio: devicePixelRatio,
    agent: navigator.userAgent,
    language: navigator.language,
  })
  addEventListener('error', event => {
    record('error', {...describeError(event.error ?? event.message), file: event.filename, line: event.lineno})
  })
  addEventListener('unhandledrejection', event => {
    record('rejection', describeError(event.reason))
  })
  observe(
    'longtask',
    entry => {
      if (entry.duration >= diagnosticsSlowMs) record('stall', {ms: rounded(entry.duration), from: rounded(entry.startTime)})
    },
    {type: 'longtask', buffered: true},
  )
  observe(
    'event',
    entry => {
      record('slow-input', {name: entry.name, ms: rounded(entry.duration), from: rounded(entry.startTime)})
    },
    slowInputs,
  )
  listenToDiagnostics((kind, data) => {
    record(kind, data)
  })
  recordMemory()
  setInterval(recordMemory, diagnosticsMemoryMs)
  setInterval(flush, diagnosticsFlushMs)
  addEventListener('pagehide', flush)
}
