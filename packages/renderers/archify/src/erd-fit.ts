// Fitting an ERD for Archify: showing every column of a compact card too short for the relationships on its side.
import type {DrawnErd, ErdDiagram} from './database.js'

/**
 * Draws the ERD `make` builds with `render`, made to fit: a compact table whose side holds more relationship ends than
 * its height has room for shows every column, which makes it taller. Throws what is left otherwise.
 */
export function fitErd(
  make: (expanded: ReadonlySet<string>) => DrawnErd,
  render: (diagram: ErdDiagram) => string,
): {svg: string; drawn: DrawnErd} {
  const expanded = new Set<string>()
  for (;;) {
    const drawn = make(expanded)
    try {
      return {svg: render(structuredClone(drawn.diagram)), drawn}
    } catch (error) {
      const crowded = ((error as {archifyDiagnostics?: {code?: string; evidence?: {entity?: string}}[]}).archifyDiagnostics ?? [])
        .filter(each => each.code === 'layout/marker-capacity')
        .map(each => drawn.tableOf.get(each.evidence?.entity ?? ''))
        .filter((table): table is string => table !== undefined && !expanded.has(table))
      if (!crowded.length) throw error
      for (const table of crowded) expanded.add(table)
    }
  }
}
