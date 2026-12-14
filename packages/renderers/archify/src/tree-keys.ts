// Moving through the structure tree by keyboard, as a tree widget does: the tree is one tab stop, ↑ and ↓ step between
// the rows shown, ← closes a row or goes to the row holding it, → opens a row or goes into it, Home and End go to the
// first and last row, and Enter or Space chooses the row, as a click on its name does.
import type {KeyboardEvent} from 'react'

/** What a key does from the row with focus. */
type TreeMove = 'previous' | 'next' | 'first' | 'last' | 'close' | 'open' | 'choose'

const moves: Readonly<Partial<Record<string, TreeMove>>> = {
  ArrowUp: 'previous',
  ArrowDown: 'next',
  Home: 'first',
  End: 'last',
  ArrowLeft: 'close',
  ArrowRight: 'open',
  Enter: 'choose',
  ' ': 'choose',
}

const itemSelector = '[role="treeitem"]'

/** A row's own control: its toggle or its name, not those of the rows it holds. */
const control = (item: HTMLElement, name: 'toggle' | 'name') => item.querySelector<HTMLElement>(`:scope > .ad-tree-row > .ad-tree-${name}`)

/** Closes an open row, else goes to the row holding it. */
function close(item: HTMLElement): HTMLElement | null {
  if (item.getAttribute('aria-expanded') === 'true') {
    control(item, 'toggle')?.click()
    return null
  }
  return item.parentElement?.closest<HTMLElement>(itemSelector) ?? null
}

/** Opens a closed row, else goes to the first row it holds. */
function open(item: HTMLElement): HTMLElement | null {
  const expanded = item.getAttribute('aria-expanded')
  if (expanded === 'false') control(item, 'toggle')?.click()
  if (expanded !== 'true') return null
  return item.querySelector<HTMLElement>(`:scope > [role="group"] > ${itemSelector}`)
}

/** The row a move lands on among the rows shown, in their order, or none when it lands nowhere new. */
function target(move: TreeMove, item: HTMLElement, items: readonly HTMLElement[]): HTMLElement | null {
  const at = items.indexOf(item)
  if (move === 'previous') return items[at - 1] ?? null
  if (move === 'next') return items[at + 1] ?? null
  if (move === 'first') return items[0] ?? null
  if (move === 'last') return items.at(-1) ?? null
  if (move === 'close') return close(item)
  if (move === 'open') return open(item)
  control(item, 'name')?.click()
  return null
}

/** Handles a key on the tree: moves focus between its rows, opens and closes them, or chooses one. */
export function onTreeKey(event: KeyboardEvent<HTMLElement>): void {
  const move = moves[event.key]
  const item = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(itemSelector) : null
  // Alt or ⌘ with the arrows step back and forward through the places visited; the tree leaves them alone.
  if (!move || !item || event.altKey || event.metaKey || event.ctrlKey) return
  event.preventDefault()
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(itemSelector)]
  target(move, item, items)?.focus()
}
