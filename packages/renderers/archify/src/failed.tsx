import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'

/** A part of the feature model its runner couldn't extract, which the diagrams leave out. */
export interface FailedPart {
  name: string
  extractor: string
  error: string
}

/** The parts the shown extraction left out (`metadata.failedParts`): the after side's in a comparison. */
export function failedParts(init: RendererProps<typeof accepts>['init']): FailedPart[] {
  const extraction: unknown = init.mode === 'comparison' ? init.after : init.extraction
  const listed = field(field(extraction, 'metadata'), 'failedParts')
  if (!Array.isArray(listed)) return []
  return listed.flatMap((part: unknown) => {
    const name = field(part, 'name')
    const extractor = field(part, 'extractor')
    const error = field(part, 'error')
    return typeof name === 'string' && typeof error === 'string'
      ? [{name, extractor: typeof extractor === 'string' ? extractor : '', error}]
      : []
  })
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  const found: unknown = Reflect.get(value, key)
  return found
}

/** Says which parts the diagrams leave out, with each one's failure behind a disclosure. */
export function FailedParts({parts}: {parts: readonly FailedPart[]}) {
  if (parts.length === 0) return null
  return (
    <details className="ad-failed">
      <summary>{parts.length} 個部分沒有抽取成功，圖上不含它們</summary>
      <ul>
        {parts.map(part => (
          <li key={part.name}>
            <code>{part.name}</code>
            {part.extractor ? `（${part.extractor}）` : ''}
            <pre>{part.error}</pre>
          </li>
        ))}
      </ul>
    </details>
  )
}
