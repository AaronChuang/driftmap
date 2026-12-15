// Drawing an architecture diagram with Archify, which takes from a few milliseconds to seconds on a crowded level, and
// remembering what was drawn, so going back to a level or a focus shows it at once.
import {renderArchitectureDiagram} from './archify/render.js'
import {architectureDiagram, type ArchitectureModel, type DrawnArchitecture, type Scope} from './architecture.js'
import {drawingMemory} from './constants.js'

/** An architecture diagram as Archify drew it. */
export type ArchitectureDrawing = DrawnArchitecture & ReturnType<typeof renderArchitectureDiagram>

/** What a drawing is remembered by: the level, whether it compares, and the component in focus. */
export function drawingKey(scope: Scope, comparing: boolean, focus: string | undefined): string {
  return JSON.stringify([scope, comparing, focus ?? null])
}

/**
 * Draws the diagram of `scope`, made to fit (`renderArchitectureDiagram`). `from` is the spacing to start at: a focus
 * draws the same boxes as the level unfocused, with more lines, so it starts where that drawing fitted.
 */
export function drawArchitecture(
  model: ArchitectureModel,
  scope: Scope,
  comparing: boolean,
  focus: string | undefined,
  from?: number,
): ArchitectureDrawing {
  const made = (spacing: number) => architectureDiagram(model, scope, {comparing, spacing, focus})
  // The diagram Archify fitted, at the spacing it last asked for.
  const kept: {last?: DrawnArchitecture} = {}
  const rendered = renderArchitectureDiagram(spacing => {
    const diagram = made(spacing)
    kept.last = diagram
    return diagram.diagram
  }, from)
  return {...(kept.last ?? made(1)), ...rendered}
}

const drawings = new WeakMap<ArchitectureModel, Map<string, ArchitectureDrawing>>()

/** The drawing remembered for `model` under `key`. */
export function remembered(model: ArchitectureModel, key: string): ArchitectureDrawing | undefined {
  return drawings.get(model)?.get(key)
}

/** Remembers a drawing, forgetting the least recently drawn one past `drawingMemory`. */
export function remember(model: ArchitectureModel, key: string, drawing: ArchitectureDrawing): void {
  const kept = drawings.get(model) ?? new Map<string, ArchitectureDrawing>()
  drawings.set(model, kept)
  kept.delete(key)
  kept.set(key, drawing)
  for (const old of kept.keys()) {
    if (kept.size <= drawingMemory) break
    kept.delete(old)
  }
}
