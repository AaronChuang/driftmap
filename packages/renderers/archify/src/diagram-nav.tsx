import type {KeyboardEvent} from 'react'
import type {Count} from './scope.js'
import type {Tab} from './view-state.js'
import {t} from './words.js'

/** The diagrams the tabs offer, in their order, with what each shows. */
export const diagrams: readonly {tab: Tab; label: string; detail: string}[] = [
  {
    tab: 'summary',
    get label() {
      return t('變更摘要', 'Change summary')
    },
    get detail() {
      return t('各層改了多少、哪些入口受影響', 'What changed at each layer, and the entries it reaches')
    },
  },
  {
    tab: 'architecture',
    get label() {
      return t('架構圖', 'Architecture')
    },
    get detail() {
      return t('專案、命名空間、型別', 'Projects, namespaces, types')
    },
  },
  {
    tab: 'class',
    get label() {
      return t('類別圖', 'Class')
    },
    get detail() {
      return t('一個型別與它的關係', 'A type and its relationships')
    },
  },
  {
    tab: 'erd',
    label: 'ERD',
    get detail() {
      return t('資料表、欄位與關聯', 'Tables, columns and relations')
    },
  },
  {
    tab: 'sequence',
    get label() {
      return t('循序圖', 'Sequence')
    },
    get detail() {
      return t('從入口到資料庫的呼叫', 'Calls from an entry to the database')
    },
  },
  {
    tab: 'dataflow',
    get label() {
      return t('資料流', 'Data flow')
    },
    get detail() {
      return t('入口的資料寫到哪些欄位', 'Which columns an entry writes')
    },
  },
  {
    tab: 'slices',
    get label() {
      return t('功能切片', 'Feature slices')
    },
    get detail() {
      return t('從入口經過呼叫與資料，到變更寫入的欄位', 'From an entry through calls and data to the columns a change writes')
    },
  },
  {
    tab: 'analysis',
    get label() {
      return t('分析', 'Analysis')
    },
    get detail() {
      return t('循環依賴、方法與型別的大小、耦合', 'Dependency cycles, the size and coupling of methods and types')
    },
  },
]

/** The three views of one entry, grouped in the tabs under the entries' count. */
const entryViews: ReadonlySet<Tab> = new Set(['sequence', 'dataflow', 'slices'])

interface Shown {
  tab: Tab
  label: string
  detail: string
}

/** A tab, with its count and, in a comparison, how many of them changed; an entry view's count is its group's. */
function TabButton({
  each,
  selected,
  count,
  empty,
  setTab,
}: {
  each: Shown
  selected: boolean
  count: Count | undefined
  /** Whether the scope holds nothing for it to draw: it stays a tab, dimmed. */
  empty: boolean
  setTab: (tab: Tab) => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      // One tab stop, the tab shown; the arrows move between the tabs (onTabKey).
      tabIndex={selected ? 0 : -1}
      data-tab={each.tab}
      data-empty={empty ? '' : undefined}
      title={empty ? `${each.detail}\n${t('這個範圍沒有可畫的內容', 'Nothing in this scope to draw')}` : each.detail}
      // Its name says what its numbers count, which the numbers alone don't.
      aria-label={tabName(each.label, each.tab, count)}
      onClick={() => setTab(each.tab)}
    >
      <span className="ad-nav-label">{each.label}</span>
      <Counted count={count} tab={each.tab} />
    </button>
  )
}

/** What each tab's count counts, said on hover so a bare number is never a riddle. */
const countWords = (): Partial<Record<Tab, (n: number) => string>> => ({
  architecture: n => t(`這個範圍裡的 ${n} 個專案、命名空間或型別`, `${n} projects, namespaces or types in this scope`),
  class: n => t(`${n} 個型別`, `${n} types`),
  erd: n => t(`${n} 張資料表`, `${n} tables`),
  sequence: n => t(`${n} 個入口`, `${n} entries`),
  analysis: n => t(`${n} 個循環依賴`, `${n} dependency cycles`),
})

/** A tab's name with what its count counts and how many changed, in words. */
function tabName(label: string, tab: Tab, count: Count | undefined): string {
  if (!count) return label
  const counted = countWords()[tab]?.(count.total) ?? String(count.total)
  return count.changed > 0
    ? t(`${label}，${counted}，${count.changed} 個有變更`, `${label}, ${counted}, ${count.changed} changed`)
    : t(`${label}，${counted}`, `${label}, ${counted}`)
}

function Counted({count, tab}: {count: Count | undefined; tab: Tab}) {
  if (!count) return null
  return (
    <>
      <span className="ad-nav-count" title={countWords()[tab]?.(count.total)}>
        {count.total}
      </span>
      {count.changed > 0 ? (
        <span className="ad-nav-changed" data-change-hue="modified" title={t(`${count.changed} 個有變更`, `${count.changed} changed`)}>
          ∼{count.changed}
        </span>
      ) : null}
    </>
  )
}

/** The tab ← → Home End go to from `tab` among `tabs`, staying at the ends; none for another key. */
function nextTab(tabs: readonly string[], tab: string, key: string): string | undefined {
  const at = tabs.indexOf(tab)
  if (key === 'ArrowRight') return tabs[Math.min(at + 1, tabs.length - 1)]
  if (key === 'ArrowLeft') return tabs[Math.max(at - 1, 0)]
  if (key === 'Home') return tabs[0]
  return key === 'End' ? tabs.at(-1) : undefined
}

/** Moves between the tabs as a tab list does: the arrows, Home and End show the tab they land on and focus it. */
function onTabKey(event: KeyboardEvent<HTMLDivElement>, setTab: (tab: Tab) => void) {
  const here = event.target instanceof HTMLElement ? event.target.dataset.tab : undefined
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const next =
    here === undefined
      ? undefined
      : nextTab(
          buttons.map(each => each.dataset.tab ?? ''),
          here,
          event.key,
        )
  const tab = diagrams.find(each => each.tab === next)?.tab
  if (tab === undefined || event.altKey || event.metaKey || event.ctrlKey) return
  event.preventDefault()
  setTab(tab)
  buttons.find(each => each.dataset.tab === tab)?.focus()
}

/** The tabs between diagrams, each with how many of what it lists the scope holds and, in a comparison, changed. */
export function DiagramNav({
  tab,
  setTab,
  counts,
  comparing,
  database,
}: {
  tab: Tab
  setTab: (tab: Tab) => void
  counts: Partial<Record<Tab, Count>>
  /** Whether two versions are compared; the summary is offered only then. */
  comparing: boolean
  /** Whether the model has tables, which the ERD and data flows need. */
  database: boolean
}) {
  const shown = diagrams.filter(
    each => (database || (each.tab !== 'erd' && each.tab !== 'dataflow')) && (comparing || each.tab !== 'summary'),
  )
  const views = shown.filter(each => entryViews.has(each.tab))
  const before = shown.filter(each => !entryViews.has(each.tab) && shown.indexOf(each) < shown.indexOf(views[0] ?? each))
  const after = shown.filter(each => !entryViews.has(each.tab) && !before.includes(each))
  // A cycle count of none is a finding, not an empty tab.
  const emptyOf = (each: Shown) => each.tab !== 'analysis' && counts[entryViews.has(each.tab) ? 'sequence' : each.tab]?.total === 0
  const button = (each: Shown, count: Count | undefined) => (
    <TabButton key={each.tab} each={each} selected={tab === each.tab} count={count} empty={emptyOf(each)} setTab={setTab} />
  )
  return (
    <div
      className="ad-nav"
      role="tablist"
      aria-label={t('圖', 'Diagrams')}
      // The tabs are the tab stops; the list itself only takes the keys they send.
      tabIndex={-1}
      onKeyDown={event => onTabKey(event, setTab)}
    >
      {before.map(each => button(each, counts[each.tab]))}
      {views.length ? (
        // The entry views share one list of entries, whose count stands over them once.
        <div className="ad-nav-group">
          <span className="ad-nav-group-label">
            {t('入口', 'Entries')} <Counted count={counts.sequence} tab="sequence" />
          </span>
          <div className="ad-nav-group-tabs">{views.map(each => button(each, undefined))}</div>
        </div>
      ) : null}
      {after.map(each => button(each, counts[each.tab]))}
    </div>
  )
}
