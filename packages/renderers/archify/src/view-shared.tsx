// What the view's lists and diagrams share: names of things, the entry row, the notes beside a diagram, and the cards
// a diagram draws for the types and tables.
import {changeWords} from './detail-words.js'
import {placeOf as placeIn, type Type} from './model.js'
import {Name} from './name.js'
import {shownDetail, type Entry} from './sequence.js'
import {nounCount, t} from './words.js'

export const entryWords = (): Record<Entry['kind'], string> => ({
  http: 'HTTP',
  grpc: 'gRPC',
  background: t('背景', 'Background'),
  ui: t('畫面', 'UI'),
})

/** How many of a type's members changed, or the type's own change. */
export function changeNote(type: Type): string | undefined {
  if (type.status === 'added' || type.status === 'removed') return changeWords()[type.status]
  const count = type.members.filter(member => member.status !== 'unchanged').length
  return count ? t(`${count} 個成員有變更`, `${nounCount(count, 'member', 'members')} changed`) : undefined
}

/** Where a type is: the last part of its project or file. */
export function typePlace(type: Type): string | undefined {
  return placeIn(type.data)?.split('/').findLast(Boolean)
}

/** A thing's change, as a list item shows it: its own, else modified when something in it changed. */
export function itemChange(comparing: boolean, item: {changed: boolean; status: string}): string | undefined {
  if (!comparing || !item.changed) return undefined
  return item.status === 'unchanged' ? 'modified' : item.status
}

/** An entry in a list, choosing it. */
export function EntryRow({entry, chosen, onChoose}: {entry: Entry; chosen: boolean; onChoose: (id: string) => void}) {
  return (
    <li>
      <button
        type="button"
        className="ad-type"
        aria-pressed={chosen}
        data-change={entry.changed ? 'modified' : undefined}
        onClick={() => onChoose(entry.id)}
      >
        <span className="ad-type-name" title={`${entry.ownerLabel}.${entry.label}`}>
          <Name text={`${entry.ownerLabel}.${entry.label}`} />
        </span>
        <span className="ad-type-place" title={entry.detail}>
          {[entryWords()[entry.kind], shownDetail(entry)].filter(Boolean).join(' · ')}
        </span>
      </button>
    </li>
  )
}

/** Notes beside a diagram's controls, what it left out or folded, as one short line. */
export function Notes({texts}: {texts: readonly string[]}) {
  const said = texts.filter(Boolean)
  if (!said.length) return null
  return (
    <span className="ad-note" title={said.join('\n')}>
      {said.join(' · ')}
    </span>
  )
}

/** A type's or table's whole name and where it is, floated over a diagram's card. */
export type NameOf = (card: string) => {name: string; detail?: string | undefined} | undefined

/** How a diagram's cards, each standing for a type or a table, are picked and named. */
export interface Cards {
  /** The card a diagram draws for the picked type or table. */
  select: (cards: ReadonlyMap<string, string>) => string | undefined
  /** The card a diagram draws for the type the reader is looking for (`ViewState.marked`). */
  mark: (cards: ReadonlyMap<string, string>) => string | undefined
  /** Picks the type or table a card stands for. */
  pick: (cards: ReadonlyMap<string, string>) => (card: string | null) => void
  names: (cards: ReadonlyMap<string, string>) => NameOf
  /** A type's or table's name and where it is. */
  nameOf: (id: string | undefined) => {name: string; detail?: string | undefined} | undefined
}

/** The card a diagram draws for `subject`, by the subject each card stands for. */
export function cardIn(cards: ReadonlyMap<string, string>, subject: string | null): string | undefined {
  if (!subject) return undefined
  for (const [card, of] of cards) if (of === subject) return card
  return undefined
}

/** What every diagram's pane is given: whether it compares, and how its cards are picked and named. */
export interface PaneCommon {
  comparing: boolean
  cards: Cards
}
