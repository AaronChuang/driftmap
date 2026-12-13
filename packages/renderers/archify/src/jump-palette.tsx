// ⌘K (Ctrl+K): a box to type a name in and jump to it, a type to its class diagram, an entry to its sequence diagram,
// a table to the ERD, a namespace or project to its architecture.
import {useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode} from 'react'
import {found, jumpItems, type JumpItem, type JumpKind} from './jump.js'
import type {Chrome} from './scope-bar.js'
import type {Models} from './view-models.js'
import {scoping, showingClass, showingEntry, showingTable, type Change} from './view-state.js'
import {t} from './words.js'

const kindWords: Record<JumpKind, () => string> = {
  type: () => t('型別', 'Type'),
  entry: () => t('入口', 'Entry'),
  table: () => t('資料表', 'Table'),
  namespace: () => t('命名空間', 'Namespace'),
  project: () => t('專案', 'Project'),
}

/** Where an item takes the view. */
function jumpTo(item: JumpItem): Change {
  if (item.kind === 'type') return showingClass(item.id)
  if (item.kind === 'entry') return showingEntry('sequence', item.id)
  if (item.kind === 'table') return showingTable(item.id)
  const {scope} = item
  return state => (scope ? {tab: 'architecture', ...scoping(scope)(state)} : {})
}

/** Opens the box on ⌘K or Ctrl+K, wherever the focus is. */
function useJumpKey(open: () => void) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        open()
      }
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [open])
}

/** The button in the bar that opens the box, saying its keys. */
function JumpButton({onOpen}: {onOpen: () => void}) {
  const mac = /mac/iu.test(globalThis.navigator.userAgent)
  return (
    <button
      type="button"
      className="ad-jump-open"
      onClick={onOpen}
      title={t('搜尋並跳到型別、入口、資料表', 'Find and go to a type, entry or table')}
    >
      {t('搜尋', 'Find')} <kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
    </button>
  )
}

function JumpPalette({
  models,
  comparing,
  go,
  onClose,
}: {
  models: Models
  comparing: boolean
  go: (change: Change) => void
  onClose: () => void
}) {
  const items = useMemo(() => jumpItems(models), [models])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const shown = useMemo(() => found(items, query, comparing), [items, query, comparing])
  const list = useId()
  const input = useRef<HTMLInputElement>(null)
  const listed = useRef<HTMLUListElement>(null)
  const box = useRef<HTMLElement>(null)
  // A click outside the box takes the focus out of it, which closes it; a click on a row keeps the focus in the input.
  const leave = (event: FocusEvent) => {
    if (!(event.relatedTarget instanceof Node && box.current?.contains(event.relatedTarget))) onClose()
  }
  useEffect(() => input.current?.focus(), [])
  // The active row stays in view as the arrows move it.
  useEffect(() => {
    listed.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block: 'nearest'})
  }, [active])
  const choose = (item: JumpItem | undefined) => {
    if (!item) return
    onClose()
    go(jumpTo(item))
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    else if (event.key === 'ArrowDown') setActive(index => Math.min(index + 1, shown.length - 1))
    else if (event.key === 'ArrowUp') setActive(index => Math.max(index - 1, 0))
    else if (event.key === 'Enter') choose(shown[active])
    else return
    event.preventDefault()
  }
  const empty = query.trim()
    ? t('找不到符合的名稱', 'Nothing has that name')
    : t('輸入型別、入口、資料表、命名空間或專案的名稱', 'Type the name of a type, entry, table, namespace or project')
  return (
    <div className="ad-jump-backdrop">
      <section ref={box} className="ad-jump" role="dialog" aria-modal="true" aria-label={t('搜尋並前往', 'Find and go to')}>
        <input
          ref={input}
          aria-label={t('搜尋名稱', 'Find by name')}
          aria-controls={list}
          value={query}
          placeholder={t('搜尋名稱…', 'Find by name…')}
          onChange={event => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKey}
          onBlur={leave}
        />
        <ul id={list} ref={listed} aria-label={t('結果', 'Results')}>
          {shown.map((item, index) => (
            <li key={`${item.kind}:${item.id}`}>
              <button
                type="button"
                aria-current={index === active ? 'true' : undefined}
                data-change={comparing && item.changed ? 'modified' : undefined}
                onMouseDown={event => event.preventDefault()}
                onBlur={leave}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <span className="ad-jump-kind">{kindWords[item.kind]()}</span>
                <span className="ad-jump-name">{item.label}</span>
                <span className="ad-jump-detail">{item.detail}</span>
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 ? <p className="ad-jump-empty">{empty}</p> : null}
      </section>
    </div>
  )
}

/**
 * The box and the way to it: the scope bar's end with the button that opens it before what the page puts there
 * (`chrome`), and the box while it is open.
 */
export function useJump(
  models: Models,
  comparing: boolean,
  go: (change: Change) => void,
  chrome: Chrome | undefined,
): {chrome: Chrome; palette: ReactNode} {
  const [open, setOpen] = useState(false)
  const show = useCallback(() => setOpen(true), [])
  useJumpKey(show)
  return {
    chrome: {
      start: chrome?.start,
      end: (
        <>
          <JumpButton onOpen={show} />
          {chrome?.end}
        </>
      ),
    },
    palette: open ? <JumpPalette models={models} comparing={comparing} go={go} onClose={() => setOpen(false)} /> : null,
  }
}
