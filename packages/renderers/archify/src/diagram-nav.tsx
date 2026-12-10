import type {Tab} from './view-state.js'
import {noChanges} from './view-shared.js'
import {t} from './words.js'

/** The diagrams the side navigation offers, in its order, with what each shows. */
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
]

/** The side navigation between diagrams; in a comparison each says how much of it changed. */
export function DiagramNav({
  tab,
  setTab,
  changes,
  database,
}: {
  tab: Tab
  setTab: (tab: Tab) => void
  /** In a comparison, how much of each diagram changed; the summary is offered only then. */
  changes: Partial<Record<Tab, string>> | undefined
  /** Whether the model has tables, which the ERD and data flows need. */
  database: boolean
}) {
  return (
    <div className="ad-nav" role="tablist" aria-label={t('圖', 'Diagrams')} aria-orientation="vertical">
      {diagrams
        .filter(each => (database || (each.tab !== 'erd' && each.tab !== 'dataflow')) && (changes !== undefined || each.tab !== 'summary'))
        .map(each => (
          <button key={each.tab} type="button" role="tab" aria-selected={tab === each.tab} onClick={() => setTab(each.tab)}>
            <span className="ad-nav-label">{each.label}</span>
            {changes?.[each.tab] ? (
              <span
                className="ad-nav-count"
                data-none={changes[each.tab] === noChanges() ? '' : undefined}
                data-change-hue={changes[each.tab] === noChanges() ? undefined : 'modified'}
              >
                {changes[each.tab]}
              </span>
            ) : null}
            <span className="ad-nav-detail">{each.detail}</span>
          </button>
        ))}
    </div>
  )
}
