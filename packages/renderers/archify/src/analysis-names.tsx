// How the analysis tab names the nodes of each level, opens them, and tells what a dependency between them comes from.
import {levels, viaOf, type AnalysisSource, type Level} from './analysis.js'
import {projectLabel, projectLanguage, relativeNamespace} from './architecture-scope.js'
import type {RelationshipKind, TypeEdge} from './model-types.js'
import type {Models} from './view-models.js'
import {picking, scoping, type Change} from './view-state.js'
import {t} from './words.js'

/** What a node of each level is called, where it is, and where a click on it goes. */
export interface Naming {
  name: (level: Level, id: string) => string
  title: (level: Level, id: string) => string
  open: (level: Level, id: string) => void
  /** The type relationships a dependency between two nodes of a level comes from. */
  via: (level: Level, from: string, to: string) => TypeEdge[]
}

export const levelWords = (): Record<Level, string> => ({
  project: t('專案之間', 'Between projects'),
  namespace: t('命名空間／資料夾之間', 'Between namespaces and folders'),
  type: t('型別之間', 'Between types'),
  method: t('方法的遞迴呼叫', 'Recursive method calls'),
  entity: t('資料實體之間的導覽', 'Navigations between entities'),
})

export const kindLabels = (): Record<RelationshipKind, string> => ({
  inheritance: t('繼承', 'inherits'),
  realization: t('實作', 'implements'),
  association: t('欄位／屬性', 'field or property'),
  dependency: t('使用', 'uses'),
})

/** The cycle levels listed together; the entities' navigations, which an ORM expects both ways, are apart. */
export const codeLevels = levels.filter(level => level !== 'entity')

/** How each level's nodes are named and opened. */
export function namingOf({code, flows, labelOf}: Models, source: AnalysisSource, go: (change: Change) => void): Naming {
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
export function ProjectTag({id}: {id: string}) {
  const [project = ''] = id.split('\n')
  const language = projectLanguage(project)
  return (
    <span className="ad-analysis-project" title={project}>
      {projectLabel(project)}
      {language ? ` · ${language}` : ''}
    </span>
  )
}

/** Whether a level's nodes open in the architecture, leaving the analysis, rather than in the details beside it. */
export const opensArchitecture = (level: Level) => level === 'project' || level === 'namespace'

/**
 * A name that opens what it names: a type or method in the details beside the analysis; a project or namespace in the
 * architecture, which leaves the analysis and so says so on the button.
 */
export function NameButton({naming, level, id}: {naming: Naming; level: Level; id: string}) {
  return (
    <button type="button" className="ad-analysis-name" title={naming.title(level, id)} onClick={() => naming.open(level, id)}>
      {naming.name(level, id)}
      {level === 'namespace' ? <ProjectTag id={id} /> : null}
      {opensArchitecture(level) ? <span className="ad-analysis-where">{t('架構圖 ›', 'Architecture ›')}</span> : null}
    </button>
  )
}
