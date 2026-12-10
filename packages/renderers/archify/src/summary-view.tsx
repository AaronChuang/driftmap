import {useState, type ReactNode} from 'react'
import {summaryFirstShown} from './constants.js'
import type {Entry} from './sequence.js'
import {anyChange, type ChangeSummary, type Tally, type Touched} from './summary.js'
import {Name} from './name.js'
import {t} from './words.js'

/** Where the summary's cards and entries lead. */
export interface SummaryLinks {
  architecture: () => void
  class: () => void
  erd: () => void
  entry: (id: string) => void
}

const firstShown = summaryFirstShown

const kinds = (): {kind: Entry['kind']; label: string}[] => [
  {kind: 'http', label: t('Web API', 'Web APIs')},
  {kind: 'background', label: t('背景工作', 'Background work')},
  {kind: 'ui', label: t('畫面事件', 'UI events')},
]

/** One layer's count: how many changed, how, and out of how many; a click opens the diagram that shows them. */
function LayerCard({label, counts, where, onOpen}: {label: string; counts: Tally | Touched; where: string; onOpen: () => void}) {
  const changed = 'changed' in counts ? counts.changed : counts.added + counts.modified + counts.removed
  return (
    <button type="button" className="ad-summary-card" onClick={onOpen} data-none={changed ? undefined : ''}>
      <span className="ad-summary-label">{label}</span>
      <span className="ad-summary-count">{changed}</span>
      {'added' in counts && changed ? (
        <span className="ad-summary-split">
          {counts.added ? <span data-change-hue="added">{t(`新增 ${counts.added}`, `${counts.added} added`)}</span> : null}
          {counts.modified ? <span data-change-hue="modified">{t(`修改 ${counts.modified}`, `${counts.modified} modified`)}</span> : null}
          {counts.removed ? <span data-change-hue="removed">{t(`移除 ${counts.removed}`, `${counts.removed} removed`)}</span> : null}
        </span>
      ) : null}
      <span className="ad-summary-total">
        {t(`共 ${counts.total}`, `of ${counts.total}`)} · {where}
      </span>
    </button>
  )
}

/** The affected entries of one kind, the first few until the reader asks for all. */
function EntryGroup({label, list, onEntry}: {label: string; list: ChangeSummary['entries'][Entry['kind']]; onEntry: (id: string) => void}) {
  const [all, setAll] = useState(false)
  if (!list.length) return null
  const shown = all ? list : list.slice(0, firstShown)
  const statusWords: Record<string, string> = {added: t('新增', 'Added'), removed: t('移除', 'Removed')}
  return (
    <section className="ad-summary-group" aria-label={label}>
      <p className="ad-detail-sub">
        {label} ({list.length})
      </p>
      <ul>
        {shown.map(({entry, status}) => (
          <li key={entry.id}>
            <button
              type="button"
              className="ad-type"
              data-change={status === 'unchanged' ? 'modified' : status}
              onClick={() => onEntry(entry.id)}
            >
              <span className="ad-type-name" title={`${entry.ownerLabel}.${entry.label}`}>
                <Name text={`${entry.ownerLabel}.${entry.label}`} />
              </span>
              <span className="ad-type-place" title={entry.detail}>
                {[statusWords[status], entry.detail].filter(Boolean).join(' · ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > firstShown ? (
        <button type="button" className="ad-summary-more" onClick={() => setAll(!all)}>
          {all ? t('收合', 'Show fewer') : t(`顯示全部 ${list.length} 個`, `Show all ${list.length}`)}
        </button>
      ) : null}
    </section>
  )
}

/**
 * A comparison at a glance: how many projects, namespaces, types, members, tables and columns changed, each opening
 * the diagram that shows them, and the entries whose flow reaches a change, each opening its sequence diagram.
 */
export function SummaryView({summary, back, links}: {summary: ChangeSummary; back: ReactNode; links: SummaryLinks}) {
  const affected = Object.values(summary.entries).reduce((sum, list) => sum + list.length, 0)
  return (
    <div className="ad-summary">
      {back === undefined || back === null ? null : <div className="ad-summary-back">{back}</div>}
      <h2 className="ad-summary-heading">{t('變更摘要', 'Change summary')}</h2>
      {!anyChange(summary) ? (
        <p className="ad-none">{t('兩個版本的程式模型沒有差異。', 'The code model reads the same in both versions.')}</p>
      ) : (
        <>
          <div className="ad-summary-cards">
            <LayerCard
              label={t('專案', 'Projects')}
              counts={summary.projects}
              where={t('架構圖', 'Architecture')}
              onOpen={links.architecture}
            />
            <LayerCard
              label={t('命名空間', 'Namespaces')}
              counts={summary.namespaces}
              where={t('架構圖', 'Architecture')}
              onOpen={links.architecture}
            />
            <LayerCard label={t('型別', 'Types')} counts={summary.types} where={t('類別圖', 'Class')} onOpen={links.class} />
            <LayerCard label={t('成員', 'Members')} counts={summary.members} where={t('類別圖', 'Class')} onOpen={links.class} />
            {summary.tables ? <LayerCard label={t('資料表', 'Tables')} counts={summary.tables} where="ERD" onOpen={links.erd} /> : null}
            {summary.columns ? <LayerCard label={t('欄位', 'Columns')} counts={summary.columns} where="ERD" onOpen={links.erd} /> : null}
          </div>
          <h3 className="ad-summary-heading">
            {t(
              `流程碰到變更的入口：${affected} / ${summary.totalEntries}`,
              `Entries whose flow reaches a change: ${affected} of ${summary.totalEntries}`,
            )}
          </h3>
          {affected ? (
            <>
              <p className="ad-none">{t('點一個入口看它的循序圖。', 'Click an entry to see its sequence diagram.')}</p>
              <div className="ad-summary-groups">
                {kinds().map(({kind, label}) => (
                  <EntryGroup key={kind} label={label} list={summary.entries[kind]} onEntry={links.entry} />
                ))}
              </div>
            </>
          ) : (
            <p className="ad-none">{t('沒有入口的流程碰到這些變更。', "No entry's flow reaches these changes.")}</p>
          )}
        </>
      )}
    </div>
  )
}
