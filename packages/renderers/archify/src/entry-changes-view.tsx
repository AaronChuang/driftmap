// What a comparison changed about the entry chosen, in its details: directly (the entry itself, its owner type) and
// what its flow passes through, each change a row that inspects its member (its code before and after) under the
// entry, a re-signed one with its signature before and after word by word.
import {useState} from 'react'
import {entryChangeLimit} from './constants.js'
import type {EntryChanges, MemberChange} from './entry-changes.js'
import {SignatureDiff} from './signature-diff.js'
import type {Models} from './view-models.js'
import type {Change} from './view-state.js'
import {t, withCount} from './words.js'

/** What changed about a member, in words beside its mark. */
function whatWords(change: MemberChange): string {
  if (change.what === 'type') return t('型別有變更', 'Type changed')
  if (change.what === 'signature') return t('簽章改變', 'Re-signed')
  if (change.what === 'body') return t('內容修改', 'Body changed')
  return change.status === 'added' ? t('新增', 'Added') : t('移除', 'Removed')
}

/** Picks a change's member (its type, for the type itself) to inspect under the entry. */
const inspecting =
  (change: MemberChange): Change =>
  () => ({picked: change.owner, pickedMember: change.what === 'type' ? null : change.member, pickedColumn: null, marked: null})

function Row({change, models, go}: {change: MemberChange; models: Models; go: (change: Change) => void}) {
  const owner = models.labelOf.get(change.owner) ?? change.owner
  const name = change.what === 'type' ? owner : `${owner}.${models.labelOf.get(change.member) ?? change.member}`
  return (
    <li>
      <button type="button" data-change={change.status} title={t(`檢視 ${name}`, `Inspect ${name}`)} onClick={() => go(inspecting(change))}>
        <span className="ad-change-name">{name}</span>
        <span className="ad-detail-where">{whatWords(change)}</span>
      </button>
      {change.what === 'signature' && change.before && change.after ? <SignatureDiff before={change.before} after={change.after} /> : null}
    </li>
  )
}

function Group({
  heading,
  changes,
  models,
  go,
}: {
  heading: string
  changes: readonly MemberChange[]
  models: Models
  go: (change: Change) => void
}) {
  const [all, setAll] = useState(false)
  if (!changes.length) return null
  const shown = all ? changes : changes.slice(0, entryChangeLimit)
  return (
    <>
      <p className="ad-detail-sub">{withCount(heading, changes.length)}</p>
      <ul className="ad-entry-changes">
        {shown.map(change => (
          <Row key={`${change.what}-${change.member}`} change={change} models={models} go={go} />
        ))}
      </ul>
      {changes.length > shown.length ? (
        <button type="button" className="ad-inline" onClick={() => setAll(true)}>
          {t(`還有 ${changes.length - shown.length} 個`, `${changes.length - shown.length} more`)}
        </button>
      ) : null}
    </>
  )
}

export function EntryChangesView({changes, models, go}: {changes: EntryChanges; models: Models; go: (change: Change) => void}) {
  if (!changes.direct.length && !changes.through.length) return null
  return (
    <section className="ad-entry-change-list">
      <h3 className="ad-detail-heading">{t('變了什麼', 'What changed')}</h3>
      <Group heading={t('直接', 'Directly')} changes={changes.direct} models={models} go={go} />
      <Group heading={t('流程經過的', 'Along its flow')} changes={changes.through} models={models} go={go} />
    </section>
  )
}

/** What changed about an entry, said once beside its kind: to the entry itself, or how far along its flow. */
export function changeNote(status: string, replaces: string | undefined, changes: EntryChanges | undefined): string {
  if (replaces) return t(' · 簽章改變', ' · re-signed')
  if (status === 'added') return t(' · 新增', ' · added')
  if (status === 'removed') return t(' · 移除', ' · removed')
  if ((changes?.direct.length ?? 0) > 0) return t(' · 直接改到', ' · changed itself')
  const through = changes?.through.length ?? 0
  return through > 0 ? t(` · 經過 ${through} 處變更`, ` · passes ${through} changes`) : ''
}
