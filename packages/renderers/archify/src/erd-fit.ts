// Fitting an ERD for Archify: showing every column of a compact card too short for the relationships on its side, and
// leaving out a line no route between the cards can take.
import {fitAttempts} from './constants.js'
import type {DrawnErd, ErdDiagram} from './database.js'
import {diagnosticsOf} from './fields.js'

/** An ERD drawn: its SVG, what was drawn, and how many lines were left out. */
export interface FittedErd {
  svg: string
  drawn: DrawnErd
  omitted: number
}

/**
 * Draws the ERD `make` builds with `render`, made to fit: a compact table whose side holds more relationship ends than
 * its height has room for shows every column, which makes it taller; a line Archify can only route through another
 * card is left out. Throws what is left otherwise.
 */
export function fitErd(make: (expanded: ReadonlySet<string>) => DrawnErd, render: (diagram: ErdDiagram) => string): FittedErd {
  const expanded = new Set<string>()
  const omitted = new Set<string>()
  let failure: unknown
  for (let attempt = 0; attempt < fitAttempts; attempt++) {
    const made = make(expanded)
    const relationships = made.diagram.relationships.filter(each => !omitted.has(each.id))
    const drawn = {...made, diagram: {...made.diagram, relationships}}
    try {
      return {svg: render(structuredClone(drawn.diagram)), drawn, omitted: omitted.size}
    } catch (error) {
      failure = error
      const diagnostics = diagnosticsOf(error)
      const crowded = diagnostics
        .filter(each => each.code === 'layout/marker-capacity')
        .map(each => drawn.tableOf.get(each.entity ?? ''))
        .filter((table): table is string => table !== undefined && !expanded.has(table))
      const blocked = diagnostics
        .filter(each => each.code === 'layout/constraint' && each.message?.includes('[clean-flow/edge-through-node]'))
        .flatMap(each => /\bid "(r\d+)"/u.exec(each.message ?? '')?.[1] ?? [])
        .filter(id => !omitted.has(id))
      if (!crowded.length && !blocked.length) throw error
      for (const table of crowded) expanded.add(table)
      for (const id of blocked) omitted.add(id)
    }
  }
  throw failure
}
