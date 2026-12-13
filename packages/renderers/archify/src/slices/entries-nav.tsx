import type {ListItem} from './entry-list.js'
import {onlyShared} from './labels.js'
import {Name} from '../name.js'
import {t} from '../words.js'

/** The entries column: the scope switch in a comparison, the search and the list. */
export function EntriesNav({
  comparing,
  scope,
  affected,
  total,
  query,
  items,
  item,
  empty,
  onScope,
  onQuery,
  onChoose,
  onHide,
}: {
  comparing: boolean
  scope: 'affected' | 'all'
  /** How many affected entries there are, and how many entries in all. */
  affected: number
  total: number
  query: string
  items: readonly ListItem[]
  /** The item shown. */
  item: ListItem | undefined
  empty: string
  onScope: (scope: 'affected' | 'all') => void
  onQuery: (query: string) => void
  onChoose: (key: string) => void
  /** Folds the column to a sliver. */
  onHide: () => void
}) {
  return (
    <nav className="fs-entries" aria-label={t('入口', 'Entries')}>
      <div className="fs-heading">
        <button
          type="button"
          className="fs-entries-hide"
          title={t('收起入口清單', 'Hide the entries')}
          aria-label={t('收起入口清單', 'Hide the entries')}
          onClick={onHide}
        >
          «
        </button>
        {comparing ? (
          <div className="fs-scope" role="group" aria-label={t('列出哪些入口', 'Which entries to list')}>
            <button type="button" aria-pressed={scope === 'affected'} onClick={() => onScope('affected')}>
              {t('受影響', 'Affected')} ({affected})
            </button>
            <button type="button" aria-pressed={scope === 'all'} onClick={() => onScope('all')}>
              {t('全部', 'All')} ({total})
            </button>
          </div>
        ) : (
          <p>
            {t('入口', 'Entries')} ({total})
          </p>
        )}
        <input
          className="fs-search"
          type="search"
          placeholder={t('搜尋入口', 'Search entries')}
          value={query}
          onChange={event => onQuery(event.target.value)}
        />
      </div>
      {items.length ? (
        <ul>
          {items.map(each => (
            <li key={each.key}>
              <button
                type="button"
                className="fs-entry"
                aria-pressed={each === item}
                title={each.detail}
                onClick={() => onChoose(each.key)}
              >
                <span className="fs-entry-kind">{each.kind}</span>
                <span className="fs-entry-name">
                  <Name text={each.label} />
                  {each.detail === onlyShared() ? <span className="fs-entry-note">{onlyShared()}</span> : null}
                </span>
                {comparing && each.count !== undefined && each.count > 0 ? <span className="fs-entry-count">{each.count}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fs-none">{query ? t('沒有符合的入口。', 'No entries match.') : empty}</p>
      )}
    </nav>
  )
}
