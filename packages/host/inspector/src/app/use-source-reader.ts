import {useEffect} from 'react'
import {setRendererSources, type ExtractionChoice} from '@githubnext/projections-host'
import type {InspectorApi} from '../client/api.js'

/** The revision a document was extracted from, as the runner reads files at it: a commit, or `working-tree`. */
export function documentRevision(document: unknown): string | undefined {
  const revision = field(field(document, 'provenance'), 'revision')
  const kind = field(revision, 'kind')
  const commit = field(revision, 'commit')
  if (kind === 'working-tree') return 'working-tree'
  return kind === 'commit' && typeof commit === 'string' ? commit : undefined
}

/** `value[key]` when `value` is an object that has it. */
function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  const found: unknown = Reflect.get(value, key)
  return found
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
    const revisions = {before: documentRevision(before), after: documentRevision(after)}
    setRendererSources(
      read &&
        (range => {
          const revision = revisions[range.side]
          return revision === undefined
            ? Promise.reject(new Error(`The ${range.side} side was not extracted from this repository`))
            : read(revision, range.path, range.from, range.to)
        }),
    )
    return () => {
      setRendererSources(undefined)
    }
  }, [api, before, after])
}
