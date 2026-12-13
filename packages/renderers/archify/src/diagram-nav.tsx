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
    tab: 'sequence',
    get label() {
      return t('循序圖', 'Sequence')
    },
    get detail() {
      return t('從入口到資料庫的呼叫', 'Calls from an entry to the database')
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
  return (
    <div className="ad-nav" role="tablist" aria-label={t('圖', 'Diagrams')}>
      {diagrams
        .filter(each => (database || (each.tab !== 'erd' && each.tab !== 'dataflow')) && (comparing || each.tab !== 'summary'))
        .map(each => {
          const count = counts[each.tab]
          return (
            <button
              key={each.tab}
              type="button"
              role="tab"
              aria-selected={tab === each.tab}
              title={each.detail}
              onClick={() => setTab(each.tab)}
            >
              <span className="ad-nav-label">{each.label}</span>
              {count ? <span className="ad-nav-count">{count.total}</span> : null}
              {count && count.changed > 0 ? (
                <span
                  className="ad-nav-changed"
                  data-change-hue="modified"
                  title={t(`${count.changed} 個有變更`, `${count.changed} changed`)}
                >
                  ~{count.changed}
                </span>
              ) : null}
            </button>
          )
        })}
    </div>
  )
}
