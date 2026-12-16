// The words and marks the view's columns share: statuses, entry kinds and outside-call categories.
import type {CSSProperties} from 'react'
import {t} from '../words.js'
import type {Node} from './slice.js'

/** Inline styles with custom properties. */
export type Style = CSSProperties & Record<`--${string}`, string | number>

/** A status as a `data-change` value: none when unchanged; a re-signed member is a modified one. */
export const changeOf = (status: string) => {
  if (status === 'unchanged') return undefined
  return status === 'resigned' ? 'modified' : status
}

/** An outside call's category in words. */
export const categoryWords = (): Record<string, string> => ({
  http: 'HTTP',
  grpc: 'gRPC',
  mail: t('郵件', 'Mail'),
  package: t('套件', 'Package'),
})

const statusWords = (): Record<string, string> => ({
  added: t('新增', 'Added'),
  removed: t('移除', 'Removed'),
  modified: t('修改', 'Modified'),
  resigned: t('簽章改變', 'Re-signed'),
})

/** What an entry's note says when it reaches only shared changes. */
export const onlyShared = () => t('只走到共用變更', 'Reaches only shared changes')

/** A change's badge; none when unchanged. */
export function Badge({status}: {status: string}) {
  const word = statusWords()[status]
  return word ? (
    <span className="fs-badge" data-change-hue={changeOf(status)}>
      {word}
    </span>
  ) : null
}

const entryKinds = (): Record<string, string> => ({
  http: 'HTTP',
  grpc: 'gRPC',
  background: t('背景', 'Background'),
  ui: t('畫面', 'UI'),
})

/** An entry's kind in words. */
export const entryKind = (entry: Node) => entryKinds()[String(entry.data.entry)] ?? String(entry.data.entry)

/** What starts a UI entry (`(click) <button>`, `ngOnInit`), for its tooltip and the search. */
export const entryDetail = (entry: Node | undefined) =>
  Array.isArray(entry?.data.triggers) ? entry.data.triggers.filter(trigger => typeof trigger === 'string').join(t('、', ', ')) : undefined

/** `Type.Member` of a constant or enum value: the member is enough beside the target it is set to. */
export const shortValue = (value: string | null) => (value ? (value.split('.').pop() ?? value) : t('常數', 'constant'))

/**
 * How an item is tied to the selection: the item clicked (`picked`), the same member where the flow shows it again
 * (`same`), or an item the selection's data flows into or out of (`linked`).
 */
export type Mark = 'picked' | 'same' | 'linked'
