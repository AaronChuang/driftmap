import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {t} from './words.js'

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

/**
 * The reason a failure gives, shortly: the message of the first exception it names (`System.ArgumentException: …`),
 * else the last clause of its first line, since the runner wraps the cause in what it was doing.
 */
export function reasonOf(error: string): string {
  const first = error.split('\n', 1)[0] ?? error
  const exception = /\b[\w.]*Exception: (.+)$/mu.exec(error)
  if (exception?.[1]) return exception[1].trim()
  const clauses = first
    .split(': ')
    .map(clause => clause.trim())
    .filter(Boolean)
  return clauses.at(-1) ?? first
}

/** The install command of the package manager a failure names in its advice (`bun add --dev …`): `npm ci` otherwise. */
function installCommand(error: string): string {
  const manager = /\x60(bun|pnpm|yarn) add\b/u.exec(error)?.[1]
  return manager ? `${manager} install` : 'npm ci'
}

/**
 * What to do about a failure the reader can fix themselves, in their language: a project whose packages aren't
 * installed yet, as in a fresh clone, has no compiler to read it with.
 */
export function adviceOf(error: string): string | undefined {
  if (!/No \x60[\w@/.-]+\x60 package is installed there/u.test(error)) return undefined
  const directory = /resolved from (\S+) in the repository checkout/u.exec(error)?.[1] ?? '.'
  const command = installCommand(error)
  if (directory === '.') {
    return t(
      `這個專案的套件還沒安裝（例如剛 clone 下來）。在專案根目錄執行 ${command}，再回到 Driftmap 重新開啟這個專案。`,
      `The repository has no packages installed yet (a fresh clone, say). Run ${command} at its root, then reopen it in Driftmap.`,
    )
  }
  return t(
    `${directory} 的套件還沒安裝（例如剛 clone 下來）。在 ${directory} 執行 ${command}，再回到 Driftmap 重新開啟這個專案。`,
    `${directory} has no packages installed yet (a fresh clone, say). Run ${command} in ${directory}, then reopen the repository in Driftmap.`,
  )
}

/** Says which parts the diagrams leave out: each one's reason, and its whole failure behind a second disclosure. */
export function FailedParts({parts}: {parts: readonly FailedPart[]}) {
  if (parts.length === 0) return null
  return (
    <details className="ad-failed">
      <summary>
        {t(`${parts.length} 個部分沒有抽取成功，圖上不含它們`, `${parts.length} parts weren't extracted, so the diagrams leave them out`)}
      </summary>
      <ul>
        {parts.map(part => (
          <li key={part.name}>
            <code>{part.name}</code>
            {part.extractor ? t(`（${part.extractor}）`, ` (${part.extractor})`) : ''}
            <p>{adviceOf(part.error) ?? reasonOf(part.error)}</p>
            <details>
              <summary>{t('完整訊息', 'Full message')}</summary>
              <pre>{part.error}</pre>
            </details>
          </li>
        ))}
      </ul>
    </details>
  )
}
