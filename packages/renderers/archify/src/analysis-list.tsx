// The analysis tab's list beside the finding shown: its findings by the kind of problem, a row each saying what and
// where it is and how large, the changed ones marked in a comparison. ↑ and ↓ move through them.
import type {KeyboardEvent} from 'react'
import type {Analysis} from './analysis.js'
import {cycleStatusWords, nodeWords, pathText} from './analysis-cycle.js'
import {
  stepsOf,
  thinnestStep,
  type CycleFinding,
  type Finding,
  type FindingGroup,
  type GroupKey,
  type AnalysisView,
  type TableKind,
} from './analysis-findings.js'
import type {Naming} from './analysis-names.js'
import {complexMethodBranches, longMethodLines} from './constants.js'
import {t, withCount} from './words.js'

export const groupWords = (): Record<GroupKey, string> => ({
  overview: t('總覽', 'Overview'),
  spread: t('擴散與影響', 'Spread and reach'),
  structure: t('結構變化', 'Structure'),
  interface: t('介面變更', 'Interfaces'),
  growth: t('複雜度', 'Complexity'),
  cycles: t('命名空間與專案的循環', 'Cycles between modules'),
  finer: t('型別與方法的循環', 'Finer cycles'),
  coupling: t('耦合', 'Coupling'),
  size: t('規模', 'Size'),
  entities: t('資料實體', 'Entities'),
})

/** What each table finding is called, as its row's name and its heading. */
export const tableWords = (): Record<TableKind, string> => ({
  touched: t('改到的命名空間', 'Namespaces touched'),
  impact: t('受影響的命名空間', 'Namespaces reached'),
  links: t('命名空間之間的新依賴', 'New dependencies between namespaces'),
  api: t('公開型別與成員的變更', 'Public types and members changed'),
  schema: t('資料表的變更', 'Tables changed'),
  grown: t('變長或呼叫變多的方法', 'Methods that grew or call more'),
  hubs: t('樞紐命名空間', 'Hub namespaces'),
  modules: t('每個命名空間', 'Every namespace'),
  dependent: t('依賴最多型別的型別', 'Types depending on the most'),
  depended: t('被最多型別依賴的型別', 'Types most depended on'),
  longest: t('最長的方法', 'Longest methods'),
  busiest: t('呼叫對象最多的方法', 'Methods calling the most'),
  complex: t('分支最多的方法', 'Most complex methods'),
  largest: t('成員最多的型別', 'Largest types'),
  unused: t('可能未被引用的型別', 'Possibly unreferenced types'),
  entities: t('資料實體之間的導覽', 'Navigations between entities'),
})

/** What a table finding's row says under its name, for the kinds that say more than how many they list. */
const tableNotes: Partial<Record<TableKind, (analysis: Analysis, count: number) => string>> = {
  touched: (analysis, count) =>
    t(`${count} 個，分屬 ${analysis.change?.projects ?? 0} 個專案`, `${count} in ${analysis.change?.projects ?? 0} projects`),
  impact: (_, count) => t(`${count} 個直接或間接依賴它們`, `${count} depend on them, directly or not`),
  links: analysis =>
    t(
      `新增 ${analysis.newDependencies?.length ?? 0} · 移除 ${analysis.droppedDependencies?.length ?? 0}`,
      `${analysis.newDependencies?.length ?? 0} added · ${analysis.droppedDependencies?.length ?? 0} removed`,
    ),
  longest: analysis =>
    t(`${analysis.methods.long} 個達 ${longMethodLines} 行以上`, `${analysis.methods.long} of ${longMethodLines} lines or more`),
  complex: analysis =>
    t(
      `${analysis.methods.complex} 個達 ${complexMethodBranches} 條路徑以上`,
      `${analysis.methods.complex} with ${complexMethodBranches} paths or more`,
    ),
  modules: (_, count) => t(`${count} 個，可排序`, `${count}, sortable`),
  // The page components' members are folded under the rest and said apart, so the count agrees with the overview's.
  api: (analysis, count) => {
    const ui = (analysis.change?.api.length ?? 0) - count
    return ui > 0
      ? t(`${count} 個，另有 ${ui} 個畫面元件的成員`, `${count}, and ${ui} page component members`)
      : t(`${count} 個`, String(count))
  },
  unused: (_, count) => t(`${count} 個，可能有誤判`, `${count}, some may be used by the framework`),
  entities: (_, count) => t(`${count} 組，通常是 ORM 的正常寫法`, `${count}, usual for an ORM`),
}

const tableNote = (kind: TableKind, count: number, analysis: Analysis): string =>
  tableNotes[kind]?.(analysis, count) ?? t(`${count} 個`, String(count))

/** What a cycle's row says under its path: its level, how many are in its set, the thinnest step, and its change. */
function cycleNote(finding: CycleFinding, naming: Naming): string {
  const {level, cycle, change} = finding
  const parts = [nodeWords()[level], t(`${cycle.members.length} 個`, String(cycle.members.length))]
  if (level !== 'method' && change !== 'removed' && cycle.path.length > 1) {
    const steps = stepsOf(cycle, (from, to) => naming.via(level, from, to))
    const thin = steps[thinnestStep(steps) ?? -1]
    if (thin) parts.push(t(`最少一步 ${thin.edges.length} 筆`, `thinnest step ${thin.edges.length}`))
  }
  if (change) parts.push(cycleStatusWords()[change])
  return parts.join(' · ')
}

/** A row's name and the line under it. */
function rowText(finding: Finding, analysis: Analysis, naming: Naming): {name: string; note: string; mono: boolean} {
  if (finding.kind === 'overview') return {name: t('總覽', 'Overview'), note: t('這個檢視的數字', "This view's numbers"), mono: false}
  if (finding.kind === 'cycle') {
    return {name: pathText(finding.cycle, id => naming.name(finding.level, id)), note: cycleNote(finding, naming), mono: true}
  }
  return {name: tableWords()[finding.kind], note: tableNote(finding.kind, finding.count, analysis), mono: false}
}

/** The finding ↑ or ↓ moves to from `current`, staying at the ends. */
function neighbour(ids: readonly string[], current: string | undefined, key: string): string | undefined {
  const step = {ArrowDown: 1, ArrowUp: -1}[key]
  if (step === undefined) return undefined
  const index = current === undefined ? -1 : ids.indexOf(current)
  return ids[Math.min(ids.length - 1, Math.max(0, index + step))]
}

/** The two views' switch, in a comparison: what it changed, or how the project stands. */
function ViewSwitch({view, choose}: {view: AnalysisView; choose: (view: AnalysisView) => void}) {
  return (
    <div className="ad-scope" role="group" aria-label={t('分析的檢視', 'Analysis view')}>
      <button type="button" aria-pressed={view === 'change'} onClick={() => choose('change')}>
        {t('這次改動', 'This change')}
      </button>
      <button type="button" aria-pressed={view === 'project'} onClick={() => choose('project')}>
        {t('整個專案', 'The project')}
      </button>
    </div>
  )
}

interface Props {
  /** The view shown, and its switch's choice in a comparison (none in a single revision, which has one view). */
  view: AnalysisView
  choose: ((view: AnalysisView) => void) | undefined
  groups: readonly FindingGroup[]
  analysis: Analysis
  naming: Naming
  shown: string | undefined
  show: (id: string) => void
}

export function FindingList({view, choose, groups, analysis, naming, shown, show}: Props) {
  const ids = groups.flatMap(group => group.findings.map(finding => finding.id))
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    // From the row that has focus, which a click elsewhere may have left apart from the one shown.
    const next = neighbour(ids, event.currentTarget.dataset.finding ?? shown, event.key)
    if (next === undefined) return
    event.preventDefault()
    show(next)
    const rows = event.currentTarget.closest('nav')?.querySelectorAll<HTMLButtonElement>('button[data-finding]')
    rows?.[ids.indexOf(next)]?.focus()
  }
  return (
    <nav className="ad-types ad-findings" aria-label={t('分析的發現', 'Analysis findings')}>
      {choose ? <ViewSwitch view={view} choose={choose} /> : null}
      {groups.map(group => (
        <section key={group.key} className="ad-findings-group">
          {group.key === 'overview' ? null : <h3>{withCount(groupWords()[group.key], group.findings.length)}</h3>}
          <ul>
            {group.findings.map(finding => {
              const text = rowText(finding, analysis, naming)
              return (
                <li key={finding.id}>
                  <button
                    type="button"
                    className="ad-type"
                    data-finding={finding.id}
                    aria-pressed={finding.id === shown}
                    data-change={finding.kind === 'cycle' ? finding.change : undefined}
                    onClick={() => show(finding.id)}
                    onKeyDown={onKeyDown}
                  >
                    <span className={text.mono ? 'ad-type-name' : 'ad-finding-name'} title={text.name}>
                      {text.name}
                    </span>
                    <span className="ad-type-place">{text.note}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </nav>
  )
}
