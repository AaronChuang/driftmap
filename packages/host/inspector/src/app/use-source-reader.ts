import {useEffect} from 'react'
import {setRendererSources, type ExtractionChoice} from '@githubnext/projections-host'
import type {InspectorApi} from '../client/api.js'

/** The revision a document was extracted from, as the runner reads files at it: a commit, or `working-tree`. */
export function documentRevision(document: unknown): string | undefined {
  const revision = (document as {provenance?: {revision?: {kind?: unknown; commit?: unknown}}} | null | undefined)?.provenance?.revision
  if (revision?.kind === 'working-tree') return 'working-tree'
  return revision?.kind === 'commit' && typeof revision.commit === 'string' ? revision.commit : undefined
}

/**
 * Lets renderer frames read lines of project files (`source-request`) at the revisions of the choices shown: `before`'s
 * for the before side, `after`'s for the after side (an extraction asks only for `after`), through the local runner.
 */
export function useSourceReader(
  api: InspectorApi | undefined,
  choices: readonly ExtractionChoice[],
  beforeKey?: string,
  afterKey?: string,
): void {
  const before = choices.find(choice => choice.key === beforeKey)?.document
  const after = choices.find(choice => choice.key === afterKey)?.document
  useEffect(() => {
    const read = api?.source
    if (!read) return
    const revisions = {before: documentRevision(before), after: documentRevision(after)}
    setRendererSources(range => {
      const revision = revisions[range.side]
      return revision
        ? read(revision, range.path, range.from, range.to)
        : Promise.reject(new Error(`The ${range.side} side was not extracted from this repository`))
    })
    return () => setRendererSources(undefined)
  }, [api, before, after])
}
