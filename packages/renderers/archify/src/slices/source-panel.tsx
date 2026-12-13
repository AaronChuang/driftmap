import {useEffect, useState, type ReactNode} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from '../accepts.js'
import {lineDiff, type DiffLine} from './diff.js'
import {declarationText, type Node} from './slice.js'
import {t} from '../words.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

/** How a line of the diff starts, by how it changed. */
const linePrefixes: Record<DiffLine['kind'], string> = {added: '+ ', removed: '- ', same: '  '}

/** Lines with their place in the diff, which keys them. */
const numbered = (lines: readonly DiffLine[]) => lines.map((line, number) => ({...line, number}))

/** A statement's SQL, or why it isn't known. */
function sqlText(node: Node): string {
  if (typeof node.data.text === 'string') return node.data.text
  return t(
    '這段 SQL 的文字在編譯期無法得知（例如由執行期的值組成）。',
    "This SQL's text isn't known before it runs (values at run time make it up, for example).",
  )
}

/** An outside call's target and its package. */
function callText(node: Node): string {
  return [node.label, typeof node.data.assembly === 'string' ? t(`套件：${node.data.assembly}`, `Package: ${node.data.assembly}`) : '']
    .filter(Boolean)
    .join('\n')
}

/** The selected member's declaration, as a line diff when the versions differ; a statement's SQL; a call's target. */
export function SourcePanel({node, requestSource}: {node: Node; requestSource: RequestSource}) {
  const text = useDeclarationText(node, requestSource)
  if (node.kind === 'sql' || node.kind === 'external') return <OutsideSource node={node} />
  if (!text) return <Source heading={node.name} note={t('讀取程式碼中…', 'Reading the code…')} />
  const {before, after} = text
  if (text.error) return <Source heading={node.name} note={t(`讀不到程式碼：${text.error}`, `The code couldn't be read: ${text.error}`)} />
  if (before === null && after === null) {
    const note =
      node.kind === 'member'
        ? t(
            '這個成員沒有可顯示的程式碼（欄位、或來自其他專案）。',
            'This member has no code to show (a field, or one from another project).',
          )
        : t('選取流程裡的方法，這裡會顯示它的程式碼。', 'Select a method in the flow to show its code here.')
    return <Source heading={node.name} note={note} />
  }
  return (
    <Source heading={`${node.name}${versionsNote(before, after)}`}>
      {before === after && node.status === 'modified' ? (
        <p className="fs-none">
          {t(
            '程式碼文字沒有變；改變的是它讀取或呼叫的對象，例如讀取的欄位改成了屬性。',
            'The code reads the same; what it reads or calls changed (a field it reads became a property, for example).',
          )}
        </p>
      ) : null}
      <pre className="fs-code">
        {numbered(lineDiff(before, after)).map(line => (
          <span key={line.number} className="fs-code-line" data-line={line.kind}>
            {linePrefixes[line.kind]}
            {line.text}
            {'\n'}
          </span>
        ))}
      </pre>
    </Source>
  )
}

/** The panel around a declaration: its heading, then a note or the code. */
function Source({heading, note, children}: {heading: ReactNode; note?: string; children?: ReactNode}) {
  return (
    <section className="fs-source" aria-label={t('程式碼', 'Code')}>
      <p className="fs-heading">{heading}</p>
      {note === undefined ? null : <p className="fs-none">{note}</p>}
      {children}
    </section>
  )
}

/** A raw SQL statement's text, or an outside call's target and package. */
function OutsideSource({node}: {node: Node}) {
  const sql = node.kind === 'sql'
  const heading = sql ? t('原生 SQL', 'Raw SQL') : t('外部呼叫', 'Outside call')
  const candidate =
    node.data.candidate === true
      ? t('（其中之一：實際執行哪一段，要看執行時的值）', ' (one of these: which one runs depends on values at run time)')
      : ''
  return (
    <Source heading={`${heading}${candidate}`}>
      <pre className="fs-code">{sql ? sqlText(node) : callText(node)}</pre>
    </Source>
  )
}

/** What the heading adds about the versions: added, removed or both. */
function versionsNote(before: string | null, after: string | null): string {
  if (before === after) return ''
  if (before === null) return t('（新增）', ' (added)')
  if (after === null) return t('（移除）', ' (removed)')
  return t('（前後差異）', ' (before and after)')
}

interface DeclarationText {
  id: string
  before: string | null
  after: string | null
  error?: string
}

/**
 * A member's declaration in each version, read from the host by the range its evidence names (or kept in its data,
 * from older extractions); null while it loads. Equal digests read the text once.
 */
function useDeclarationText(node: Node, requestSource: RequestSource): DeclarationText | null {
  const [state, setState] = useState<DeclarationText | null>(null)
  useEffect(() => {
    let live = true
    const read = (side: 'before' | 'after'): Promise<string | null> => {
      const kept = node.source[side]
      if (kept !== null) return Promise.resolve(kept)
      const declared = node.declared[side]
      if (!declared) return Promise.resolve(null)
      return requestSource({side, path: declared.path, from: declared.from, to: declared.to}).then(lines =>
        declarationText(lines, declared.column),
      )
    }
    const after = read('after')
    const same = node.hash.before !== null && node.hash.before === node.hash.after
    const before = same ? after : read('before')
    Promise.all([before, after]).then(
      ([beforeText, afterText]) => {
        if (live) setState({id: node.id, before: beforeText, after: afterText})
      },
      (error: unknown) => {
        if (live) setState({id: node.id, before: null, after: null, error: error instanceof Error ? error.message : String(error)})
      },
    )
    return () => {
      live = false
    }
  }, [node, requestSource])
  return state?.id === node.id ? state : null
}
