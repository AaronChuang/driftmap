// The analysis tab: its findings listed beside the diagram area (analysis-list.tsx), and the one chosen shown in it: a
// cycle with where to break it (analysis-cycle.tsx), or a ranked table of methods, types or namespaces. A type or
// method named opens in the details beside it; only a row that says "architecture" leaves the analysis, and going back
// returns to the finding it left.
import {useMemo} from 'react'
import type {Link} from './analysis.js'
import {CycleDetail} from './analysis-cycle.js'
import {
  findingsOf,
  shownFinding,
  viewShown,
  type AnalysisView,
  type Finding,
  type FindingGroup,
  type TableFinding,
} from './analysis-findings.js'
import {FindingList, tableWords} from './analysis-list.js'
import type {Analysed} from './analysis-model.js'
import {NameButton, namingOf, type Naming} from './analysis-names.js'
import {ApiList, ImpactList, SchemaList, TouchedTable, UnusedList} from './analysis-change-view.js'
import {ModuleTable} from './analysis-module-table.js'
import {Overview} from './analysis-overview.js'
import {MethodSizes, MethodTable, TypeTable} from './analysis-tables.js'
import type {Models} from './view-models.js'
import type {Change, ViewState} from './view-state.js'
import {t} from './words.js'

interface Props {
  models: Models
  /** The view's analysis of the model (see analysis-model.ts), worked out once for the tab, its count and the summary. */
  analysed: Analysed
  comparing: boolean
  state: Pick<ViewState, 'finding' | 'analysisView' | 'reviewed'>
  go: (change: Change) => void
}

/** The analysis's naming, its view shown and that view's findings, shared by the list and the finding shown. */
function useFindings({models, analysed, comparing, state, go}: Props): {naming: Naming; view: AnalysisView; groups: FindingGroup[]} {
  const {source, analysis} = analysed
  const naming = useMemo(() => namingOf(models, source, go), [models, source, go])
  const view = viewShown(comparing, state.analysisView)
  const groups = useMemo(() => findingsOf(analysis, view, models.database.tables.size > 0), [analysis, view, models])
  return {naming, view, groups}
}

export function AnalysisList(props: Props) {
  const {naming, view, groups} = useFindings(props)
  const shown = shownFinding(groups, props.state.finding)
  return (
    <FindingList
      view={view}
      choose={props.comparing ? analysisView => props.go(() => ({analysisView, finding: null})) : undefined}
      groups={groups}
      analysis={props.analysed.analysis}
      naming={naming}
      shown={shown?.id}
      show={finding => props.go(() => ({finding}))}
    />
  )
}

const linkStatusWords = (): Record<'added' | 'removed', string> => ({
  added: t('新增', 'Added'),
  removed: t('移除', 'Removed'),
})

/** A dependency between namespaces the change added or removed, with its status in words. */
function LinkRow({link, status, naming}: {link: Link; status: 'added' | 'removed'; naming: Naming}) {
  return (
    <li data-change={status}>
      <span className="ad-analysis-tag">{linkStatusWords()[status]} </span>
      <NameButton naming={naming} level="namespace" id={link.from} />
      <span className="ad-cycle-arrow"> → </span>
      <NameButton naming={naming} level="namespace" id={link.to} />
    </li>
  )
}

/** What a table finding says first, in a sentence, before its table. */
const tableBlurb = (): Partial<Record<TableFinding['kind'], string>> => ({
  touched: t(
    '這次改動碰到的命名空間，以及每個裡面新增、修改、移除的型別與成員。小功能卻碰到很多不相關的命名空間，就值得追問。',
    'The namespaces this change touched, and the types and members it added, modified and removed in each. A small feature touching many unrelated ones is worth asking about.',
  ),
  impact: t(
    '直接或間接依賴被改動命名空間的其他命名空間：它們可能受這次改動影響，需要一起測試。影響範圍遠大於改動本身時要特別注意。',
    'The namespaces depending, directly or not, on those this change touched: a change may reach them, so they want testing too. Watch for a reach far larger than the change.',
  ),
  links: t(
    '這次改動新增或移除的命名空間之間的依賴。原本不存在的跨命名空間依賴，可能是新循環或分層被破壞的開始。',
    'Dependencies between namespaces this change added or removed. One that never existed may start a cycle or break a layer.',
  ),
  api: t(
    '新增或移除的公開型別，以及原有型別裡新增、移除或改了簽章的公開成員。呼叫端可能要跟著改；破壞相容的變更應該有說明。',
    'Public types added or removed, and public members added, removed or re-signed in types both revisions have. Callers may need to follow; a breaking change wants a note.',
  ),
  schema: t(
    '新增、移除或改了欄位的資料表。要確認有對應的資料庫移轉。',
    'Tables added, removed or with changed columns. Check there is a migration for each.',
  ),
  grown: t(
    '這次變更裡多了不少行數、呼叫對象或分支的方法，新增且已經很長或很複雜的也算在內。',
    'Methods this change made much longer, made call more or gave more paths through, and new ones already long or complex.',
  ),
  hubs: t(
    '被依賴、也依賴別人的命名空間，依被依賴數乘上依賴數由高到低排列。它們知道得多、也被很多人知道，改動會往兩個方向擴散。',
    'Namespaces both depended on and depending, by Ca × Ce. They know much and are known by many, so a change spreads both ways.',
  ),
  modules: t('每個命名空間的耦合、影響範圍與大小，依影響範圍排列。', "Each namespace's couplings, reach and size, by reach."),
  entities: t(
    '對應到資料表的型別互相導覽（例如 EF Core 的雙向導覽屬性），通常是 ORM 的正常寫法，所以不算在循環依賴裡。',
    'Types mapped to tables that navigate to each other, such as EF Core navigations both ways, are usual for an ORM, so the dependency cycles leave them out.',
  ),
  busiest: t('呼叫其他方法最多的方法，通常承擔了太多責任。', 'Methods calling the most others, often doing too much.'),
  complex: t(
    '條件、迴圈、例外處理最多的方法（循環複雜度）：路徑越多，越難讀也越難測完整。',
    'Methods with the most conditions, loops and caught exceptions (cyclomatic complexity): the more paths, the harder to read and to test fully.',
  ),
  largest: t('成員最多的型別，可能需要拆分。', 'Types with the most members, which may want splitting.'),
  dependent: t(
    '依賴最多其他型別的型別：任何一個依賴改變，它都可能受影響。',
    'Types depending on the most others: a change to any of them may reach it.',
  ),
  depended: t('被最多型別依賴的型別：改動它，影響面最大。', 'Types the most others depend on: changing one reaches the furthest.'),
  unused: t(
    '模型裡沒有其他地方用到的型別。透過反射、依賴注入或框架慣例使用的型別也會出現在這裡，刪除前要確認。',
    'Types nothing in the model uses. Ones used through reflection, injection or a framework convention show here too, so check before removing one.',
  ),
})

/** The entities' navigation cycles, each name opening its type in the details. */
function EntityCycles({analysed, naming}: {analysed: Analysed; naming: Naming}) {
  return (
    <ul className="ad-analysis-links">
      {analysed.analysis.cycles.entity.map(cycle => (
        <li key={cycle.members.join('\n')}>
          {cycle.path.map((id, index) => (
            <span key={id}>
              {index ? <span className="ad-cycle-arrow"> ⇄ </span> : null}
              <NameButton naming={naming} level="entity" id={id} />
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
}

/** The changed dependencies between namespaces, the added first. */
function LinkChanges({analysed, naming}: {analysed: Analysed; naming: Naming}) {
  const {newDependencies = [], droppedDependencies = []} = analysed.analysis
  return (
    <ul className="ad-analysis-links">
      {newDependencies.map(link => (
        <LinkRow key={`added-${link.from}->${link.to}`} link={link} status="added" naming={naming} />
      ))}
      {droppedDependencies.map(link => (
        <LinkRow key={`removed-${link.from}->${link.to}`} link={link} status="removed" naming={naming} />
      ))}
    </ul>
  )
}

/** The table of a table finding. */
function TableOf({
  finding,
  analysed,
  naming,
  go,
  reviewed,
}: {
  finding: TableFinding
  analysed: Analysed
  naming: Naming
  go: (change: Change) => void
  /** The summary's queue items the reader opened, marked again here. */
  reviewed: readonly string[]
}) {
  const {analysis} = analysed
  const caption = tableWords()[finding.kind]
  switch (finding.kind) {
    case 'touched':
      return <TouchedTable analysed={analysed} naming={naming} />
    case 'impact':
      return <ImpactList analysed={analysed} naming={naming} go={go} />
    case 'links':
      return <LinkChanges analysed={analysed} naming={naming} />
    case 'api':
      return <ApiList analysed={analysed} naming={naming} reviewed={reviewed} />
    case 'schema':
      return <SchemaList analysed={analysed} />
    case 'grown':
      return <MethodTable methods={analysis.grown ?? []} naming={naming} comparing caption={caption} />
    case 'hubs':
      return <ModuleTable modules={analysis.hubs} naming={naming} caption={caption} />
    case 'modules':
      return <ModuleTable modules={analysis.modules} naming={naming} caption={caption} />
    case 'entities':
      return <EntityCycles analysed={analysed} naming={naming} />
    case 'longest':
      return <MethodSizes analysis={analysis} naming={naming} />
    case 'busiest':
      return <MethodTable methods={analysis.busiest} naming={naming} comparing={false} caption={caption} sortedBy="calls" />
    case 'complex':
      return <MethodTable methods={analysis.complex} naming={naming} comparing={false} caption={caption} sortedBy="branches" />
    case 'largest':
      return <TypeTable types={analysis.largest} naming={naming} caption={caption} sortedBy="members" />
    case 'dependent':
      return <TypeTable types={analysis.dependent} naming={naming} caption={caption} sortedBy="fanOut" />
    case 'depended':
      return <TypeTable types={analysis.depended} naming={naming} caption={caption} sortedBy="fanIn" />
    case 'unused':
      return <UnusedList analysed={analysed} naming={naming} />
  }
}

function TableDetail({
  finding,
  analysed,
  naming,
  go,
  reviewed,
}: {
  finding: TableFinding
  analysed: Analysed
  naming: Naming
  go: (change: Change) => void
  reviewed: readonly string[]
}) {
  const blurb = tableBlurb()[finding.kind]
  return (
    <article className="ad-finding">
      <h2 className="ad-finding-title" data-plain="">
        {tableWords()[finding.kind]}
      </h2>
      {blurb ? <p className="ad-analysis-none">{blurb}</p> : null}
      <TableOf finding={finding} analysed={analysed} naming={naming} go={go} reviewed={reviewed} />
    </article>
  )
}

/** The finding shown, by its kind. */
function FindingDetail({
  finding,
  props,
  naming,
  view,
  groups,
}: {
  finding: Finding
  props: Props
  naming: Naming
  view: AnalysisView
  groups: FindingGroup[]
}) {
  if (finding.kind === 'overview') {
    return <Overview analysis={props.analysed.analysis} view={view} groups={groups} show={id => props.go(() => ({finding: id}))} />
  }
  if (finding.kind === 'cycle') return <CycleDetail key={finding.id} finding={finding} naming={naming} />
  return (
    <TableDetail
      key={finding.id}
      finding={finding}
      analysed={props.analysed}
      naming={naming}
      go={props.go}
      reviewed={props.state.reviewed}
    />
  )
}

export function AnalysisView(props: Props) {
  const {naming, view, groups} = useFindings(props)
  const finding = shownFinding(groups, props.state.finding)
  return (
    <div className="ad-analysis" data-projections-content="">
      {finding ? (
        <FindingDetail finding={finding} props={props} naming={naming} view={view} groups={groups} />
      ) : (
        <p className="ad-analysis-none">{t('沒有找到循環，也沒有可列出的方法或型別。', 'No cycles, and no methods or types to list.')}</p>
      )}
    </div>
  )
}
