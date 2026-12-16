import type {ReactNode} from 'react'
import {EntryTree} from './entries-tree.js'
import {ScreensAffected} from './screens-view.js'
import {anyChange, type ChangeSummary, type Tally, type Touched} from './summary.js'
import {t} from './words.js'

/** Where the summary's cards and entries lead. */
export interface SummaryLinks {
  architecture: () => void
  class: () => void
  erd: () => void
  entry: (id: string) => void
  analysis: () => void
}

/** What the analysis says a comparison did to the architecture: its cycles, and the dependencies between namespaces. */
export interface Structural {
  cycles: Tally
  dependencies: Tally
}

/** What a removed item is called on a card: removed, or for a cycle, resolved. */
type RemovedWord = 'removed' | 'resolved'

const removedWords = (count: number): Record<RemovedWord, string> => ({
  removed: t(`移除 ${count}`, `${count} removed`),
  resolved: t(`解除 ${count}`, `${count} resolved`),
})

/** A layer's card, with how many changed (cards of nothing changed are named together under the cards instead). */
interface Layer {
  label: string
  counts: Tally | Touched
  where: string
  onOpen: () => void
  removedWord?: RemovedWord
}

const changedIn = (counts: Tally | Touched) => ('changed' in counts ? counts.changed : counts.added + counts.modified + counts.removed)

/**
 * The layers' cards, those the change touched; the layers it left alone are named on one line under them, as the
 * analysis names the levels without a cycle, rather than each a card saying 0.
 */
function LayerCards({summary, structural, links}: {summary: ChangeSummary; structural: Structural | undefined; links: SummaryLinks}) {
  const layers: Layer[] = [
    {label: t('專案', 'Projects'), counts: summary.projects, where: t('架構圖', 'Architecture'), onOpen: links.architecture},
    {label: t('命名空間', 'Namespaces'), counts: summary.namespaces, where: t('架構圖', 'Architecture'), onOpen: links.architecture},
    {label: t('型別', 'Types'), counts: summary.types, where: t('類別圖', 'Class'), onOpen: links.class},
    {label: t('成員', 'Members'), counts: summary.members, where: t('類別圖', 'Class'), onOpen: links.class},
    ...(summary.tables ? [{label: t('資料表', 'Tables'), counts: summary.tables, where: 'ERD', onOpen: links.erd}] : []),
    ...(summary.columns ? [{label: t('欄位', 'Columns'), counts: summary.columns, where: 'ERD', onOpen: links.erd}] : []),
    ...(structural
      ? [
          {
            label: t('循環依賴', 'Dependency cycles'),
            counts: structural.cycles,
            where: t('分析', 'Analysis'),
            onOpen: links.analysis,
            removedWord: 'resolved' as const,
          },
          {
            label: t('跨命名空間相依', 'Namespace dependencies'),
            counts: structural.dependencies,
            where: t('分析', 'Analysis'),
            onOpen: links.analysis,
          },
        ]
      : []),
  ]
  const untouched = layers.filter(layer => !changedIn(layer.counts))
  return (
    <>
      <div className="ad-summary-cards">
        {layers
          .filter(layer => changedIn(layer.counts))
          .map(layer => (
            <LayerCard key={layer.label} {...layer} />
          ))}
      </div>
      {untouched.length ? (
        <p className="ad-none">
          {t(
            `沒有變化：${untouched.map(layer => layer.label).join('、')}`,
            `Unchanged: ${untouched.map(layer => layer.label.toLowerCase()).join(', ')}`,
          )}
        </p>
      ) : null}
    </>
  )
}

/** One layer's count: how many changed, how, and out of how many; a click opens the diagram that shows them. */
function LayerCard({
  label,
  counts,
  where,
  onOpen,
  removedWord = 'removed',
}: {
  label: string
  counts: Tally | Touched
  where: string
  onOpen: () => void
  removedWord?: RemovedWord
}) {
  const changed = 'changed' in counts ? counts.changed : counts.added + counts.modified + counts.removed
  return (
    <button type="button" className="ad-summary-card" onClick={onOpen} data-none={changed ? undefined : ''}>
      <span className="ad-summary-label">{label}</span>
      <span className="ad-summary-count">{changed}</span>
      {/* A layer counted by what holds a change says so in words too, as the others say how. */}
      {'changed' in counts && changed ? (
        <span className="ad-summary-split">
          {/* The count above is the number: the words say what it counts, not the number again. */}
          <span data-change-hue="modified">{t('含有變更', 'holding a change')}</span>
        </span>
      ) : null}
      {'added' in counts && changed ? (
        <span className="ad-summary-split">
          {counts.added ? <span data-change-hue="added">{t(`新增 ${counts.added}`, `${counts.added} added`)}</span> : null}
          {counts.modified ? <span data-change-hue="modified">{t(`修改 ${counts.modified}`, `${counts.modified} modified`)}</span> : null}
          {counts.removed ? <span data-change-hue="removed">{removedWords(counts.removed)[removedWord]}</span> : null}
        </span>
      ) : null}
      <span className="ad-summary-total">
        {t(`共 ${counts.total}`, `of ${counts.total}`)} · {where}
      </span>
    </button>
  )
}

/**
 * The entries whose flow reaches a change, out of every entry, each opening its sequence diagram. With no entries
 * found at all (a language or project whose entries aren't extracted), it says so instead of claiming none is reached.
 */
/** The affected entries as the entry list groups them (kind, then page or controller), the riskiest group shown open. */
function AffectedTree({summary, onEntry}: {summary: ChangeSummary; onEntry: (id: string) => void}) {
  const affected = (['http', 'grpc', 'background', 'ui'] as const).flatMap(kind => summary.entries[kind])
  const impacts = new Map(affected.flatMap(each => (each.impact ? [[each.entry.id, each.impact] as const] : [])))
  return (
    <EntryTree
      entries={affected.map(each => each.entry)}
      impacts={impacts}
      chosen={null}
      comparing
      choose={onEntry}
      searching={false}
      reveal={affected[0]?.entry.id ?? null}
    />
  )
}

function EntriesReached({summary, affected, onEntry}: {summary: ChangeSummary; affected: number; onEntry: (id: string) => void}) {
  if (!summary.totalEntries) {
    return (
      <>
        <h2 className="ad-summary-heading">{t('受變更影響的入口', 'Entries whose flow reaches a change')}</h2>
        <p className="ad-none">
          {t(
            '這次抽取沒有找到入口（Web API、背景工作或畫面事件），所以無法判斷變更會影響哪些流程。',
            'This extraction found no entries (web APIs, background work or UI events), so which flows the changes reach is unknown.',
          )}
        </p>
      </>
    )
  }
  return (
    <>
      <h2 className="ad-summary-heading">
        {t(
          `受變更影響的入口：${affected} / ${summary.totalEntries}`,
          `Entries whose flow reaches a change: ${affected} of ${summary.totalEntries}`,
        )}
      </h2>
      {affected ? (
        <>
          <p className="ad-none">
            {t(
              '依頁面或控制器分組，風險最高的排在前面；點一個入口看它的循序圖。',
              'By page or controller, the riskiest first; click an entry to see its sequence diagram.',
            )}
          </p>
          <AffectedTree summary={summary} onEntry={onEntry} />
        </>
      ) : (
        <p className="ad-none">{t('這些變更沒有影響到任何入口的流程。', "No entry's flow reaches these changes.")}</p>
      )}
    </>
  )
}

/**
 * A comparison at a glance: how many projects, namespaces, types, members, tables and columns changed, each opening
 * the diagram that shows them, and the entries whose flow reaches a change, each opening its sequence diagram.
 */
export function SummaryView({
  summary,
  structural,
  links,
  review,
}: {
  summary: ChangeSummary
  structural?: Structural | undefined
  links: SummaryLinks
  /** What a reviewer looks at first, over the cards. */
  review?: ReactNode
}) {
  const affected = Object.values(summary.entries).reduce((sum, list) => sum + list.length, 0)
  return (
    // The tab above already names the summary; its heading would say it twice, so the region carries it for assistive tech.
    <section className="ad-summary" aria-label={t('變更摘要', 'Change summary')}>
      {!anyChange(summary) ? (
        <p className="ad-none">{t('兩個版本的程式模型沒有差異。', 'The code model reads the same in both versions.')}</p>
      ) : (
        <>
          {review}
          <LayerCards summary={summary} structural={structural} links={links} />
          <ScreensAffected screens={summary.screens} onEntry={links.entry} />
          <EntriesReached summary={summary} affected={affected} onEntry={links.entry} />
        </>
      )}
    </section>
  )
}
