import {useMemo, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {Member, Type} from './model.js'
import type {Entry} from './sequence.js'
import {detailListFirst} from './constants.js'
import {Fold} from './detail-fold.js'
import {changeWords, listToggle} from './detail-words.js'
import {locatedOf} from './source.js'
import {FileView} from './file.js'
import {MemberSource} from './member-source.js'
import {Name} from './name.js'
import {t} from './words.js'

type RequestSource = RendererProps<typeof accepts>['requestSource']

/** A member's signature, or its name where it has none. */
const signatureOf = (member: Member) => (typeof member.data.signature === 'string' ? member.data.signature : member.label)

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
  /** Where it is, short (its namespace relative to its project) and whole. */
  place: {short: string; whole: string} | undefined
  /** The entries whose flow reaches the type. */
  entries: readonly Entry[]
  member: string | null
  onMember: (id: string | null) => void
  links: DetailLinks
  requestSource: RequestSource
  onClose: () => void
}) {
  const members = useMemo(
    () => (comparing ? type.members.toSorted((a, b) => Number(b.status !== 'unchanged') - Number(a.status !== 'unchanged')) : type.members),
    [type, comparing],
  )
  const changed = comparing ? type.members.filter(each => each.status !== 'unchanged').length : 0
  const shown = members.find(each => each.id === member) ?? (changed ? members[0] : undefined)
  const [allEntries, setAllEntries] = useState(false)
  const listedEntries = allEntries ? entries : entries.slice(0, detailListFirst)
  // The type whose file is open; another type selected closes it.
  const [fileOf, setFileOf] = useState<string | null>(null)
  const located = locatedOf(type.evidence) ?? locatedOf(type.before?.evidence)
  return (
    <aside className="ad-detail" aria-label={t(`${type.label} 的細節`, `Details of ${type.label}`)}>
      <div className="ad-detail-head">
        <div>
          <h2 className="ad-detail-name" title={type.label}>
            <span className="ad-detail-kind">
              {[
                typeof type.data.typeKind === 'string' ? type.data.typeKind : t('型別', 'type'),
                comparing && type.status !== 'unchanged' ? changeWords()[type.status] : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>{' '}
            <Name text={type.label} />
          </h2>
          {place ? (
            <p className="ad-detail-place" title={place.whole}>
              {place.short}
            </p>
          ) : null}
        </div>
        <button type="button" className="ad-detail-close" onClick={onClose} aria-label={t('關閉細節', 'Close details')}>
          ✕
        </button>
      </div>

      {located ? (
        <Fold name="source" label={t('原始碼', 'Source')} heading={t('原始碼', 'Source')}>
          <div className="ad-detail-links">
            <button type="button" onClick={() => setFileOf(type.id)}>
              <span>{comparing ? t('看整個檔案的前後差異', 'The whole file, before and after') : t('看整個檔案', 'The whole file')}</span>
              <span className="ad-detail-where" title={located.path}>
                {located.path.split('/').pop()}
              </span>
            </button>
          </div>
        </Fold>
      ) : null}
      {fileOf === type.id ? (
        <FileView type={type} comparing={comparing} requestSource={requestSource} onClose={() => setFileOf(null)} />
      ) : null}

      <Fold name="diagrams" label={t('在其他圖查看', 'In other diagrams')} heading={t('在其他圖查看', 'In other diagrams')}>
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
      </Fold>

      <Fold
        name="entries"
        label={t('經過它的入口', 'Entries through it')}
        heading={`${t('經過它的入口', 'Entries through it')} (${entries.length})`}
      >
        {entries.length ? (
          <>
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
                {listToggle(allEntries, entries.length, detailListFirst)}
              </button>
            ) : null}
          </>
        ) : (
          <p className="ad-detail-sub">{t('沒有入口的流程經過它。', "No entry's flow passes through it.")}</p>
        )}
      </Fold>

      <Fold
        name="members"
        label={t('成員', 'Members')}
        heading={`${t('成員', 'Members')} (${type.members.length}${changed ? t(`，${changed} 個有變更`, `, ${changed} changed`) : ''})`}
      >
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
      </Fold>

      {shown ? (
        <MemberSource member={shown} comparing={comparing} requestSource={requestSource} sequence={links.sequence?.(shown.id)} />
      ) : null}
    </aside>
  )
}

export {TableDetail} from './table-detail.js'
