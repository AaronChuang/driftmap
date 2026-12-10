// Which types a class diagram draws around its focus, and where each stands.
import {besideColumns, focusColumn, focusRowLength, outwardColumns, relationshipStrength} from './constants.js'
import type {Model} from './model-types.js'

type Place = 'above' | 'beside' | 'below'

/**
 * The types most strongly related to the focus, at most `count`: each scored by how strongly it is related in all, and
 * placed by its strongest relationship. Supertypes and callers stand above, held types beside, used types and subtypes
 * below; in a comparison a changed type counts for more.
 */
export function relatedTypes(model: Model, focusId: string, count: number, comparing: boolean): {id: string; place: Place}[] {
  const around = new Map<string, {score: number; strongest: number; place: Place}>()
  const note = (id: string, score: number, place: Place) => {
    const known = around.get(id)
    if (!known) around.set(id, {score, strongest: score, place})
    else {
      known.score += score
      if (score > known.strongest) Object.assign(known, {strongest: score, place})
    }
  }
  for (const edge of model.edges) {
    const out = edge.from === focusId
    const other = otherEnd(edge, focusId)
    if (!other) continue
    const score = relationshipStrength[edge.kind] + (model.types.get(other)?.changed && comparing ? 2 : 0)
    if (edge.kind === 'inheritance' || edge.kind === 'realization') note(other, score, out ? 'above' : 'below')
    else if (edge.kind === 'association') note(other, score, 'beside')
    else note(other, score, out ? 'below' : 'above')
  }
  return [...around]
    .toSorted((a, b) => b[1].score - a[1].score)
    .slice(0, count)
    .map(([id, info]) => ({id, place: info.place}))
}

function otherEnd(edge: {from: string; to: string}, focusId: string): string | undefined {
  if (edge.from === focusId) return edge.to
  return edge.to === focusId ? edge.from : undefined
}

/**
 * Five columns, the focus in the middle one: each type stands in the row next to the focus's, the strongest nearest
 * the middle column, so every relationship with the focus is a short line across one gap. Held types stand on either
 * side of the focus; past those two, and past five in a row, types take the next row out.
 */
export function placeAround(focusId: string, related: readonly {id: string; place: Place}[]): Map<string, {row: number; col: number}> {
  const at = (place: Place) => related.filter(each => each.place === place).map(each => each.id)
  const beside = at('beside')
  const above = chunk(at('above'))
  const below = chunk([...at('below'), ...beside.slice(besideColumns.length)])
  const middle = above.length
  const placement = new Map<string, {row: number; col: number}>([[focusId, {row: middle, col: focusColumn}]])
  besideColumns.forEach((col, index) => {
    const id = beside[index]
    if (id) placement.set(id, {row: middle, col})
  })
  const column = (index: number) => outwardColumns[index] ?? focusColumn
  for (const [index, row] of above.entries()) {
    for (const [place, id] of row.entries()) placement.set(id, {row: middle - 1 - index, col: column(place)})
  }
  for (const [index, row] of below.entries()) {
    for (const [place, id] of row.entries()) placement.set(id, {row: middle + 1 + index, col: column(place)})
  }
  return placement
}

/** `ids` in rows of at most five. */
function chunk(ids: readonly string[]): string[][] {
  const rows: string[][] = []
  for (let index = 0; index < ids.length; index += focusRowLength) rows.push(ids.slice(index, index + focusRowLength))
  return rows
}
