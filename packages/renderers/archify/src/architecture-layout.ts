// Where an architecture diagram's boxes stand: bands top to bottom, inner boxes in layers along the calls.
import type {Component} from './architecture-model.js'
import {
  baseColumnGap,
  baseLayerGap,
  boxHeight,
  boxPadding,
  diagramMargin,
  diagramTop,
  labelCharWidth,
  layerWidth,
  minBoxWidth,
  sublabelCharWidth,
} from './constants.js'
import {nounCount, t} from './words.js'

/** Where a box stands: above the inner ones (it calls in), inner, below (it is called), or with the stores. */
export type Band = 'above' | 'inner' | 'below' | 'store'

/** A box's place and size, as Archify reads them. */
export interface Placed {
  pos: [number, number]
  size: [number, number]
}

/** A component's box, wide enough for its name and its sublabel. */
export function boxWidth(component: Component): number {
  const sublabel = component.sublabel ?? (component.size ? t(`${component.size} 個型別`, nounCount(component.size, 'type', 'types')) : '')
  return Math.max(
    minBoxWidth,
    Math.ceil(Math.max(component.label.length * labelCharWidth, sublabel.length * sublabelCharWidth) + boxPadding),
  )
}

/**
 * Positions for the boxes, in bands top to bottom: the outer ones that call in, the inner ones, the outer ones called,
 * then the database and outside services, at most six to a row. The inner ones stand in layers along the calls, each
 * below every box that calls it (cycles broken where a depth-first walk meets them), the ones without lines last;
 * within a row boxes follow the average position of their callers, so lines run down rather than across.
 */
export function place(
  boxes: readonly {id: string; width: number; band: Band}[],
  lines: readonly {from: string; to: string}[],
  spacing: number,
): Map<string, Placed> {
  const out = new Map(boxes.map(box => [box.id, [] as string[]]))
  const into = new Map(boxes.map(box => [box.id, [] as string[]]))
  for (const {from, to} of lines) {
    out.get(from)?.push(to)
    into.get(to)?.push(from)
  }
  const next = (id: string) => out.get(id) ?? []
  const callers = (id: string) => into.get(id) ?? []
  const width = new Map(boxes.map(box => [box.id, box.width]))
  return positions(bandRows(boxes, next, callers), id => width.get(id) ?? 0, callers, spacing)
}

type Neighbours = (id: string) => readonly string[]

/** The rows, top to bottom: the bands, the inner boxes in layers by depth, the unconnected inner ones after them. */
function bandRows(boxes: readonly {id: string; band: Band}[], next: Neighbours, callers: Neighbours): string[][] {
  const depthOf = depths(boxes, next, callers)
  const of = (band: Band) => boxes.filter(box => box.band === band).map(box => box.id)
  const connected = (id: string) => next(id).length + callers(id).length > 0
  const layers: string[][] = []
  for (const id of of('inner').filter(connected)) (layers[depthOf(id)] ??= []).push(id)
  return [
    ...chunk(of('above'), layerWidth),
    ...layers.filter(Boolean).flatMap(layer => chunk(layer, layerWidth)),
    ...chunk(
      of('inner').filter(id => !connected(id)),
      layerWidth,
    ),
    ...chunk(of('below'), layerWidth),
    ...chunk(of('store'), layerWidth),
  ]
}

/** Each box's depth: the longest path of calls into it, over the edges a depth-first walk keeps. */
function depths(boxes: readonly {id: string}[], next: Neighbours, callers: Neighbours): (id: string) => number {
  const visiting = 1
  const visited = 2
  const state = new Map<string, number>()
  const kept = new Set<string>()
  const visit = (id: string) => {
    state.set(id, visiting)
    for (const to of next(id)) {
      if (state.get(to) === undefined) {
        kept.add(`${id}>${to}`)
        visit(to)
      } else if (state.get(to) === visited) kept.add(`${id}>${to}`)
    }
    state.set(id, visited)
  }
  for (const box of boxes.toSorted((a, b) => callers(a.id).length - callers(b.id).length)) {
    if (state.get(box.id) === undefined) visit(box.id)
  }
  const depth = new Map<string, number>()
  const depthOf = (id: string): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    depth.set(id, 0)
    const value = Math.max(
      0,
      ...callers(id)
        .filter(from => kept.has(`${from}>${id}`))
        .map(from => depthOf(from) + 1),
    )
    depth.set(id, value)
    return value
  }
  return depthOf
}

/** Each row centred under the widest, its boxes in the order of their callers' average position. */
function positions(rows: string[][], widthOf: (id: string) => number, callers: Neighbours, spacing: number): Map<string, Placed> {
  const columnGap = baseColumnGap * spacing
  const layerGap = baseLayerGap * spacing
  const centre = new Map<string, number>()
  const rowWidth = (row: readonly string[]) => row.reduce((sum, id) => sum + widthOf(id) + columnGap, -columnGap)
  const widest = Math.max(...rows.map(rowWidth))
  const average = (id: string) => {
    const placedCallers = callers(id).filter(from => centre.has(from))
    if (!placedCallers.length) return widest / 2
    return placedCallers.reduce((sum, from) => sum + (centre.get(from) ?? 0), 0) / placedCallers.length
  }
  const placed = new Map<string, Placed>()
  rows.forEach((row, index) => {
    if (index) row.sort((a, b) => average(a) - average(b))
    let x = diagramMargin + (widest - rowWidth(row)) / 2
    for (const id of row) {
      placed.set(id, {pos: [Math.round(x), diagramTop + index * (boxHeight + layerGap)], size: [widthOf(id), boxHeight]})
      centre.set(id, x + widthOf(id) / 2)
      x += widthOf(id) + columnGap
    }
  })
  return placed
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size))
  return rows
}
