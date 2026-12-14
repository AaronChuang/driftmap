import {useEffect, useMemo, useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {Member} from './model.js'
import {declarationText, declaredOf, lineDiff, type Declared, type DiffLine} from './source.js'
import {t} from './words.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

/** How a line of the diff starts, by how it changed. */
const linePrefixes: Record<DiffLine['kind'], string> = {added: '+ ', removed: '- ', same: '  '}

/** Lines with their place in the diff, which keys them. */
const numbered = (lines: readonly DiffLine[]) => lines.map((line, number) => ({...line, number}))

interface Sides {
  before: Declared | null
  after: Declared | null
  /** Both versions declare the same text, so it is read once. */
  same: boolean
}

/** Where a member is declared in each version shown: one version alone outside a comparison. */
function sidesOf(member: Member, comparing: boolean): Sides {
  const after = member.status === 'removed' ? null : declaredOf(member.evidence)
  if (!comparing) return {before: null, after, same: false}
  const before = member.status === 'added' ? null : declaredOf(member.before?.evidence ?? member.evidence)
  const hash = (data: Record<string, unknown> | undefined) => (typeof data?.sourceHash === 'string' ? data.sourceHash : undefined)
  const beforeHash = hash(member.before?.data ?? member.data)
  return {before, after, same: beforeHash !== undefined && beforeHash === hash(member.data)}
}

interface Text {
  id: string
  before: string | null
  after: string | null
  error?: string
}

/** The member's declaration read from the host, as a line diff when the versions differ, and where it is. */
export function MemberSource({
  member,
  comparing,
  requestSource,
  sequence,
}: {
  member: Member
  comparing: boolean
  requestSource: RequestSource
  /** Opens the sequence diagram from the member, where it calls something. */
  sequence?: (() => void) | undefined
}) {
  const sides = useMemo(() => sidesOf(member, comparing), [member, comparing])
  const [text, setText] = useState<Text | null>(null)
  useEffect(() => {
    let live = true
    const read = (side: 'before' | 'after', declared: Declared | null): Promise<string | null> =>
      declared
        ? requestSource({side, path: declared.path, from: declared.from, to: declared.to}).then(lines =>
            declarationText(lines, declared.column),
          )
        : Promise.resolve(null)
    const after = read('after', sides.after)
    const readBefore = () => {
      if (!comparing) return Promise.resolve(null)
      return sides.same ? after : read('before', sides.before)
    }
    const before = readBefore()
    Promise.all([before, after]).then(
      ([beforeText, afterText]) => {
        if (live) setText({id: member.id, before: beforeText, after: afterText})
      },
      (error: unknown) => {
        if (live) setText({id: member.id, before: null, after: null, error: error instanceof Error ? error.message : String(error)})
      },
    )
    return () => {
      live = false
    }
  }, [member.id, sides, comparing, requestSource])
  const where = sides.after ?? sides.before
  const current = text?.id === member.id ? text : null
  // The code shows under a long list of members: bring it into view when a member is chosen.
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    section.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'})
  }, [member.id, current])
  return (
    <section ref={section} className="ad-source" aria-label={t(`${member.label} 的程式碼`, `Code of ${member.label}`)}>
      <p className="ad-detail-heading">
        {member.label}
        {comparing ? versionsNote(current) : ''}
      </p>
      {sequence ? (
        <button type="button" className="ad-inline" onClick={sequence}>
          {t('從這裡畫循序圖', 'Draw the sequence from here')}
        </button>
      ) : null}
      {where ? (
        <p className="ad-source-path" title={`${where.path}:${where.from}`}>
          {where.path}:{where.from}
        </p>
      ) : null}
      {!where || !current || current.error ? (
        <p className="ad-none">{sourceNotice(Boolean(where), current)}</p>
      ) : (
        <>
          {comparing && current.before === current.after && member.status === 'modified' ? (
            <p className="ad-none">
              {t('程式碼文字沒有變；改變的是它讀取或呼叫的對象。', 'The code reads the same; what it reads or calls changed.')}
            </p>
          ) : null}
          <pre className="ad-code">
            {numbered(
              comparing
                ? lineDiff(current.before, current.after)
                : (current.after ?? '').split('\n').map(content => ({kind: 'same' as const, text: content})),
            ).map(line => (
              <span key={line.number} className="ad-code-line" data-change-hue={line.kind === 'same' ? undefined : line.kind}>
                {comparing ? linePrefixes[line.kind] : ''}
                {line.text}
                {'\n'}
              </span>
            ))}
          </pre>
        </>
      )}
    </section>
  )
}

/** What the heading adds about the versions, once read: added, removed or both; nothing when they read the same. */
function versionsNote(current: Text | null): string {
  if (!current || current.error || current.before === current.after) return ''
  if (current.before === null) return t('（新增）', ' (added)')
  if (current.after === null) return t('（移除）', ' (removed)')
  return t('（前後差異）', ' (before and after)')
}

/** What the panel says instead of the code: none to show, still reading, or why it couldn't be read. */
function sourceNotice(located: boolean, current: Text | null): string {
  if (!located) {
    return t(
      '這個成員沒有可顯示的程式碼（例如欄位，或宣告在其他專案）。',
      'This member has no code to show (a field, or one declared in another project).',
    )
  }
  if (!current) return t('讀取程式碼中…', 'Reading the code…')
  // The host's own words follow, quoted as its message: they may be in another language than the view.
  return t(`讀不到程式碼。主程式回報：「${current.error ?? ''}」`, `The code couldn't be read. The host said: "${current.error ?? ''}"`)
}
