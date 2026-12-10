import {useEffect, useMemo, useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {mostFileLines as mostLines} from './constants.js'
import type {Type} from './model.js'
import {lineDiff, locatedOf} from './source.js'
import {t} from './words.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

interface Read {
  before: string | null
  after: string | null
  error?: string
}

/** A line as shown: its text, how it changed, and its number in the After version (Before for a removed one). */
interface Shown {
  text: string
  kind: 'same' | 'added' | 'removed'
  number: number
}

/** How a line of the file's diff starts, by how it changed. */
const linePrefixes: Record<Shown['kind'], string> = {added: '+ ', removed: '- ', same: '  '}

/**
 * The whole file a type is declared in, over the diagram, scrolled to the type's declaration; in a comparison, the
 * file's line diff. Escape or the close button closes it.
 */
export function FileView({
  type,
  comparing,
  requestSource,
  onClose,
}: {
  type: Type
  comparing: boolean
  requestSource: RequestSource
  onClose: () => void
}) {
  const {after, before} = useMemo(
    () => ({
      after: type.status === 'removed' ? null : locatedOf(type.evidence),
      before: comparing && type.status !== 'added' ? locatedOf(type.before?.evidence ?? type.evidence) : null,
    }),
    [type, comparing],
  )
  const where = after ?? before
  const [read, setRead] = useState<Read | null>(null)
  useEffect(() => {
    let live = true
    const lines = (side: 'before' | 'after', at: {path: string} | null) =>
      at ? requestSource({side, path: at.path, from: 1, to: mostLines}) : Promise.resolve(null)
    Promise.all([lines('before', before), lines('after', after)]).then(
      ([beforeText, afterText]) => {
        if (live) setRead({before: beforeText, after: afterText})
      },
      (error: unknown) => {
        if (live) setRead({before: null, after: null, error: error instanceof Error ? error.message : String(error)})
      },
    )
    return () => {
      live = false
    }
  }, [after, before, requestSource])
  const shown = useMemo<Shown[]>(() => {
    if (!read || read.error) return []
    const lines =
      comparing && read.before !== read.after
        ? lineDiff(read.before, read.after)
        : (read.after ?? read.before ?? '').split('\n').map(text => ({kind: 'same' as const, text}))
    let afterNumber = 0
    let beforeNumber = 0
    return lines.map(line => {
      if (line.kind !== 'added') beforeNumber++
      if (line.kind !== 'removed') afterNumber++
      return {...line, number: line.kind === 'removed' ? beforeNumber : afterNumber}
    })
  }, [read, comparing])
  const declared = where?.line
  const target = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    target.current?.scrollIntoView({block: 'center'})
  }, [shown])
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    globalThis.addEventListener('keydown', close)
    return () => globalThis.removeEventListener('keydown', close)
  }, [onClose])
  const truncated = [read?.before, read?.after].some(text => (text ?? '').split('\n').length >= mostLines)
  const differs = comparing && read && !read.error && read.before !== read.after
  const notice = fileNotice(where, read)
  return (
    <div className="ad-file-backdrop">
      <section className="ad-file" role="dialog" aria-label={t(`${type.label} 所在的檔案`, `The file ${type.label} is in`)}>
        <div className="ad-file-head">
          <div>
            <p className="ad-detail-heading">
              {type.label}
              {differs ? t('（檔案前後差異）', ' (the file before and after)') : ''}
            </p>
            {where ? <p className="ad-source-path">{where.path}</p> : null}
          </div>
          <button type="button" className="ad-detail-close" onClick={onClose} aria-label={t('關閉檔案', 'Close the file')}>
            ✕
          </button>
        </div>
        {notice === undefined ? (
          <>
            {comparing && !differs ? (
              <p className="ad-none">{t('這個檔案前後沒有差異。', 'The file reads the same in both versions.')}</p>
            ) : null}
            {truncated ? (
              <p className="ad-none">{t(`只顯示前 ${mostLines} 行。`, `Only the first ${mostLines} lines are shown.`)}</p>
            ) : null}
            <pre className="ad-code ad-file-code">
              {shown.map(line => {
                const here = line.kind !== 'removed' && line.number === declared
                return (
                  <span
                    key={`${line.kind}-${line.number}`}
                    ref={here ? target : undefined}
                    className="ad-code-line"
                    data-change-hue={line.kind === 'same' ? undefined : line.kind}
                    data-declared={here ? '' : undefined}
                  >
                    <span className="ad-line-number" aria-hidden="true">
                      {line.number}
                    </span>
                    {differs ? linePrefixes[line.kind] : ''}
                    {line.text}
                    {'\n'}
                  </span>
                )
              })}
            </pre>
          </>
        ) : (
          <p className="ad-none">{notice}</p>
        )}
      </section>
    </div>
  )
}

/** What the panel says instead of the file: none recorded, still reading, or why it couldn't be read. */
function fileNotice(where: {path: string} | null, read: Read | null): string | undefined {
  if (!where) return t('這個型別沒有記錄它所在的檔案。', 'This type has no file recorded.')
  if (!read) return t('讀取檔案中…', 'Reading the file…')
  if (read.error) return t(`讀不到檔案：${read.error}`, `The file couldn't be read: ${read.error}`)
  return undefined
}
