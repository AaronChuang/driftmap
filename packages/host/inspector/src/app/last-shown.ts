import type {ExtractionDocument} from '@githubnext/projections-schemas'
import type {InspectorApi} from '../client/api.js'
import type {RowState} from './revisions.js'

/**
 * The last extraction the runner kept of `item`'s revision, to show while it extracts again: none when the row has
 * something to show meanwhile, when another projection's extraction stands for this one (`runAs`, left to its own
 * run), or when the runner keeps none.
 */
export async function lastExtraction(
  connection: {api: InspectorApi; abort: AbortController},
  item: {projection: string; ref: string; runAs?: string | undefined},
  row: RowState,
): Promise<ExtractionDocument | null> {
  const {api, abort} = connection
  if ((item.runAs !== undefined && item.runAs !== item.projection) || row.document || !api.last) return null
  return api.last(item.projection, item.ref, abort.signal).catch(() => null)
}

/** `row` showing `document` as its last extraction, while it still runs with nothing else to show. */
export function withLast(row: RowState, document: ExtractionDocument): RowState {
  return row.status === 'running' && !row.document ? {...row, document, stale: true} : row
}

/** `row` without the last extraction it showed while its run extracted (`RowState.stale`), which the run's outcome replaces. */
export function withoutLast({stale, document, ...row}: RowState): RowState {
  return stale || !document ? row : {...row, document}
}
