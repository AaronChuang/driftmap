import {useEffect, useMemo, useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {Member, Type} from './model.js'
import type {Entry} from './sequence.js'
import type {Table} from './database.js'
import {declarationText, declaredOf, lineDiff, locatedOf, type Declared} from './source.js'
import {FileView} from './file.js'
import {Name} from './name.js'
import {t} from './words.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

const changeWords = (): Record<string, string> => ({
  added: t('新增', 'Added'),
  removed: t('移除', 'Removed'),
  modified: t('修改', 'Modified'),
})

/** Where a type's diagrams are, as links from its detail: each absent where that diagram can't show it. */
export interface DetailLinks {
  /** Focuses the class diagram on it. */
  focus?: (() => void) | undefined
  /** Opens the architecture diagram at its namespace. */
  place?: (() => void) | undefined
  /** Opens an entry's sequence diagram. */
  entry: (id: string) => void
  /** Opens the sequence diagram from a member, for one that calls something and isn't drawn from already. */
  sequence?: ((member: string) => (() => void) | undefined) | undefined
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
  // The type whose file is open; another type selected closes it.
  const [fileOf, setFileOf] = useState<string | null>(null)
  const located = locatedOf(type.evidence) ?? locatedOf(type.before?.evidence)
  return (
    <aside className="ad-detail" aria-label={t(`${type.label} 的細節`, `Details of ${type.label}`)}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {[
              typeof type.data.typeKind === 'string' ? type.data.typeKind : t('型別', 'type'),
              comparing && type.status !== 'unchanged' ? changeWords()[type.status] : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h2 className="ad-detail-name" title={type.label}>
            <Name text={type.label} />
          </h2>
          {place ? (
            <p className="ad-detail-place" title={place}>
              {place}
            </p>
          ) : null}
        </div>
        <button type="button" className="ad-detail-close" onClick={onClose} aria-label={t('關閉細節', 'Close details')}>
          ✕
        </button>
      </div>

      {located ? (
        <section aria-label={t('原始碼', 'Source')}>
          <p className="ad-detail-heading">{t('原始碼', 'Source')}</p>
          <div className="ad-detail-links">
            <button type="button" onClick={() => setFileOf(type.id)}>
              <span>{comparing ? t('看整個檔案的前後差異', 'The whole file, before and after') : t('看整個檔案', 'The whole file')}</span>
              <span className="ad-detail-where" title={located.path}>
                {located.path.split('/').pop()}
              </span>
            </button>
          </div>
        </section>
      ) : null}
      {fileOf === type.id ? (
        <FileView type={type} comparing={comparing} requestSource={requestSource} onClose={() => setFileOf(null)} />
      ) : null}

      <section aria-label={t('在其他圖查看', 'In other diagrams')}>
        <p className="ad-detail-heading">{t('在其他圖查看', 'In other diagrams')}</p>
        <div className="ad-detail-links">
          {links.focus ? (
            <button type="button" onClick={links.focus}>
              <span>{t('以它為焦點', 'Focus on it')}</span>
              <span className="ad-detail-where">{t('類別圖', 'Class')}</span>
            </button>
          ) : null}
          {links.place ? (
            <button type="button" onClick={links.place}>
              <span>{t('它在架構中的位置', 'Where it sits in the architecture')}</span>
              <span className="ad-detail-where">{t('架構圖', 'Architecture')}</span>
            </button>
          ) : null}
          {(links.tables ?? []).map(table => (
            <button key={table.id} type="button" onClick={table.open}>
              <span className="ad-detail-item" title={table.label}>
                {t('資料表', 'Table')} <Name text={table.label} />
              </span>
              <span className="ad-detail-where">ERD</span>
            </button>
          ))}
        </div>
        {entries.length ? (
          <>
            <p className="ad-detail-sub">
              {t('經過它的入口', 'Entries through it')} ({entries.length})
            </p>
            <ul className="ad-detail-list">
              {listedEntries.map(entry => (
                <li key={entry.id}>
                  <button type="button" onClick={() => links.entry(entry.id)} data-change={entry.changed ? 'modified' : undefined}>
                    <span className="ad-detail-item" title={`${entry.ownerLabel}.${entry.label}`}>
                      <Name text={`${entry.ownerLabel}.${entry.label}`} />
                    </span>
                    <span className="ad-detail-where">{t('循序圖', 'Sequence')}</span>
                  </button>
                </li>
              ))}
            </ul>
            {entries.length > listedEntries.length || allEntries ? (
              <button type="button" className="ad-inline" onClick={() => setAllEntries(!allEntries)}>
                {allEntries ? t('只列前 5 個', 'First 5 only') : t(`列出全部 ${entries.length} 個`, `All ${entries.length}`)}
              </button>
            ) : null}
          </>
        ) : (
          <p className="ad-detail-sub">{t('沒有入口的流程經過它。', "No entry's flow passes through it.")}</p>
        )}
      </section>

      <section aria-label={t('成員', 'Members')}>
        <p className="ad-detail-heading">
          {t('成員', 'Members')} ({type.members.length}
          {changed ? t(`，${changed} 個有變更`, `, ${changed} changed`) : ''})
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
                    <Name text={each.label} />
                  </span>
                  {comparing && each.status !== 'unchanged' ? <span className="ad-detail-where">{changeWords()[each.status]}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ad-detail-sub">{t('沒有成員。', 'No members.')}</p>
        )}
      </section>

      {shown ? (
        <MemberSource member={shown} comparing={comparing} requestSource={requestSource} sequence={links.sequence?.(shown.id)} />
      ) : null}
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
function MemberSource({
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
  // The code shows under a long list of members: bring it into view when a member is chosen.
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    section.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'})
  }, [member.id, current])
  return (
    <section ref={section} className="ad-source" aria-label={t(`${member.label} 的程式碼`, `Code of ${member.label}`)}>
      <p className="ad-detail-heading">
        {member.label}
        {current && comparing && !current.error && current.before !== current.after
          ? current.before === null
            ? t('（新增）', ' (added)')
            : current.after === null
              ? t('（移除）', ' (removed)')
              : t('（前後差異）', ' (before and after)')
          : ''}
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
      {!where ? (
        <p className="ad-none">
          {t(
            '這個成員沒有可顯示的程式碼（例如欄位，或宣告在其他專案）。',
            'This member has no code to show (a field, or one declared in another project).',
          )}
        </p>
      ) : !current ? (
        <p className="ad-none">{t('讀取程式碼中…', 'Reading the code…')}</p>
      ) : current.error ? (
        <p className="ad-none">{t(`讀不到程式碼：${current.error}`, `The code couldn't be read: ${current.error}`)}</p>
      ) : (
        <>
          {comparing && current.before === current.after && member.status === 'modified' ? (
            <p className="ad-none">
              {t('程式碼文字沒有變；改變的是它讀取或呼叫的對象。', 'The code reads the same; what it reads or calls changed.')}
            </p>
          ) : null}
          <pre className="ad-code">
            {(comparing
              ? lineDiff(current.before, current.after)
              : (current.after ?? '').split('\n').map(text => ({kind: 'same' as const, text}))
            ).map((line, index) => (
              <span key={index} className="ad-code-line" data-change-hue={line.kind === 'same' ? undefined : line.kind}>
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
  writersOfTable,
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
  /** Lists the entries whose flow writes it, in the sequence diagram. */
  writersOfTable: () => void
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
    <aside className="ad-detail" aria-label={t(`${table.label} 的細節`, `Details of ${table.label}`)}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">
            {[t('資料表', 'Table'), comparing && table.status !== 'unchanged' ? changeWords()[table.status] : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h2 className="ad-detail-name" title={table.label}>
            <Name text={table.label} />
          </h2>
          {table.context ? <p className="ad-detail-place">{table.context}</p> : null}
        </div>
        <button type="button" className="ad-detail-close" onClick={onClose} aria-label={t('關閉細節', 'Close details')}>
          ✕
        </button>
      </div>

      <section aria-label={t('在其他圖查看', 'In other diagrams')}>
        <p className="ad-detail-heading">{t('在其他圖查看', 'In other diagrams')}</p>
        <div className="ad-detail-links">
          {focus ? (
            <button type="button" onClick={focus}>
              <span>{t('它與相關的資料表', 'It and the tables it relates to')}</span>
              <span className="ad-detail-where">ERD</span>
            </button>
          ) : null}
          {types.map(type => (
            <button key={type.id} type="button" onClick={type.open}>
              <span className="ad-detail-item" title={type.label}>
                {t('實體', 'Entity')} {type.label}
              </span>
              <span className="ad-detail-where">{t('類別圖', 'Class')}</span>
            </button>
          ))}
          <button type="button" onClick={writersOfTable}>
            <span>{t('寫入它的入口', 'The entries that write it')}</span>
            <span className="ad-detail-where">{t('循序圖', 'Sequence')}</span>
          </button>
        </div>
      </section>

      <section aria-label={t('欄位', 'Columns')}>
        <p className="ad-detail-heading">
          {t('欄位', 'Columns')} ({table.columns.length}
          {changed ? t(`，${changed} 個有變更`, `, ${changed} changed`) : ''})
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
                <span className="ad-detail-where">{comparing && each.status !== 'unchanged' ? changeWords()[each.status] : each.type}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {shown ? (
        <section aria-label={t(`${shown.label} 欄位`, `Column ${shown.label}`)}>
          <p className="ad-detail-heading">{shown.label}</p>
          <p className="ad-detail-sub">
            {[
              shown.previousType && comparing ? `${shown.previousType} → ${shown.type}` : shown.type,
              shown.nullable ? t('可為 null', 'nullable') : t('不可為 null', 'not null'),
              shown.primaryKey ? t('主鍵', 'primary key') : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {shown.properties.length ? (
            <p className="ad-detail-sub">
              {t('對應屬性：', 'Properties: ')}
              {shown.properties.map(properties).join(t('、', ', '))}
            </p>
          ) : null}
          <p className="ad-detail-sub">
            {t('寫入這個欄位的入口', 'Entries that write this column')} ({written.length})
            {written.length ? '' : t('：沒有找到', ': none found')}
          </p>
          {written.length ? (
            <>
              <ul className="ad-detail-list">
                {listedWriters.map(entry => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => openFlow(entry.id)} data-change={entry.changed ? 'modified' : undefined}>
                      <span className="ad-detail-item" title={`${entry.ownerLabel}.${entry.label}`}>
                        <Name text={`${entry.ownerLabel}.${entry.label}`} />
                      </span>
                      <span className="ad-detail-where">{t('資料流', 'Data flow')}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {written.length > 5 ? (
                <button type="button" className="ad-inline" onClick={() => setAllWriters(!allWriters)}>
                  {allWriters ? t('只列前 5 個', 'First 5 only') : t(`列出全部 ${written.length} 個`, `All ${written.length}`)}
                </button>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </aside>
  )
}
