// A cycle, shown on its own: what it is in a sentence, where breaking it starts, the steps around it (drawn when it is
// small enough), the type relationships of the step chosen, and where each of its nodes opens. Names of types and
// methods show in the details beside it; only the explicit "architecture" rows leave the analysis.
import {useState} from 'react'
import type {Cycle, Level} from './analysis.js'
import {stepsOf, thinnestStep, type CycleFinding, type Step} from './analysis-findings.js'
import {kindLabels, levelWords, NameButton, type Naming} from './analysis-names.js'
import {CycleRing} from './analysis-ring.js'
import {analysisMemberLimit, analysisRingLimit, analysisStepEdgeLimit} from './constants.js'
import {findKeys} from './jump-palette.js'
import {bracketed, t, withCount} from './words.js'

/** What one node of each level is called, in a sentence. */
export const nodeWords = (): Record<Level, string> => ({
  project: t('專案', 'projects'),
  namespace: t('命名空間', 'namespaces'),
  type: t('型別', 'types'),
  method: t('方法', 'methods'),
  entity: t('資料實體', 'entities'),
})

/** What the nodes of a cycle do to each other: methods call, entities navigate, the rest depend. */
const verbWords = (): Record<Level, string> => ({
  project: t('互相依賴', 'depend on each other'),
  namespace: t('互相依賴', 'depend on each other'),
  type: t('互相依賴', 'depend on each other'),
  method: t('互相呼叫', 'call each other'),
  entity: t('互相導覽', 'navigate to each other'),
})

/** What a node on a cycle of its own does: a method calls itself, the rest depend on themselves. */
const selfWords = (level: Level, name: string) =>
  level === 'method' ? t(`${name} 呼叫自己（遞迴）。`, `${name} calls itself.`) : t(`${name} 依賴自己。`, `${name} depends on itself.`)

/** What a comparison did to a cycle, in words beside its mark, so it never rests on colour alone. */
export const cycleStatusWords = (): Record<NonNullable<CycleFinding['change']>, string> => ({
  added: t('新增', 'New'),
  modified: t('修改', 'Modified'),
  removed: t('解除', 'Resolved'),
})

/** A cycle's path as one line: A ⇄ B for two, A → B → C → A for more, A ↻ for a node on itself. */
export function pathText(cycle: Cycle, name: (id: string) => string): string {
  const names = cycle.path.map(name)
  const [first = ''] = names
  if (names.length === 1) return `${first} ↻`
  if (names.length === 2) return names.join(' ⇄ ')
  return [...names, first].join(' → ')
}

/** Why a cycle matters and where it gives most easily, in a sentence or two. */
function Summary({
  finding,
  steps,
  thinnest,
  naming,
}: {
  finding: CycleFinding
  steps: Step[] | undefined
  thinnest: number | undefined
  naming: Naming
}) {
  const {level, cycle, change} = finding
  const nodes = nodeWords()[level]
  const name = (id: string) => naming.name(level, id)
  const total = steps?.reduce((sum, step) => sum + step.edges.length, 0) ?? 0
  const thin = thinnest === undefined ? undefined : steps?.[thinnest]
  const more = cycle.members.length - cycle.path.length
  return (
    <div className="ad-finding-summary">
      {change === 'removed' ? <p>{t('這個循環在這次的變更裡解除了。', 'This change resolved this cycle.')}</p> : null}
      <p>
        {cycle.path.length === 1
          ? selfWords(level, name(cycle.path[0] ?? ''))
          : t(
              `這 ${cycle.path.length} 個${nodes}${verbWords()[level]}：沿著箭頭走會回到起點${total ? `，共 ${total} 筆型別關係` : ''}。`,
              `These ${cycle.path.length} ${nodes} ${verbWords()[level]}: the arrows lead back to where they start${total ? `, through ${total} type relationships` : ''}.`,
            )}
      </p>
      {thin ? (
        <p>
          <strong>
            {t(
              `最少的一步是 ${name(thin.from)} → ${name(thin.to)}，只有 ${thin.edges.length} 筆；從這裡下手最容易打破這一圈。`,
              `The thinnest step is ${name(thin.from)} → ${name(thin.to)}, with only ${thin.edges.length}; breaking the cycle is easiest there.`,
            )}
          </strong>
        </p>
      ) : null}
      {more > 0 ? (
        <p className="ad-analysis-none">
          {t(
            `這組共有 ${cycle.members.length} 個${nodes}互相依賴，這裡只畫出最短的一圈；打破一步不一定解開整組。`,
            `${cycle.members.length} ${nodes} depend on each other here; only the shortest way around is drawn, so breaking one step may not undo the set.`,
          )}
        </p>
      ) : null}
    </div>
  )
}

/** The steps around the cycle, each with how many relationships it comes from as a bar; the one chosen shows them. */
function StepList({
  steps,
  level,
  naming,
  shown,
  thinnest,
  choose,
}: {
  steps: Step[]
  level: Level
  naming: Naming
  shown: number
  thinnest: number | undefined
  choose: (index: number) => void
}) {
  const most = Math.max(1, ...steps.map(step => step.edges.length))
  return (
    <ol className="ad-steps" aria-label={t('每一步', 'Steps')}>
      {steps.map((step, index) => (
        <li key={`${step.from}->${step.to}`}>
          <button type="button" aria-pressed={index === shown} onClick={() => choose(index)}>
            <span className="ad-step-names">
              {naming.name(level, step.from)} → {naming.name(level, step.to)}
            </span>
            <span className="ad-step-count">
              {index === thinnest ? <span className="ad-step-thinnest">{t('最少', 'thinnest')}</span> : null}
              {t(`${step.edges.length} 筆`, String(step.edges.length))}
            </span>
            <span className="ad-step-bar" aria-hidden="true">
              <span style={{inlineSize: `calc(${step.edges.length / most} * 100%)`}} />
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}

/** The type relationships a step comes from, the first `analysisStepEdgeLimit`. */
function StepEdges({step, level, naming}: {step: Step; level: Level; naming: Naming}) {
  const hidden = step.edges.length - analysisStepEdgeLimit
  return (
    <section className="ad-finding-part">
      <h3>
        {withCount(
          t(
            `${naming.name(level, step.from)} → ${naming.name(level, step.to)} 的依據`,
            `What ${naming.name(level, step.from)} → ${naming.name(level, step.to)} comes from`,
          ),
          step.edges.length,
        )}
      </h3>
      <ul className="ad-step-edges">
        {step.edges.slice(0, analysisStepEdgeLimit).map(edge => (
          <li key={`${edge.from}->${edge.to}-${edge.kind}`}>
            <NameButton naming={naming} level="type" id={edge.from} />
            <span className="ad-cycle-arrow"> → </span>
            <NameButton naming={naming} level="type" id={edge.to} />
            <span className="ad-analysis-tag">{bracketed(kindLabels()[edge.kind])}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <p className="ad-analysis-none">
          {t(`還有 ${hidden} 筆；用 ${findKeys()} 依名稱找型別`, `${hidden} more; find a type by name with ${findKeys()}`)}
        </p>
      ) : null}
    </section>
  )
}

/** Where each node of the cycle opens: a project or namespace in the architecture, a type or method in the details. */
function Places({ids, level, naming, heading}: {ids: readonly string[]; level: Level; naming: Naming; heading: string}) {
  const shown = ids.slice(0, analysisMemberLimit)
  const where = level === 'project' || level === 'namespace' ? t('架構圖', 'Architecture') : t('細節', 'Details')
  return (
    <section className="ad-finding-part">
      <h3>{withCount(heading, ids.length)}</h3>
      <div className="ad-detail-links">
        {shown.map(id => (
          <button key={id} type="button" title={naming.title(level, id)} onClick={() => naming.open(level, id)}>
            <span className="ad-finding-node">{naming.name(level, id)}</span>
            <span className="ad-detail-where">{where}</span>
          </button>
        ))}
      </div>
      {ids.length > shown.length ? (
        <p className="ad-analysis-none">
          {t(
            `還有 ${ids.length - shown.length} 個；用 ${findKeys()} 依名稱找`,
            `${ids.length - shown.length} more; find one by name with ${findKeys()}`,
          )}
        </p>
      ) : null}
    </section>
  )
}

/** How a changed cycle's set differs from the before's: its size before and after, and who joined and left. */
function Delta({finding, naming}: {finding: CycleFinding; naming: Naming}) {
  const {before, cycle, level} = finding
  if (finding.change !== 'modified' || !before) return null
  const joined = cycle.members.filter(id => !before.members.includes(id))
  const left = before.members.filter(id => !cycle.members.includes(id))
  const names = (ids: string[]) => ids.map(id => naming.name(level, id)).join(t('、', ', '))
  return (
    <section className="ad-finding-part">
      <h3>{t('和變更前比', 'Against the before')}</h3>
      <p>{t(`成員 ${before.members.length} → ${cycle.members.length}`, `Members ${before.members.length} → ${cycle.members.length}`)}</p>
      {joined.length ? <p>{t(`加入：${names(joined)}`, `Joined: ${names(joined)}`)}</p> : null}
      {left.length ? <p>{t(`離開：${names(left)}`, `Left: ${names(left)}`)}</p> : null}
    </section>
  )
}

/**
 * The steps of a cycle, for the levels whose steps come from type relationships; none for methods (a step is one
 * call) and for a resolved cycle, whose steps the after no longer has.
 */
function stepsShown(finding: CycleFinding, naming: Naming): Step[] | undefined {
  if (finding.level === 'method' || finding.change === 'removed' || finding.cycle.path.length < 2) return undefined
  return stepsOf(finding.cycle, (from, to) => naming.via(finding.level, from, to))
}

/** Whether the ring is drawn: for two to `analysisRingLimit` nodes, beyond which a ring tangles and the list reads better. */
const ringShown = (cycle: Cycle) => cycle.path.length > 1 && cycle.path.length <= analysisRingLimit

export function CycleDetail({finding, naming}: {finding: CycleFinding; naming: Naming}) {
  const {level, cycle, change} = finding
  const steps = stepsShown(finding, naming)
  const thinnest = steps ? thinnestStep(steps) : undefined
  const [chosen, setChosen] = useState<number | undefined>(undefined)
  const shown = chosen ?? thinnest ?? 0
  const step = steps?.[shown]
  const others = cycle.members.filter(id => !cycle.path.includes(id))
  return (
    <article className="ad-finding" data-change={change}>
      <p className="ad-finding-kind">
        {levelWords()[level]}
        {change ? ` · ${cycleStatusWords()[change]}` : ''}
      </p>
      <h2 className="ad-finding-title">{pathText(cycle, id => naming.name(level, id))}</h2>
      <Summary finding={finding} steps={steps} thinnest={thinnest} naming={naming} />
      {ringShown(cycle) ? (
        <CycleRing
          names={cycle.path.map(id => naming.name(level, id))}
          counts={steps?.map(each => each.edges.length)}
          shown={steps ? shown : undefined}
          thinnest={thinnest}
        />
      ) : null}
      {steps ? <StepList steps={steps} level={level} naming={naming} shown={shown} thinnest={thinnest} choose={setChosen} /> : null}
      {step ? <StepEdges step={step} level={level} naming={naming} /> : null}
      <Delta finding={finding} naming={naming} />
      <Places
        ids={cycle.path}
        level={level}
        naming={naming}
        heading={t(`這一圈的${nodeWords()[level]}`, `The ${nodeWords()[level]} around it`)}
      />
      {others.length ? (
        <Places
          ids={others}
          level={level}
          naming={naming}
          heading={t(`這組其他互相依賴的${nodeWords()[level]}`, `The other ${nodeWords()[level]} of the set`)}
        />
      ) : null}
    </article>
  )
}
