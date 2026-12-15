// The architecture diagrams drawn off the page's thread (architecture-background.ts): Archify takes seconds on a crowded
// level on a slower machine, and the page keeps answering the reader meanwhile. It keeps the last model it was sent.
import {drawArchitecture} from './architecture-drawing.js'
import type {ArchitectureModel} from './architecture.js'
import type {DrawAnswer, DrawRequest} from './architecture-background.js'

/** Sends an answer to the page that started the worker. */
function answer(sent: DrawAnswer): void {
  globalThis.postMessage(sent)
}

let kept: {id: number; model: ArchitectureModel} | undefined

globalThis.addEventListener('message', ({data: request}: MessageEvent<DrawRequest>) => {
  if (request.model) kept = {id: request.modelId, model: request.model}
  if (kept?.id !== request.modelId) {
    answer({id: request.id, error: 'The drawing worker has no model to draw'})
    return
  }
  try {
    const drawing = drawArchitecture(kept.model, request.scope, request.comparing, request.focus, request.from)
    answer({id: request.id, drawing})
  } catch (error) {
    answer({id: request.id, error: error instanceof Error ? error.message : String(error)})
  }
})
