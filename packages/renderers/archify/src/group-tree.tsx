// A list of many items as a tree of folding groups (entries by kind and owner, types by project and namespace, tables
// by their ORM context): each group with how many it holds and, in a comparison, how many changed; folded but for the
// way to the item chosen, or all open while a search narrows the list. One tab stop, its rows moved through as a tree's
// (tree-keys.ts): ↑ ↓ step, ← → close and open, Enter chooses.
import {useId, useState, type FocusEvent, type ReactNode} from 'react'
import {onTreeKey} from './tree-keys.js'
import {t} from './words.js'

/** A group of items, or of groups holding them. */
export interface TreeGroup<T> {
  /** The group's key, unique among all the groups of the tree. */
  path: string
  label: string
  /** The items it holds directly; a group of groups holds none. */
  items: readonly T[]
  groups: readonly TreeGroup<T>[]
  /** Every item it holds, however deep, for its counts and for whether it holds the one chosen. */
  all: readonly T[]
}

/** How the tree reads and shows its items. */
export interface TreeItems<T> {
  key: (item: T) => string
  changed: (item: T) => boolean
  /** An item's row: its name and what is said under it. */
  row: (item: T) => ReactNode
  title: (item: T) => string
  choose: (item: T) => void
  /** How many items a group holds, in words, for its count's title. */
  count: (n: number) => string
}

interface Context<T> {
  items: TreeItems<T>
  comparing: boolean
  chosen: string | null
  /** An item whose way shows open without choosing it (the first a reviewer reads). */
  reveal: string | null
  allOpen: boolean
  /** The groups the reader opened or closed, which stay so whatever is chosen. */
  toggled: ReadonlyMap<string, boolean>
  toggle: (path: string, open: boolean) => void
  active: string | null
  setActive: (path: string) => void
  /** The row that is the tab stop while no row was focused and no item is chosen here: the first group's. */
  first: string | null
}

/**
 * Whether a group shows open: as the reader last left it, else when it is on the way to the item chosen or a search
 * narrows the list. A group the reader opened stays open when an item in it is chosen.
 */
const isOpen = <T,>(context: Context<T>, group: TreeGroup<T>) =>
  context.toggled.get(group.path) ??
  (context.allOpen || group.all.some(item => [context.chosen, context.reveal].includes(context.items.key(item))))

/**
 * Whether a row is the tab stop: the row focus was last on, else the item chosen's, else (nothing chosen in the tree,
 * as on the change summary) the first group's, so Tab always reaches the tree.
 */
const tabStop = <T,>(context: Context<T>, path: string, current: boolean) =>
  context.active === null ? current || context.first === path : context.active === path

/** Makes a row the tab stop when focus lands on it or on a control in it, not on a row it holds. */
const focusing = (path: string, setActive: (path: string) => void) => (event: FocusEvent<HTMLDivElement>) => {
  if (event.target instanceof Element && event.target.closest('[role="treeitem"]') === event.currentTarget) setActive(path)
}

/** How many of a group's items changed, beside its count in a comparison. */
function Changed({id, count}: {id: string; count: number}) {
  if (!count) return null
  const words = t(`${count} 個有變更`, `${count} changed`)
  return (
    <span id={id} className="ad-tree-changed" data-change-hue="modified" title={words} aria-label={words}>
      ∼{count}
    </span>
  )
}

function Item<T>({item, parent, level, context}: {item: T; parent: string; level: number; context: Context<T>}) {
  const id = useId()
  const key = context.items.key(item)
  const path = `${parent}>${key}`
  const current = key === context.chosen
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-selected={current}
      aria-labelledby={`${id}-name`}
      tabIndex={tabStop(context, path, current) ? 0 : -1}
      onFocus={focusing(path, context.setActive)}
    >
      <div className="ad-tree-row ad-group-leaf" data-level={level} data-current={current ? '' : undefined}>
        <span className="ad-tree-toggle" aria-hidden="true" />
        <button
          type="button"
          id={`${id}-name`}
          className="ad-tree-name"
          tabIndex={-1}
          aria-current={current ? 'true' : undefined}
          title={context.items.title(item)}
          onClick={() => context.items.choose(item)}
        >
          {context.items.row(item)}
        </button>
      </div>
    </div>
  )
}

function Group<T>({group, level, context}: {group: TreeGroup<T>; level: number; context: Context<T>}) {
  const id = useId()
  const open = isOpen(context, group)
  const changed = context.comparing ? group.all.filter(context.items.changed).length : 0
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-selected={false}
      aria-expanded={open}
      aria-labelledby={changed ? `${id}-name ${id}-changed` : `${id}-name`}
      tabIndex={tabStop(context, group.path, false) ? 0 : -1}
      onFocus={focusing(group.path, context.setActive)}
    >
      <div className="ad-tree-row" data-level={level}>
        <button type="button" className="ad-tree-toggle" tabIndex={-1} aria-hidden="true" onClick={() => context.toggle(group.path, !open)}>
          {open ? '▾' : '▸'}
        </button>
        <button
          type="button"
          id={`${id}-name`}
          className="ad-tree-name"
          tabIndex={-1}
          title={group.label}
          onClick={() => context.toggle(group.path, !open)}
        >
          {group.label}
        </button>
        {/* Every item in it changed (as in a list of the changed ones): the count is said once, as the change's. */}
        {changed === group.all.length ? null : (
          <span className="ad-tree-count" title={context.items.count(group.all.length)}>
            {group.all.length}
          </span>
        )}
        <Changed id={`${id}-changed`} count={changed} />
      </div>
      {open ? (
        <div role="group">
          {group.groups.map(each => (
            <Group key={each.path} group={each} level={level + 1} context={context} />
          ))}
          {group.items.map(item => (
            <Item key={context.items.key(item)} item={item} parent={group.path} level={level + 1} context={context} />
          ))}
        </div>
      ) : null}
    </div>
  )
}

interface Props<T> {
  groups: readonly TreeGroup<T>[]
  items: TreeItems<T>
  chosen: string | null
  comparing: boolean
  /** Whether a search narrows the list, which opens every group. */
  searching: boolean
  label: string
  /** An item whose way shows open without choosing it. */
  reveal?: string | null | undefined
}

export function GroupTree<T>({groups, items, chosen, comparing, searching, label, reveal = null}: Props<T>) {
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [active, setActive] = useState<string | null>(null)
  // Choosing another item keeps open the groups the reader was in, and opens the way to the new one (from ⌘K or a
  // link too), whatever the reader had closed on it: the list never folds away under the reader's hand.
  const [chosenFor, setChosenFor] = useState(chosen)
  if (chosenFor !== chosen) {
    setChosenFor(chosen)
    const ways = [...groupsHolding(groups, chosenFor, items.key), ...groupsHolding(groups, chosen, items.key)]
    if (ways.some(path => toggled.get(path) !== true)) setToggled(new Map([...toggled, ...ways.map(path => [path, true] as const)]))
  }
  const context: Context<T> = {
    items,
    comparing,
    chosen,
    reveal,
    allOpen: searching,
    toggled,
    // A group closing over the tab stop takes it, so the stop never hides inside a closed group.
    toggle: (path, open) => {
      setToggled(current => new Map(current).set(path, open))
      if (!open && active?.startsWith(`${path}>`)) setActive(path)
    },
    active,
    setActive,
    first: chosen !== null && groupsHolding(groups, chosen, items.key).length ? null : (groups[0]?.path ?? null),
  }
  return (
    <div className="ad-entries ad-group-tree" role="tree" aria-label={label} tabIndex={-1} onKeyDown={onTreeKey}>
      {groups.map(group => (
        <Group key={group.path} group={group} level={1} context={context} />
      ))}
    </div>
  )
}

/** The paths of the groups holding the item keyed `key`, outermost first. */
function groupsHolding<T>(groups: readonly TreeGroup<T>[], key: string | null, keyOf: (item: T) => string): string[] {
  for (const group of groups) {
    if (!group.all.some(item => keyOf(item) === key)) continue
    return [group.path, ...groupsHolding(group.groups, key, keyOf)]
  }
  return []
}

/** Items grouped by a key in the order the keys' labels sort, each group by `group`'s path prefix. */
export function groupBy<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  labelOf: (key: string, first: T) => string,
  prefix: string,
  inner: (items: readonly T[], path: string) => Pick<TreeGroup<T>, 'items' | 'groups'>,
  /** How groups order, as their first items do; by their labels when none is given. */
  order?: (a: T, b: T) => number,
): TreeGroup<T>[] {
  const keys = [...new Set(items.map(keyOf))]
  return keys
    .map(key => {
      const mine = items.filter(item => keyOf(item) === key)
      const path = `${prefix}${key}`
      const label = mine[0] === undefined ? key : labelOf(key, mine[0])
      return {path, label, all: mine, ...inner(mine, path)}
    })
    .toSorted((a, b) => groupOrder(a, b, order))
}

/** Groups by their first items in `order`, then by their labels. */
function groupOrder<T>(a: TreeGroup<T>, b: TreeGroup<T>, order: ((a: T, b: T) => number) | undefined): number {
  const [first] = a.all
  const [other] = b.all
  const byItems = order && first !== undefined && other !== undefined ? order(first, other) : 0
  return byItems || a.label.localeCompare(b.label)
}
