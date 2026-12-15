import {useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {t} from './words.js'

/** A part of the feature model its runner couldn't extract, which the diagrams leave out. */
export interface FailedPart {
  name: string
  extractor: string
  error: string
  /** The path it reads (a tsconfig, a project file, a source root), which leaving it out names. */
  subject?: string | undefined
}

/** What the page around the view can do about a failed part: install its packages, or leave it out. */
export interface PartActions {
  install: (directory: string) => Promise<void>
  skip: (subject: string) => Promise<void>
}

/** The path a part reads, from its inputs. */
function subjectOf(inputs: unknown): string | undefined {
  const read = ['tsconfig', 'project', 'root'].map(key => field(inputs, key)).find(value => typeof value === 'string')
  return typeof read === 'string' ? read : undefined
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
      ? [{name, extractor: typeof extractor === 'string' ? extractor : '', error, subject: subjectOf(field(part, 'inputs'))}]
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

/** The directory whose packages a failure says aren't installed (`.` for the root); none for another failure. */
export function uninstalledIn(error: string): string | undefined {
  if (!/No \x60[\w@/.-]+\x60 package is installed there/u.test(error)) return undefined
  return /resolved from (\S+) in the repository checkout/u.exec(error)?.[1] ?? '.'
}

/**
 * What to do about a failure the reader can fix themselves, in their language: a project whose packages aren't
 * installed yet, as in a fresh clone, has no compiler to read it with. The install is the project's package manager's
 * (`npm ci`, `pnpm install`…), which its lockfile names.
 */
export function adviceOf(error: string): string | undefined {
  const directory = uninstalledIn(error)
  if (directory === undefined) return undefined
  if (directory === '.') {
    return t(
      '這個專案的套件還沒安裝（例如剛 clone 下來）。在專案根目錄用它的套件管理工具安裝（npm ci、pnpm install 等），再重新開啟這個專案。',
      'The repository has no packages installed yet (a fresh clone, say). Install them at its root with its package manager (npm ci, pnpm install…), then reopen it.',
    )
  }
  return t(
    `${directory} 的套件還沒安裝（例如剛 clone 下來）。在 ${directory} 用它的套件管理工具安裝（npm ci、pnpm install 等），再重新開啟這個專案。`,
    `${directory} has no packages installed yet (a fresh clone, say). Install them in ${directory} with its package manager (npm ci, pnpm install…), then reopen the repository.`,
  )
}

/** The failures as one text to paste into a message: each part's name and extractor, then its whole failure. */
export function failureReport(parts: readonly FailedPart[]): string {
  return parts.map(part => `## ${part.name}${part.extractor ? ` (${part.extractor})` : ''}\n${part.error}`).join('\n\n')
}

/** Where copying stands: not yet, done, or left to the reader because the frame has no clipboard. */
type Copying = 'idle' | 'copied' | 'manual'

/**
 * Copies every failure at once. A renderer's frame may not reach the clipboard; the text is then shown selected, for
 * the reader to copy with the keyboard.
 */
function CopyFailures({parts}: {parts: readonly FailedPart[]}) {
  const [copying, setCopying] = useState<Copying>('idle')
  const area = useRef<HTMLTextAreaElement>(null)
  const report = failureReport(parts)
  const copy = () => {
    // A frame without a clipboard throws as it is asked, so the call runs inside the promise.
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(report))
      .then(
        () => {
          setCopying('copied')
        },
        () => {
          setCopying('manual')
          requestAnimationFrame(() => area.current?.select())
        },
      )
  }
  return (
    <div className="ad-failed-copy">
      <button type="button" onClick={copy}>
        {copying === 'copied' ? t('已複製', 'Copied') : t('複製完整訊息', 'Copy full messages')}
      </button>
      {copying === 'manual' && (
        <>
          <p>
            {t(
              '無法直接寫入剪貼簿，已選取下方文字，按 ⌘C 或 Ctrl+C 複製。',
              "The clipboard isn't reachable here: the text below is selected, press ⌘C or Ctrl+C.",
            )}
          </p>
          <textarea ref={area} readOnly value={report} onFocus={event => event.currentTarget.select()} />
        </>
      )}
    </div>
  )
}

/** What can be done about one failed part where the page can act: install its packages, or leave it out. */
function PartButtons({part, actions}: {part: FailedPart; actions: PartActions}) {
  const [busy, setBusy] = useState<string | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const directory = uninstalledIn(part.error)
  const act = (doing: string, action: () => Promise<void>) => {
    setBusy(doing)
    setProblem(undefined)
    action().then(
      () => {
        setBusy(undefined)
      },
      (error: unknown) => {
        setBusy(undefined)
        setProblem(error instanceof Error ? error.message : String(error))
      },
    )
  }
  return (
    <div className="ad-failed-actions">
      {directory === undefined ? null : (
        <button
          type="button"
          disabled={busy !== undefined}
          onClick={() => {
            act(t('安裝中…', 'Installing…'), () => actions.install(directory))
          }}
        >
          {t('安裝套件並重新抽取', 'Install packages and extract again')}
        </button>
      )}
      {part.subject === undefined ? null : (
        <button
          type="button"
          disabled={busy !== undefined}
          title={part.subject}
          onClick={() => {
            const subject = part.subject
            if (subject !== undefined) act(t('略過中…', 'Leaving out…'), () => actions.skip(subject))
          }}
        >
          {t('不要抽取這個部分', 'Leave this part out')}
        </button>
      )}
      {busy === undefined ? null : <span role="status">{busy}</span>}
      {problem === undefined ? null : <pre role="alert">{problem}</pre>}
    </div>
  )
}

/**
 * Says which parts the diagrams leave out: each one's reason, what the page can do about it (`actions`, where it can),
 * and its whole failure behind a second disclosure.
 */
export function FailedParts({parts, actions}: {parts: readonly FailedPart[]; actions?: PartActions | undefined}) {
  if (parts.length === 0) return null
  return (
    <details className="ad-failed">
      <summary>
        {t(`${parts.length} 個部分沒有抽取成功，圖上不含它們`, `${parts.length} parts weren't extracted, so the diagrams leave them out`)}
      </summary>
      <CopyFailures parts={parts} />
      <ul>
        {parts.map(part => (
          <li key={part.name}>
            <code>{part.name}</code>
            {part.extractor ? t(`（${part.extractor}）`, ` (${part.extractor})`) : ''}
            <p>{adviceOf(part.error) ?? reasonOf(part.error)}</p>
            {actions ? <PartButtons part={part} actions={actions} /> : null}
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
