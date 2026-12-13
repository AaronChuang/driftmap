// The analysis tab: the dependency cycles at each level with a path around each, the longest and busiest methods, the
// largest and most coupled types and namespaces; in a comparison, first what the change added to them. A name picks
// what it names, a namespace or project opening its architecture.
import {useMemo, type ReactNode} from 'react'
import {
  analyze,
  levels,
  viaOf,
  type AnalysisSource,
  type Cycle,
  type Level,
  type Link,
  type MethodMetric,
  type TypeMetric,
} from './analysis.js'
import {projectLabel, projectLanguage, relativeNamespace} from './architecture-scope.js'
import {analysisCycleLimit, analysisViaLimit, longMethodLines} from './constants.js'
import type {RelationshipKind, TypeEdge} from './model-types.js'
import type {Models} from './view-models.js'
import {picking, scoping, type Change} from './view-state.js'
import {t} from './words.js'

interface Props {
  models: Models
  comparing: boolean
  go: (change: Change) => void
}

/** What a node of each level is called, where it is, and where a click on it goes. */
interface Naming {
  name: (level: Level, id: string) => string
  title: (level: Level, id: string) => string
  open: (level: Level, id: string) => void
  /** The type relationships a dependency between two nodes of a level comes from. */
  via: (level: Level, from: string, to: string) => TypeEdge[]
}

const levelWords = (): Record<Level, string> => ({
  project: t('專案之間', 'Between projects'),
  namespace: t('命名空間／資料夾之間', 'Between namespaces and folders'),
  type: t('型別之間', 'Between types'),
  method: t('方法的遞迴呼叫', 'Recursive method calls'),
  entity: t('資料實體之間的導覽', 'Navigations between entities'),
})

const kindWords = (): Record<RelationshipKind, string> => ({
  inheritance: t('繼承', 'inherits'),
  realization: t('實作', 'implements'),
  association: t('欄位／屬性', 'field or property'),
  dependency: t('使用', 'uses'),
})

/** The cycle levels listed together; the entities' navigations, which an ORM expects both ways, are apart. */
const codeLevels = levels.filter(level => level !== 'entity')

/** How each level's nodes are named and opened. */
function namingOf({code, flows, labelOf}: Models, source: AnalysisSource, go: Props['go']): Naming {
  const split = (key: string) => {
    const [project = '', namespace = ''] = key.split('\n')
    return {project, namespace}
  }
  const name = (level: Level, id: string) => {
    if (level === 'project') return projectLabel(id)
    if (level === 'namespace') return relativeNamespace(split(id).project, split(id).namespace) || split(id).namespace
    if (level === 'type' || level === 'entity') return code.types.get(id)?.label ?? labelOf.get(id) ?? id
    const owner = flows.owner.get(id)
    return `${owner ? (labelOf.get(owner) ?? owner) : '?'}.${labelOf.get(id) ?? id}`
  }
  const title = (level: Level, id: string) => {
    if (level === 'namespace') return `${split(id).namespace} · ${split(id).project}`
    return level === 'project' ? id : name(level, id)
  }
  const open = (level: Level, id: string) => {
    if (level === 'project' || level === 'namespace') {
      const place = split(id)
      const scope = level === 'project' ? {level, project: id} : {level, ...place}
      go(state => ({tab: 'architecture', ...scoping(scope)(state)}))
    } else if (level === 'type' || level === 'entity') go(picking(id))
    else {
      const owner = flows.owner.get(id)
      if (owner) go(state => ({...picking(owner)(state), pickedMember: id}))
    }
  }
  return {name, title, open, via: (level, from, to) => viaOf(source, level, from, to)}
}

/** The project a namespace is in, by its short name and language, since namespaces of different projects share names. */
function ProjectTag({id}: {id: string}) {
  const [project = ''] = id.split('\n')
  const language = projectLanguage(project)
  return (
    <span className="ad-analysis-project" title={project}>
      {projectLabel(project)}
      {language ? ` · ${language}` : ''}
    </span>
  )
}

function NameButton({naming, level, id}: {naming: Naming; level: Level; id: string}) {
  return (
    <button type="button" className="ad-analysis-name" title={naming.title(level, id)} onClick={() => naming.open(level, id)}>
      {naming.name(level, id)}
      {level === 'namespace' ? <ProjectTag id={id} /> : null}
    </button>
  )
}

/** Each step of a cycle's path with the type relationships it comes from, the first `analysisViaLimit` of each. */
function Via({cycle, level, naming}: {cycle: Cycle; level: Level; naming: Naming}) {
  const hops = cycle.path.map((from, index) => ({from, to: cycle.path[(index + 1) % cycle.path.length] ?? from}))
  return (
    <details className="ad-cycle-more">
      <summary>{t('每一步的依據', 'What each step comes from')}</summary>
      <ul className="ad-cycle-via">
        {hops.map(({from, to}) => {
          const edges = naming.via(level, from, to)
          return (
            <li key={`${from}->${to}`}>
              <span className="ad-analysis-tag">
                {naming.name(level, from)} → {naming.name(level, to)}
              </span>
              <ul>
                {edges.slice(0, analysisViaLimit).map(edge => (
                  <li key={`${edge.from}->${edge.to}-${edge.kind}`}>
                    <NameButton naming={naming} level="type" id={edge.from} />
                    <span className="ad-cycle-arrow"> → </span>
                    <NameButton naming={naming} level="type" id={edge.to} />
                    <span className="ad-analysis-tag">（{kindWords()[edge.kind]}）</span>
                  </li>
                ))}
                {edges.length > analysisViaLimit ? (
                  <li className="ad-analysis-tag">
                    {t(`還有 ${edges.length - analysisViaLimit} 筆`, `${edges.length - analysisViaLimit} more`)}
                  </li>
                ) : null}
              </ul>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

/** A cycle as its path back to where it starts: A ⇒ B ⇒ C ⇒ A, and how many more its set holds. */
function CycleRow({cycle, level, naming}: {cycle: Cycle; level: Level; naming: Naming}) {
  const [first] = cycle.path
  const more = cycle.members.length - cycle.path.length
  return (
    <li className="ad-cycle">
      {cycle.path.map((id, index) => (
        <span key={`${id}-${String(index)}`}>
          <NameButton naming={naming} level={level} id={id} />
          <span className="ad-cycle-arrow"> ⇒ </span>
        </span>
      ))}
      {first === undefined ? null : <NameButton naming={naming} level={level} id={first} />}
      {level === 'method' ? null : <Via cycle={cycle} level={level} naming={naming} />}
      {more > 0 ? (
        <details className="ad-cycle-more">
          <summary>{t(`這組還有 ${more} 個互相依賴`, `${more} more depend on each other here`)}</summary>
          <p>
            {cycle.members
              .filter(id => !cycle.path.includes(id))
              .map(id => (
                <NameButton key={id} naming={naming} level={level} id={id} />
              ))}
          </p>
        </details>
      ) : null}
    </li>
  )
}

/** One level's cycles, the first `analysisCycleLimit` of them. */
function CycleList({cycles, level, naming}: {cycles: readonly Cycle[]; level: Level; naming: Naming}) {
  if (!cycles.length) return <p className="ad-analysis-none">{t('沒有循環', 'No cycles')}</p>
  return (
    <>
      <ul className="ad-cycles">
        {cycles.slice(0, analysisCycleLimit).map(cycle => (
          <CycleRow key={cycle.members.join('\n')} cycle={cycle} level={level} naming={naming} />
        ))}
      </ul>
      {cycles.length > analysisCycleLimit ? (
        <p className="ad-analysis-none">{t(`只列出前 ${analysisCycleLimit} 組`, `The first ${analysisCycleLimit} shown`)}</p>
      ) : null}
    </>
  )
}

/** A section under its heading, folding away. */
function Section({heading, open = true, children}: {heading: string; open?: boolean; children: ReactNode}) {
  return (
    <details className="ad-analysis-section" open={open}>
      <summary>{heading}</summary>
      {children}
    </details>
  )
}

/** A number before and after a change, or now. */
const change = (now: number | undefined, before: number | undefined) =>
  before === undefined || before === now ? String(now ?? '—') : `${String(before)} → ${String(now ?? '—')}`

function MethodTable({methods, naming, comparing}: {methods: readonly MethodMetric[]; naming: Naming; comparing: boolean}) {
  if (!methods.length) return <p className="ad-analysis-none">{t('沒有', 'None')}</p>
  return (
    <table className="ad-analysis-table">
      <thead>
        <tr>
          <th>{t('方法', 'Method')}</th>
          <th>{t('行數', 'Lines')}</th>
          <th>{t('呼叫數', 'Calls')}</th>
        </tr>
      </thead>
      <tbody>
        {methods.map(method => (
          <tr key={method.id} data-long={(method.lines ?? 0) >= longMethodLines ? '' : undefined}>
            <td>
              <NameButton naming={naming} level="method" id={method.id} />
            </td>
            <td>{comparing ? change(method.lines, method.linesBefore) : (method.lines ?? '—')}</td>
            <td>{comparing ? change(method.calls, method.callsBefore) : method.calls}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TypeTable({types, naming}: {types: readonly TypeMetric[]; naming: Naming}) {
  if (!types.length) return <p className="ad-analysis-none">{t('沒有', 'None')}</p>
  return (
    <table className="ad-analysis-table">
      <thead>
        <tr>
          <th>{t('型別', 'Type')}</th>
          <th title={t('成員數', 'Members')}>{t('成員', 'Members')}</th>
          <th title={t('它依賴的型別數（fan-out）', 'Types it depends on (fan-out)')}>{t('依賴', 'Uses')}</th>
          <th title={t('依賴它的型別數（fan-in）', 'Types that depend on it (fan-in)')}>{t('被依賴', 'Used by')}</th>
        </tr>
      </thead>
      <tbody>
        {types.map(type => (
          <tr key={type.id}>
            <td>
              <NameButton naming={naming} level="type" id={type.id} />
            </td>
            <td>{type.members}</td>
            <td>{type.fanOut}</td>
            <td>{type.fanIn}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** In a comparison: the cycles the change added and removed, the methods that grew, the new namespace dependencies. */
function Changes({analysis, naming}: {analysis: ReturnType<typeof analyze>; naming: Naming}) {
  const introduced = levels.flatMap(level => (analysis.introduced?.[level] ?? []).map(cycle => ({level, cycle})))
  const resolved = levels.reduce((sum, level) => sum + (analysis.resolved?.[level].length ?? 0), 0)
  const added: readonly Link[] = analysis.newDependencies ?? []
  return (
    <Section heading={t('這次的變化', 'What this change did')}>
      <h3>{t(`新增或擴大的循環（${introduced.length}）`, `Cycles added or grown (${introduced.length})`)}</h3>
      {introduced.length ? (
        <ul className="ad-cycles">
          {introduced.map(({level, cycle}) => (
            <li key={`${level}-${cycle.members.join('\n')}`} className="ad-analysis-level" data-change="added">
              <span className="ad-analysis-tag">{levelWords()[level]}</span>
              <ul>
                <CycleRow cycle={cycle} level={level} naming={naming} />
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ad-analysis-none">{t('沒有新增循環', 'No cycle added')}</p>
      )}
      {resolved ? <p className="ad-analysis-good">{t(`解除了 ${resolved} 組循環`, `${resolved} cycles resolved`)}</p> : null}
      <h3>{t('變長或呼叫變多的方法', 'Methods that grew or call more')}</h3>
      <MethodTable methods={analysis.grown ?? []} naming={naming} comparing />
      <h3>{t(`新增的跨命名空間相依（${added.length}）`, `New dependencies between namespaces (${added.length})`)}</h3>
      {added.length ? (
        <ul className="ad-analysis-links">
          {added.map(link => (
            <li key={`${link.from}->${link.to}`} data-change="added">
              <NameButton naming={naming} level="namespace" id={link.from} />
              <span className="ad-cycle-arrow"> → </span>
              <NameButton naming={naming} level="namespace" id={link.to} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="ad-analysis-none">{t('沒有', 'None')}</p>
      )}
    </Section>
  )
}

export function AnalysisView({models, comparing, go}: Props) {
  const source = useMemo<AnalysisSource>(
    () => ({
      code: models.code,
      places: models.structure.types,
      calls: models.flows.steps,
      owner: models.flows.owner,
      entities: new Set(models.database.tablesOfType.keys()),
    }),
    [models],
  )
  const naming = useMemo(() => namingOf(models, source, go), [models, source, go])
  const analysis = useMemo(
    () => analyze(source, comparing, (a, b) => (models.labelOf.get(a) ?? a).localeCompare(models.labelOf.get(b) ?? b)),
    [source, models, comparing],
  )
  const cycleCount = codeLevels.reduce((sum, level) => sum + analysis.cycles[level].length, 0)
  return (
    <div className="ad-analysis" data-projections-content="">
      {comparing ? <Changes analysis={analysis} naming={naming} /> : null}
      <Section heading={t(`循環依賴（${cycleCount}）`, `Dependency cycles (${cycleCount})`)}>
        {codeLevels.map(level => (
          <div key={level} className="ad-analysis-level">
            <h3>
              {levelWords()[level]}（{analysis.cycles[level].length}）
            </h3>
            <CycleList cycles={analysis.cycles[level]} level={level} naming={naming} />
          </div>
        ))}
      </Section>
      <Section heading={`${levelWords().entity}（${analysis.cycles.entity.length}）`} open={false}>
        <p className="ad-analysis-none">
          {t(
            '對應到資料表的型別互相導覽（例如 EF Core 的雙向導覽屬性），通常是 ORM 的正常寫法，所以不算在上面的型別循環裡。',
            'Types mapped to tables that navigate to each other, such as EF Core navigations both ways, are usual for an ORM, so the type cycles above leave them out.',
          )}
        </p>
        <CycleList cycles={analysis.cycles.entity} level="entity" naming={naming} />
      </Section>
      <Section heading={t('方法', 'Methods')}>
        <p className="ad-analysis-none">
          {t(
            `共 ${analysis.methods.count} 個方法，${analysis.methods.long} 個達 ${longMethodLines} 行以上`,
            `${analysis.methods.count} methods, ${analysis.methods.long} of ${longMethodLines} lines or more`,
          )}
        </p>
        <h3>{t('最長的方法', 'Longest methods')}</h3>
        <MethodTable methods={analysis.longest} naming={naming} comparing={false} />
        <h3>{t('呼叫最多方法的方法', 'Methods calling the most')}</h3>
        <MethodTable methods={analysis.busiest} naming={naming} comparing={false} />
      </Section>
      <Section heading={t('型別', 'Types')}>
        <h3>{t('成員最多的型別', 'Largest types')}</h3>
        <TypeTable types={analysis.largest} naming={naming} />
        <h3>{t('依賴最多型別的型別', 'Types depending on the most')}</h3>
        <TypeTable types={analysis.dependent} naming={naming} />
        <h3>{t('被最多型別依賴的型別', 'Types most depended on')}</h3>
        <TypeTable types={analysis.depended} naming={naming} />
      </Section>
      <Section heading={t('命名空間的耦合', 'Namespace coupling')}>
        <p className="ad-analysis-none">
          {t(
            '被依賴（Ca）多又不穩定（I = Ce ÷ (Ca + Ce) 接近 1）的命名空間，改動時影響面最大。',
            'A namespace many depend on (Ca) that is itself unstable (I = Ce ÷ (Ca + Ce) near 1) spreads its changes furthest.',
          )}
        </p>
        <table className="ad-analysis-table">
          <thead>
            <tr>
              <th>{t('命名空間', 'Namespace')}</th>
              <th>Ca</th>
              <th>Ce</th>
              <th>I</th>
            </tr>
          </thead>
          <tbody>
            {analysis.namespaces.map(each => (
              <tr key={each.key}>
                <td>
                  <NameButton naming={naming} level="namespace" id={each.key} />
                </td>
                <td>{each.ca}</td>
                <td>{each.ce}</td>
                <td>{each.instability.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  )
}
