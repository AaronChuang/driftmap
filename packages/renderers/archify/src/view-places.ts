// The words for where the reader is and has been, and what the summary draws.
import {trailOf} from './architecture.js'
import type {ChangeSummary} from './summary.js'
import type {Models} from './view-models.js'
import type {Place} from './view-state.js'
import {t} from './words.js'

/** An entry's name, or a method's by its type, for a place started from it. */
function entryName({flows, labelOf}: Models, id: string | null): string | undefined {
  const found = id ? flows.entries.find(each => each.id === id) : undefined
  if (found) return `${found.ownerLabel}.${found.label}`
  return id && labelOf.has(id) ? `${labelOf.get(flows.owner.get(id) ?? '') ?? ''}.${labelOf.get(id) ?? ''}` : undefined
}

/** What a place centres on, by name. */
export function centreName(models: Models, where: Place): string | null | undefined {
  if (where.tab === 'class') return where.chosen && models.code.types.get(where.chosen)?.label
  if (where.tab === 'sequence' || where.tab === 'dataflow' || where.tab === 'slices') return entryName(models, where.entryChosen)
  if (where.tab === 'erd') {
    if (where.tableChosen === null) return t('全部資料表', 'All tables')
    return where.tableChosen && models.database.tables.get(where.tableChosen)?.label
  }
  return where.tab === 'architecture' ? trailOf(where.scope).at(-1)?.label : undefined
}

/** A place as the way back names it: its diagram and what it centred on. */
export function describePlace(models: Models, where: Place, diagram: string): string {
  const name = centreName(models, where)
  return name ? t(`${diagram}：${name}`, `${diagram}: ${name}`) : diagram
}

/** What the summary draws, for the host: its layers and entries, the changed ones as changes. */
export function summaryDrawn(summary: ChangeSummary): {items: number; changes: number} {
  const entries = Object.values(summary.entries).flat()
  const layers = [summary.projects, summary.namespaces, summary.types, summary.members, summary.tables, summary.columns]
  const cards = layers.filter(layer => layer !== undefined)
  const changed = cards.filter(layer => ('changed' in layer ? layer.changed : layer.added + layer.modified + layer.removed) > 0)
  return {items: cards.length + entries.length, changes: changed.length + entries.length}
}
