// Fitting an architecture diagram for Archify: dropping the labels it finds overlapping, spreading the boxes wider for
// lines it cannot route, and leaving those lines out at the widest.
import type {ArchitectureDiagram} from './architecture.js'
import {fitAttempts, fitSpacings} from './constants.js'
import {diagnosticsOf} from './fields.js'

export interface FittedArchitecture {
  svg: string
  /** The spacing it fitted at, which a drawing of the same level with more lines starts from. */
  spacing: number
  /** How many lines are drawn without their label, and how many are left out, for want of room. */
  unlabelled: number
  omitted: number
}

/**
 * `render(make(spacing))`, made to fit: a label Archify finds overlapping is dropped, and a line it cannot route
 * clear of other boxes is tried again with the boxes spread wider (`spacing` 1, 1.8, 2.6), then left out. Any other
 * problem is thrown as Archify reported it. `from` skips the narrower spacings: those a drawing of the same boxes
 * already found too narrow.
 */
export function fitArchitecture(
  make: (spacing: number) => ArchitectureDiagram,
  render: (diagram: ArchitectureDiagram) => string,
  from?: number,
): FittedArchitecture {
  const last = fitSpacings.length - 1
  for (const [round, spacing] of fitSpacings.entries()) {
    if (from !== undefined && spacing < from && round < last) continue
    const fitted = fitAt(make(spacing), render, round === last)
    if (fitted) return {...fitted, spacing}
  }
  throw new Error('Archify could not fit the diagram: its lines cannot be routed clear of the boxes.')
}

/**
 * One spacing's tries: overlapping labels dropped and, at the widest spacing, blocked lines left out. Undefined when a
 * line is blocked at a narrower spacing, or the tries run out.
 */
function fitAt(
  diagram: ArchitectureDiagram,
  render: (diagram: ArchitectureDiagram) => string,
  widest: boolean,
): Omit<FittedArchitecture, 'spacing'> | undefined {
  const original = diagram.connections
  const unlabelled = new Set<number>()
  const omitted = new Set<number>()
  for (let attempt = 0; attempt < fitAttempts; attempt++) {
    // The connections drawn this attempt, by their index in `original`.
    const drawn = original.map((_, index) => index).filter(index => !omitted.has(index))
    const connections = drawn.flatMap(index => {
      const connection = original[index]
      if (!connection) return []
      if (!unlabelled.has(index)) return [connection]
      const {label: _label, ...rest} = connection
      return [rest]
    })
    try {
      return {svg: render({...diagram, connections}), unlabelled: unlabelled.size, omitted: omitted.size}
    } catch (error) {
      const {overlaps, blocked} = problems(error)
      if (overlaps.length) {
        for (const index of overlaps) addDrawn(unlabelled, drawn, index)
        continue
      }
      if (!widest) return undefined
      for (const index of blocked) addDrawn(omitted, drawn, index)
    }
  }
  return undefined
}

/** The lines whose labels overlap and the lines blocked by boxes, by index in the drawn ones; anything else is thrown. */
function problems(error: unknown): {overlaps: number[]; blocked: number[]} {
  const diagnostics = diagnosticsOf(error)
  const overlaps = diagnostics.filter(
    ({code, collection}) => code === 'architecture/connection-label-overlap' && collection === 'connections',
  )
  const blocked = diagnostics.filter(
    ({code, message}) => code === 'layout/constraint' && message?.includes('[clean-flow/edge-through-node]'),
  )
  if (!diagnostics.length || overlaps.length + blocked.length < diagnostics.length) throw error
  return {
    overlaps: overlaps.flatMap(({index}) => (index === undefined ? [] : [index])),
    blocked: blocked.flatMap(({message}) => {
      const index = Number(/connections\[(\d+)\]/u.exec(message ?? '')?.[1])
      return Number.isInteger(index) ? [index] : []
    }),
  }
}

/** Adds the original index of the `index`th drawn line to `set`. */
function addDrawn(set: Set<number>, drawn: readonly number[], index: number): void {
  const original = drawn[index]
  if (original !== undefined) set.add(original)
}
