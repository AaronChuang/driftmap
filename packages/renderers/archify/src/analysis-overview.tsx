// Each analysis view's overview: its few numbers, each a card that shows the finding it counts, and the thresholds
// they are counted by. No score: a number says where to look, the finding says what is there.
import type {Analysis} from './analysis.js'
import type {Counts} from './analysis-change.js'
import type {AnalysisView, Finding, FindingGroup} from './analysis-findings.js'
import {cycleCount} from './analysis-tally.js'
import {complexMethodBranches, grownBranchesMin, grownCallsMin, grownLinesMin, longMethodLines} from './constants.js'
import {t} from './words.js'

interface Card {
  label: string
  count: number
  /** What the count is made of, in words. */
  note: string
  /** The finding it shows; none when there is nothing to show. */
  opens: string | undefined
}

/** Added, modified and removed, in words, the ones of none left out. */
function countsWords(counts: Counts): string {
  const parts = [
    counts.added ? t(`新增 ${counts.added}`, `${counts.added} added`) : '',
    counts.modified ? t(`修改 ${counts.modified}`, `${counts.modified} modified`) : '',
    counts.removed ? t(`移除 ${counts.removed}`, `${counts.removed} removed`) : '',
  ].filter(Boolean)
  return parts.length ? parts.join(t('、', ', ')) : t('沒有', 'none')
}

/** The first cycle finding the change gave `status`, else any it changed, else none. */
function cycleFinding(groups: readonly FindingGroup[], status?: string): string | undefined {
  const cycles = groups.flatMap(group => group.findings).filter((each): each is Extract<Finding, {kind: 'cycle'}> => each.kind === 'cycle')
  return (cycles.find(each => status === undefined || each.change === status) ?? cycles[0])?.id
}

/** The id of `id` when the view lists it, else none. */
const listed = (groups: readonly FindingGroup[], id: string) =>
  groups.some(group => group.findings.some(each => each.id === id)) ? id : undefined

function changeCards(analysis: Analysis, groups: readonly FindingGroup[]): Card[] {
  const change = analysis.change
  const cycles = (analysis.cycleChanges ?? []).filter(each => each.level !== 'entity')
  const of = (status: string) => cycles.filter(each => each.status === status).length
  const touched = change?.touched.length ?? 0
  // Pages' components and directives are the pages', not an API: the card counts the API and the tables.
  const publicApi = (change?.api ?? []).filter(each => each.ui !== true).length
  return [
    {
      label: t('改動的檔案', 'Files changed'),
      count: change?.files ?? 0,
      note: t(
        `這些檔案裡的型別：${countsWords(change?.types ?? {added: 0, modified: 0, removed: 0})}；成員：${countsWords(change?.members ?? {added: 0, modified: 0, removed: 0})}`,
        `In them, types: ${countsWords(change?.types ?? {added: 0, modified: 0, removed: 0})}; members: ${countsWords(change?.members ?? {added: 0, modified: 0, removed: 0})}`,
      ),
      opens: listed(groups, 'touched'),
    },
    {
      label: t('觸及的命名空間', 'Namespaces touched'),
      count: touched,
      note: t(`分屬 ${change?.projects ?? 0} 個專案`, `in ${change?.projects ?? 0} projects`),
      opens: listed(groups, 'touched'),
    },
    {
      label: t('影響範圍', 'Reach'),
      count: change?.impact.length ?? 0,
      note: t('直接或間接依賴被改動部分的命名空間', 'Namespaces depending, directly or not, on what changed'),
      opens: listed(groups, 'impact'),
    },
    {
      label: t('新增的依賴', 'New dependencies'),
      count: analysis.newDependencies?.length ?? 0,
      note: t(
        `命名空間之間；移除 ${analysis.droppedDependencies?.length ?? 0}`,
        `between namespaces; ${analysis.droppedDependencies?.length ?? 0} removed`,
      ),
      opens: listed(groups, 'links'),
    },
    {
      label: t('新增的循環依賴', 'New cycles'),
      count: of('added'),
      note: t(`修改 ${of('modified')}、解除 ${of('removed')}`, `${of('modified')} modified, ${of('removed')} resolved`),
      opens: cycleFinding(groups, of('added') ? 'added' : undefined),
    },
    {
      label: t('介面變更', 'Interface changes'),
      count: publicApi + (change?.schema.length ?? 0),
      note: t(
        `公開 API ${publicApi}、資料表 ${change?.schema.length ?? 0}`,
        `${publicApi} public API, ${change?.schema.length ?? 0} tables`,
      ),
      opens: listed(groups, 'api') ?? listed(groups, 'schema'),
    },
  ]
}

function projectCards(analysis: Analysis, groups: readonly FindingGroup[]): Card[] {
  const between = analysis.cycles.project.length + analysis.cycles.namespace.length
  const largest = Math.max(0, ...analysis.cycles.namespace.map(cycle => cycle.members.length))
  return [
    {
      label: t('循環依賴', 'Dependency cycles'),
      count: cycleCount(analysis),
      note: t(
        `專案與命名空間之間 ${between}（左側列出），型別與方法之間 ${cycleCount(analysis) - between}；最大的環 ${largest} 個命名空間`,
        `${between} between projects and namespaces (listed), ${cycleCount(analysis) - between} between types and methods; the largest spans ${largest} namespaces`,
      ),
      opens: cycleFinding(groups),
    },
    {
      label: t('命名空間', 'Namespaces'),
      count: analysis.modules.length,
      note: t(`彼此之間 ${analysis.dependencies} 條相依`, `${analysis.dependencies} dependencies between them`),
      opens: listed(groups, 'modules'),
    },
    {
      label: t('樞紐命名空間', 'Hub namespaces'),
      count: analysis.hubs.length,
      note: t('被依賴、也依賴別人的命名空間', 'Namespaces both depended on and depending'),
      opens: listed(groups, 'hubs'),
    },
    {
      label: t('長方法', 'Long methods'),
      count: analysis.methods.long,
      note: t(
        `${longMethodLines} 行以上，共 ${analysis.methods.count} 個方法`,
        `${longMethodLines} lines or more, of ${analysis.methods.count}`,
      ),
      opens: listed(groups, 'longest'),
    },
    {
      label: t('可能未被引用的型別', 'Possibly unreferenced types'),
      count: analysis.unused.length,
      note: t('模型裡沒有其他地方用到；反射或框架呼叫的可能誤判', 'Nothing in the model uses them; reflection or the framework may'),
      opens: listed(groups, 'unused'),
    },
  ]
}

function CardView({card, show}: {card: Card; show: (id: string) => void}) {
  const body = (
    <>
      <span className="ad-summary-label">{card.label}</span>
      <span className="ad-summary-count">{card.count}</span>
      <span className="ad-summary-total">{card.note}</span>
    </>
  )
  const {opens} = card
  if (opens === undefined || !card.count) {
    return (
      <div className="ad-summary-card" data-none="">
        {body}
      </div>
    )
  }
  return (
    <button type="button" className="ad-summary-card" onClick={() => show(opens)}>
      {body}
    </button>
  )
}

interface Props {
  analysis: Analysis
  view: AnalysisView
  groups: readonly FindingGroup[]
  show: (id: string) => void
}

export function Overview({analysis, view, groups, show}: Props) {
  const cards = view === 'change' ? changeCards(analysis, groups) : projectCards(analysis, groups)
  const counted = cards.filter(card => card.count > 0)
  const nothing = cards.filter(card => card.count === 0)
  return (
    <article className="ad-finding">
      <h2 className="ad-finding-title" data-plain="">
        {view === 'change' ? t('這次改動的總覽', 'This change at a glance') : t('專案的總覽', 'The project at a glance')}
      </h2>
      <p className="ad-analysis-none">
        {view === 'change'
          ? t(
              '先看改動擴散到哪裡、影響到誰，再看它改了哪些結構和介面。數字算的是型別與方法的宣告，不是改了幾行程式。',
              'First how far the change spread and what it reaches, then the structure and interfaces it changed. Counted in declared types and methods, not in lines changed.',
            )
          : t(
              '這些數字指出先看哪裡，不是好壞的分數。點一張卡片看它的明細。',
              'These numbers say where to look first, not how good the code is. Pick a card for what it counts.',
            )}
      </p>
      <div className="ad-summary-cards">
        {counted.map(card => (
          <CardView key={card.label} card={card} show={show} />
        ))}
      </div>
      {/* What counts nothing is named on one muted line, as the change summary names the layers it left alone. */}
      {nothing.length ? (
        <p className="ad-analysis-none">
          {view === 'change'
            ? t(`沒有變化：${nothing.map(card => card.label).join('、')}`, `Nothing in: ${nothing.map(card => card.label).join(', ')}`)
            : t(`沒有發現：${nothing.map(card => card.label).join('、')}`, `None found: ${nothing.map(card => card.label).join(', ')}`)}
        </p>
      ) : null}
      <p className="ad-analysis-none">
        {t(
          `門檻：方法 ${longMethodLines} 行以上算長、${complexMethodBranches} 條路徑以上算複雜；變長指多了 ${grownLinesMin} 行、${grownCallsMin} 個呼叫對象或 ${grownBranchesMin} 條路徑。`,
          `Thresholds: a method of ${longMethodLines} lines or more is long, of ${complexMethodBranches} paths or more complex; one grew when it gained ${grownLinesMin} lines, ${grownCallsMin} callees or ${grownBranchesMin} paths.`,
        )}
      </p>
    </article>
  )
}
