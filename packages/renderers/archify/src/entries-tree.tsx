// The one list of entries the sequence diagram, the data flow and the feature slices share: by kind, then by the type
// they belong to, each with how many it holds (and in a comparison how many changed), folded but for the way to the
// entry chosen, or all open while a search narrows them. One tab stop, its rows moved through as a tree's (tree-keys.ts).
import type {ReactNode} from 'react'
import {byImpact, type Impact} from './entry-changes.js'
import {groupBy, GroupTree, type TreeGroup, type TreeItems} from './group-tree.js'
import {ListHeading} from './list-heading.js'
import {Name} from './name.js'
import {shownDetail, type Entry, type EntryKind} from './sequence.js'
import {filtering, type Change, type ViewState} from './view-state.js'
import {nounCount, t} from './words.js'

/** The kinds in the list's order, under the words the change summary groups them by. */
const kinds = (): {kind: EntryKind; label: string}[] => [
  {kind: 'http', label: t('Web API', 'Web APIs')},
  {kind: 'grpc', label: t('gRPC', 'gRPC methods')},
  {kind: 'background', label: t('背景工作', 'Background work')},
  {kind: 'ui', label: t('畫面事件', 'UI events')},
]

/**
 * The entries by kind, in the kinds' order, then by owner. In a review (with `impacts`) the owners and their entries
 * keep the order they come in, the riskiest first; otherwise each in the order its names sort.
 */
function groupsOf(entries: readonly Entry[], review: boolean, impact: (a: Entry, b: Entry) => number): TreeGroup<Entry>[] {
  return kinds().flatMap(({kind, label}) => {
    const ofKind = entries.filter(entry => entry.kind === kind)
    if (!ofKind.length) return []
    const owners = groupBy(
      ofKind,
      entry => entry.owner,
      (owner, first) => first.ownerLabel || owner,
      `${kind}>`,
      mine => ({items: review ? mine : mine.toSorted((a, b) => a.label.localeCompare(b.label)), groups: []}),
      review ? impact : undefined,
    )
    return [{path: kind, label, items: [], groups: owners, all: ofKind}]
  })
}

/** What a comparison did to an entry, in words before its route: to the entry itself, or how far its flow is touched. */
function changeWords(entry: Entry, impact: Impact | undefined): {text: string; change: string} | undefined {
  if (entry.replaces) return {text: t('簽章改變', 'Re-signed'), change: 'modified'}
  if (entry.status === 'added') return {text: t('新增', 'Added'), change: 'added'}
  if (entry.status === 'removed') return {text: t('移除', 'Removed'), change: 'removed'}
  if (impact?.direct === true) return {text: t('直接改到', 'Changed itself'), change: 'modified'}
  const through = impact?.through ?? 0
  return through > 0 ? {text: t(`經過 ${through} 處變更`, `Passes ${through} changes`), change: 'modified'} : undefined
}

/** An entry's route or trigger, after what a comparison did to it, so two of one name tell apart. */
function EntryRoute({entry, impact}: {entry: Entry; impact: Impact | undefined}) {
  const words = changeWords(entry, impact)
  const text = [words?.text, shownDetail(entry)].filter(Boolean).join(' · ')
  if (!text) return null
  return (
    <span className="ad-entry-route" data-change={words?.change}>
      {text}
    </span>
  )
}

interface Props {
  /** The entries the list holds, narrowed by its filters (in a review, the riskiest first). */
  entries: readonly Entry[]
  /** In a comparison, each changed entry's place in a review. */
  impacts: ReadonlyMap<string, Impact>
  chosen: string | null
  comparing: boolean
  choose: (id: string) => void
  /** Whether a search narrows the list, which opens every group. */
  searching: boolean
  /** An entry whose way shows open without choosing it. */
  reveal?: string | null | undefined
  /** The entries whose flow calls nothing beyond their own type, dimmed with a tag: their sequence diagram is empty. */
  quiet?: ReadonlySet<string> | undefined
}

export function EntryTree({entries, impacts, chosen, comparing, choose, searching, reveal, quiet}: Props) {
  const items: TreeItems<Entry> = {
    key: entry => entry.id,
    changed: entry => entry.changed,
    row: entry => (
      <>
        <span className="ad-entry-line" data-unused={quiet?.has(entry.id) === true ? '' : undefined}>
          <Name text={entry.label} />
          {quiet?.has(entry.id) === true ? <span className="ad-entry-quiet">{t('無呼叫', 'no calls')}</span> : null}
          {comparing && entry.changed ? (
            <span className="ad-tree-changed" data-change-hue="modified" aria-label={t('有變更', 'changed')}>
              ∼
            </span>
          ) : null}
        </span>
        <EntryRoute entry={entry} impact={impacts.get(entry.id)} />
      </>
    ),
    title: entry => [`${entry.ownerLabel}.${entry.label}`, entry.detail].filter(Boolean).join('\n'),
    choose: entry => choose(entry.id),
    count: n => t(`${n} 個入口`, nounCount(n, 'entry', 'entries')),
  }
  return (
    <GroupTree
      groups={groupsOf(entries, comparing, byImpact(impacts))}
      items={items}
      chosen={chosen}
      comparing={comparing}
      searching={searching}
      reveal={reveal}
      label={t('入口', 'Entries')}
    />
  )
}

/** The entry list's frame: its heading (changed or all, the search, the table filter), the method started from, the tree. */
export function EntryNav({
  entries,
  scoped,
  changed,
  chosen,
  comparing,
  state,
  go,
  choose,
  filter,
  impacts,
  direct,
  startedFrom,
  none,
  quiet,
}: {
  entries: readonly Entry[]
  /** How many entries the scope holds before the list's filters. */
  scoped: number
  changed: number
  chosen: string | null
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
  choose: (id: string) => void
  filter: ReactNode
  impacts: ReadonlyMap<string, Impact>
  /** How many entries a change touched directly, which the list can narrow to. */
  direct: number
  /** The method the flow was started from instead of an entry, shown above the entries. */
  startedFrom: ReactNode
  /** What the list says when it lists nothing. */
  none: string
  /** The entries whose flow calls nothing beyond their own type. */
  quiet?: ReadonlySet<string> | undefined
}) {
  return (
    <nav className="ad-types ad-entry-nav" aria-label={t('入口', 'Entries')}>
      <ListHeading
        comparing={comparing}
        changed={changed}
        total={scoped}
        title={t('入口', 'Entries')}
        noun={t('入口', 'entries')}
        scope={state.entries.scope}
        setScope={scope => go(filtering('entries', {scope}))}
        query={state.entries.query}
        setQuery={query => go(filtering('entries', {query}))}
      >
        {filter}
        {comparing && direct > 0 ? (
          <button
            type="button"
            className="ad-unused-filter"
            aria-pressed={state.entriesDirect}
            onClick={() => go(current => ({entriesDirect: !current.entriesDirect}))}
          >
            {t(`只看直接改到的（${direct}）`, `Only those changed directly (${direct})`)}
          </button>
        ) : null}
      </ListHeading>
      {startedFrom}
      {entries.length ? (
        <EntryTree
          entries={entries}
          impacts={impacts}
          chosen={chosen}
          comparing={comparing}
          choose={choose}
          searching={state.entries.query.trim() !== ''}
          quiet={quiet}
        />
      ) : (
        <p className="ad-none">{none}</p>
      )}
    </nav>
  )
}
