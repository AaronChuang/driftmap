// The models the diagrams draw, built once from the presented rows.
import {useMemo} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {buildArchitectureModel, type ArchitectureModel} from './architecture.js'
import {buildDatabaseModel, type DatabaseModel} from './database.js'
import {movementsOf, type Movement} from './dataflow.js'
import {buildModel, type Model} from './model.js'
import {pairEntries} from './entry-changes.js'
import {buildSequenceModel, type SequenceModel} from './sequence.js'
import {rowsOf} from './view-rows.js'

export interface Models {
  code: Model
  flows: SequenceModel
  database: DatabaseModel
  movements: Map<string, Movement[]>
  structure: ArchitectureModel
  /** Every entity's label, by ID. */
  labelOf: Map<string, string>
}

export function useModels(model: RendererProps<typeof accepts>['model'], comparing: boolean): Models {
  const rows = useMemo(
    () => ({entities: rowsOf(model.entities, model.entityRow), relationships: rowsOf(model.relationships, model.entityRow)}),
    [model],
  )
  const code = useMemo(() => buildModel(rows.entities, rows.relationships), [rows])
  // An entry whose signature changed is one entry modified, not one removed and one added (entry-changes.ts).
  const flows = useMemo(() => {
    const built = buildSequenceModel(rows.entities, rows.relationships, comparing)
    return comparing ? {...built, entries: pairEntries(built.entries)} : built
  }, [rows, comparing])
  const database = useMemo(() => buildDatabaseModel(rows.entities, rows.relationships), [rows])
  const movements = useMemo(() => movementsOf(rows.relationships, rows.entities), [rows])
  const structure = useMemo(() => buildArchitectureModel(rows.entities, rows.relationships), [rows])
  const labelOf = useMemo(() => new Map(rows.entities.map(row => [row.id, row.label])), [rows])
  return useMemo(() => ({code, flows, database, movements, structure, labelOf}), [code, flows, database, movements, structure, labelOf])
}
