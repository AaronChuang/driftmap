import {useEffect, useMemo, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {Member, Type} from './model.js'
import type {Entry} from './sequence.js'
import type {Table} from './database.js'
import {declarationText, declaredOf, lineDiff, type Declared} from './source.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

const changeWords: Record<string, string> = {added: '新增', removed: '移除', modified: '修改'}

/** Where a type's diagrams are, as links from its detail: each absent where that diagram can't show it. */
export interface DetailLinks {
  /** Focuses the class diagram on it. */
  focus?: (() => void) | undefined
  /** Opens the architecture diagram at its namespace. */
  place?: (() => void) | undefined
  /** Opens an entry's sequence diagram. */
  entry: (id: string) => void
  /** The tables its properties map to, each opening the ERD on it. */
  tables?: {id: string; label: string; open: () => void}[] | undefined
}

/**
 * The selected type beside the diagram: where it is, the other diagrams that show it, its members (changed ones
 * first in a comparison) and the selected member's declaration, as a line diff when the versions differ.
 */
export function TypeDetail({
  type,
  comparing,
  place,
  entries,
  member,
  onMember,
  links,
  requestSource,
  onClose,
}: {
  type: Type
  comparing: boolean
  place: string | undefined
  /** The entries whose flow reaches the type. */
  entries: readonly Entry[]
  member: string | null
  onMember: (id: string | null) => void
  links: DetailLinks
  requestSource: RequestSource
  onClose: () => void
}) {
  const members = useMemo(
    () =>
      comparing ? [...type.members].sort((a, b) => Number(b.status !== 'unchanged') - Number(a.status !== 'unchanged')) : type.members,
    [type, comparing],
  )
  const changed = comparing ? type.members.filter(each => each.status !== 'unchanged').length : 0
  const shown = members.find(each => each.id === member) ?? (changed ? members[0] : undefined)
  const [allEntries, setAllEntries] = useState(false)
  const listedEntries = allEntries ? entries : entries.slice(0, 5)
  return (
    <aside className="ad-detail" aria-label={`${type.label} 的細節`}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {[
              typeof type.data.typeKind === 'string' ? type.data.typeKind : '型別',
              comparing && type.status !== 'unchanged' ? changeWords[type.status] : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h2 className="ad-detail-name" title={type.label}>
            {type.label}
          </h2>
          {place ? (
            <p className="ad-detail-place" title={place}>
              {place}
            </p>
          ) : null}
        </div>
        <button type="button" className="ad-detail-close" onClick={onClose} aria-label="關閉細節">
          ✕
        </button>
      </div>

      <section aria-label="在其他圖查看">
        <p className="ad-detail-heading">在其他圖查看</p>
        <div className="ad-detail-links">
          {links.focus ? (
            <button type="button" onClick={links.focus}>
              <span>以它為焦點</span>
              <span className="ad-detail-where">類別圖</span>
            </button>
          ) : null}
          {links.place ? (
            <button type="button" onClick={links.place}>
              <span>它在架構中的位置</span>
              <span className="ad-detail-where">架構圖</span>
            </button>
          ) : null}
          {(links.tables ?? []).map(table => (
            <button key={table.id} type="button" onClick={table.open}>
              <span className="ad-detail-item" title={table.label}>
                資料表 {table.label}
              </span>
              <span className="ad-detail-where">ERD</span>
            </button>
          ))}
        </div>
        {entries.length ? (
          <>
            <p className="ad-detail-sub">經過它的入口（{entries.length}）</p>
            <ul className="ad-detail-list">
              {listedEntries.map(entry => (
                <li key={entry.id}>
                  <button type="button" onClick={() => links.entry(entry.id)} data-change={entry.changed ? 'modified' : undefined}>
                    <span className="ad-detail-item" title={`${entry.ownerLabel}.${entry.label}`}>
                      {entry.ownerLabel}.{entry.label}
                    </span>
                    <span className="ad-detail-where">循序圖</span>
                  </button>
                </li>
              ))}
            </ul>
            {entries.length > listedEntries.length || allEntries ? (
              <button type="button" className="ad-inline" onClick={() => setAllEntries(!allEntries)}>
                {allEntries ? '只列前 5 個' : `列出全部 ${entries.length} 個`}
              </button>
            ) : null}
          </>
        ) : (
          <p className="ad-detail-sub">沒有入口的流程經過它。</p>
        )}
      </section>

      <section aria-label="成員">
        <p className="ad-detail-heading">
          成員（{type.members.length}
          {changed ? `，${changed} 個有變更` : ''}）
        </p>
        {members.length ? (
          <ul className="ad-detail-list ad-detail-members">
            {members.map(each => (
              <li key={each.id}>
                <button
                  type="button"
                  aria-pressed={each.id === shown?.id}
                  data-change={comparing && each.status !== 'unchanged' ? each.status : undefined}
                  onClick={() => onMember(each.id === shown?.id ? null : each.id)}
                >
                  <span className="ad-detail-item" title={signatureOf(each)}>
                    {each.label}
                  </span>
                  {comparing && each.status !== 'unchanged' ? <span className="ad-detail-where">{changeWords[each.status]}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ad-detail-sub">沒有成員。</p>
        )}
      </section>

      {shown ? <MemberSource member={shown} comparing={comparing} requestSource={requestSource} /> : null}
    </aside>
  )
}

const signatureOf = (member: Member) => (typeof member.data.signature === 'string' ? member.data.signature : member.label)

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
function MemberSource({member, comparing, requestSource}: {member: Member; comparing: boolean; requestSource: RequestSource}) {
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
    const before = !comparing ? Promise.resolve(null) : sides.same ? after : read('before', sides.before)
    Promise.all([before, after]).then(
      ([before, after]) => {
        if (live) setText({id: member.id, before, after})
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
  return (
    <section className="ad-source" aria-label={`${member.label} 的程式碼`}>
      <p className="ad-detail-heading">
        {member.label}
        {current && comparing && !current.error && current.before !== current.after
          ? current.before === null
            ? '（新增）'
            : current.after === null
              ? '（移除）'
              : '（前後差異）'
          : ''}
      </p>
      {where ? (
        <p className="ad-source-path" title={`${where.path}:${where.from}`}>
          {where.path}:{where.from}
        </p>
      ) : null}
      {!where ? (
        <p className="ad-none">這個成員沒有可顯示的程式碼（例如欄位，或宣告在其他專案）。</p>
      ) : !current ? (
        <p className="ad-none">讀取程式碼中…</p>
      ) : current.error ? (
        <p className="ad-none">讀不到程式碼：{current.error}</p>
      ) : (
        <>
          {comparing && current.before === current.after && member.status === 'modified' ? (
            <p className="ad-none">程式碼文字沒有變；改變的是它讀取或呼叫的對象。</p>
          ) : null}
          <pre className="ad-code">
            {(comparing
              ? lineDiff(current.before, current.after)
              : (current.after ?? '').split('\n').map(text => ({kind: 'same' as const, text}))
            ).map((line, index) => (
              <span key={index} className="ad-code-line" data-line={line.kind}>
                {comparing ? (line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  ') : ''}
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

/**
 * The selected table beside the diagram: its context, the entity types mapped to it, its columns (changed ones first
 * in a comparison) and, for the selected column, its type, the properties mapped to it and the entries whose flow
 * writes it, each opening its data flow.
 */
export function TableDetail({
  table,
  comparing,
  types,
  focus,
  column,
  onColumn,
  writers,
  properties,
  openFlow,
  onClose,
}: {
  table: Table
  comparing: boolean
  /** The entity types mapped to it, each opening its class diagram. */
  types: {id: string; label: string; open: () => void}[]
  /** Centres the ERD on it; absent while it is. */
  focus?: (() => void) | undefined
  column: string | null
  onColumn: (id: string | null) => void
  /** The entries whose flow writes a column. */
  writers: (column: string) => readonly Entry[]
  /** A property's name with its type's. */
  properties: (id: string) => string
  openFlow: (entry: string) => void
  onClose: () => void
}) {
  const columns = useMemo(
    () =>
      comparing ? [...table.columns].sort((a, b) => Number(b.status !== 'unchanged') - Number(a.status !== 'unchanged')) : table.columns,
    [table, comparing],
  )
  const changed = comparing ? table.columns.filter(each => each.status !== 'unchanged').length : 0
  const shown = columns.find(each => each.id === column)
  const written = useMemo(() => (shown ? writers(shown.id) : []), [shown, writers])
  const [allWriters, setAllWriters] = useState(false)
  const listedWriters = allWriters ? written : written.slice(0, 5)
  return (
    <aside className="ad-detail" aria-label={`${table.label} 的細節`}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {['資料表', comparing && table.status !== 'unchanged' ? changeWords[table.status] : ''].filter(Boolean).join(' · ')}
          </p>
          <h2 className="ad-detail-name" title={table.label}>
            {table.label}
          </h2>
          {table.context ? <p className="ad-detail-place">{table.context}</p> : null}
        </div>
        <button type="button" className="ad-detail-close" onClick={onClose} aria-label="關閉細節">
          ✕
        </button>
      </div>

      <section aria-label="在其他圖查看">
        <p className="ad-detail-heading">在其他圖查看</p>
        <div className="ad-detail-links">
          {focus ? (
            <button type="button" onClick={focus}>
              <span>它與相關的資料表</span>
              <span className="ad-detail-where">ERD</span>
            </button>
          ) : null}
          {types.map(type => (
            <button key={type.id} type="button" onClick={type.open}>
              <span className="ad-detail-item" title={type.label}>
                實體 {type.label}
              </span>
              <span className="ad-detail-where">類別圖</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-label="欄位">
        <p className="ad-detail-heading">
          欄位（{table.columns.length}
          {changed ? `，${changed} 個有變更` : ''}）
        </p>
        <ul className="ad-detail-list ad-detail-members">
          {columns.map(each => (
            <li key={each.id}>
              <button
                type="button"
                aria-pressed={each.id === shown?.id}
                data-change={comparing && each.status !== 'unchanged' ? each.status : undefined}
                onClick={() => onColumn(each.id === shown?.id ? null : each.id)}
              >
                <span className="ad-detail-item" title={`${each.label} ${each.type}`}>
                  {each.primaryKey ? <span className="ad-key">PK</span> : null}
                  {each.label}
                </span>
                <span className="ad-detail-where">{comparing && each.status !== 'unchanged' ? changeWords[each.status] : each.type}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {shown ? (
        <section aria-label={`${shown.label} 欄位`}>
          <p className="ad-detail-heading">{shown.label}</p>
          <p className="ad-detail-sub">
            {[
              shown.previousType && comparing ? `${shown.previousType} → ${shown.type}` : shown.type,
              shown.nullable ? '可為 null' : '不可為 null',
              shown.primaryKey ? '主鍵' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {shown.properties.length ? <p className="ad-detail-sub">對應屬性：{shown.properties.map(properties).join('、')}</p> : null}
          <p className="ad-detail-sub">
            寫入這個欄位的入口（{written.length}）{written.length ? '' : '：沒有找到'}
          </p>
          {written.length ? (
            <>
              <ul className="ad-detail-list">
                {listedWriters.map(entry => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => openFlow(entry.id)} data-change={entry.changed ? 'modified' : undefined}>
                      <span className="ad-detail-item" title={`${entry.ownerLabel}.${entry.label}`}>
                        {entry.ownerLabel}.{entry.label}
                      </span>
                      <span className="ad-detail-where">資料流</span>
                    </button>
                  </li>
                ))}
              </ul>
              {written.length > 5 ? (
                <button type="button" className="ad-inline" onClick={() => setAllWriters(!allWriters)}>
                  {allWriters ? '只列前 5 個' : `列出全部 ${written.length} 個`}
                </button>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </aside>
  )
}
