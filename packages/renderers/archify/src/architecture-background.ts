// Drawing an architecture diagram off the page's thread, in a worker (architecture-worker.ts), so a click is answered at
// once however long Archify takes. One drawing at a time: asking for another while one runs stops the worker, since the
// one running is no longer wanted. Where no worker can start, the page draws it itself, after the next frame is
// painted so it shows that it is drawing first.
import DrawingWorker from './architecture-worker.js?worker&inline'
import {drawArchitecture, type ArchitectureDrawing} from './architecture-drawing.js'
import type {ArchitectureModel, Scope} from './architecture.js'
import {report} from './diagnostics.js'

/** A drawing asked of the worker; `model` comes with the first request for it. */
export interface DrawRequest {
  id: number
  modelId: number
  model?: ArchitectureModel | undefined
  scope: Scope
  comparing: boolean
  focus?: string | undefined
  from?: number | undefined
}

/** The worker's answer to a request: its drawing, or why it couldn't draw it. */
export type DrawAnswer = {id: number; drawing: ArchitectureDrawing} | {id: number; error: string}

/** What to draw: a level of `model`, compared or not, with a component in focus, starting at spacing `from`. */
export interface Drawing {
  model: ArchitectureModel
  scope: Scope
  comparing: boolean
  focus?: string | undefined
  from?: number | undefined
}

const modelIds = new WeakMap<ArchitectureModel, number>()
let nextId = 1
/** The worker, the model it keeps, and the request it is drawing; `unavailable` once a worker failed to start or run. */
let worker: Worker | undefined
let unavailable = false
let modelSent: number | undefined
let running: number | undefined
const answers = new Map<number, (answer: DrawAnswer) => void>()

function idOf(model: ArchitectureModel): number {
  const known = modelIds.get(model)
  if (known !== undefined) return known
  const id = nextId++
  modelIds.set(model, id)
  return id
}

/** Tells the diagnostic log how long a drawing took, where, and how big it is. */
function reportDrawing(asked: Drawing, drawing: ArchitectureDrawing, ms: number, where: 'worker' | 'page') {
  report('drawing', {
    ms: Math.round(ms),
    where,
    level: asked.scope.level,
    focus: asked.focus !== undefined,
    boxes: drawing.diagram.components.length,
    lines: drawing.diagram.connections.length,
  })
}

/** Stops the worker and forgets what it kept: the next request starts another. */
function stop() {
  worker?.terminate()
  worker = undefined
  modelSent = undefined
  running = undefined
}

function started(): Worker | undefined {
  if (unavailable || worker !== undefined) return worker
  try {
    const made = new DrawingWorker()
    made.addEventListener('message', ({data}: MessageEvent<DrawAnswer>) => {
      if (data.id === running) running = undefined
      answers.get(data.id)?.(data)
      answers.delete(data.id)
    })
    made.addEventListener('error', () => {
      report('drawing-worker-failed')
      // A worker that can't load (a page that allows none) draws on the page from now on.
      const waiting = running === undefined ? undefined : answers.get(running)
      stop()
      unavailable = true
      waiting?.({id: -1, error: 'worker'})
    })
    worker = made
    return made
  } catch {
    report('drawing-worker-failed')
    unavailable = true
    return undefined
  }
}

/** Draws on the page's thread, after the next frame is painted; the way to stop it before it starts. */
function drawHere(asked: Drawing, onDrawn: (drawing: ArchitectureDrawing) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(() => {
      const began = performance.now()
      const drawing = drawArchitecture(asked.model, asked.scope, asked.comparing, asked.focus, asked.from)
      reportDrawing(asked, drawing, performance.now() - began, 'page')
      onDrawn(drawing)
    }, 0)
  })
  return () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}

/**
 * Draws `asked` in the background and hands the drawing to `onDrawn`; the function returned says it is no longer
 * wanted, which stops the worker if it is still drawing it.
 */
export function drawInBackground(asked: Drawing, onDrawn: (drawing: ArchitectureDrawing) => void): () => void {
  if (running !== undefined) stop()
  const drawer = started()
  if (!drawer) return drawHere(asked, onDrawn)
  const id = nextId++
  const modelId = idOf(asked.model)
  let wanted = true
  let fallback: (() => void) | undefined
  const began = performance.now()
  answers.set(id, answer => {
    if (!wanted) return
    if ('drawing' in answer) {
      reportDrawing(asked, answer.drawing, performance.now() - began, 'worker')
      onDrawn(answer.drawing)
    } else if (answer.error === 'worker') fallback = drawHere(asked, onDrawn)
  })
  const request: DrawRequest = {
    id,
    modelId,
    scope: asked.scope,
    comparing: asked.comparing,
    focus: asked.focus,
    from: asked.from,
    ...(modelSent === modelId ? {} : {model: asked.model}),
  }
  modelSent = modelId
  running = id
  drawer.postMessage(request)
  return () => {
    wanted = false
    fallback?.()
    answers.delete(id)
    if (running === id) stop()
  }
}
