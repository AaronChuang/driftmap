// The dependencies of each level the analysis finds cycles in: between projects, namespaces, types, entities and
// methods, and the type relationships each dependency between projects or namespaces comes from.
import type {Link} from './cycles.js'
import type {Model, TypeEdge} from './model-types.js'

/** Where a cycle is: between projects, namespaces, types, methods, or entities (types mapped to tables). */
export type Level = 'project' | 'namespace' | 'type' | 'method' | 'entity'

export const levels: readonly Level[] = ['project', 'namespace', 'type', 'method', 'entity']

/** Where each type is, and each method's calls, besides the code model's types and their relationships. */
export interface AnalysisSource {
  code: Pick<Model, 'types' | 'edges'>
  places: ReadonlyMap<string, {project: string; namespace: string}>
  calls: ReadonlyMap<string, readonly {to: string; kind: string; status: string}[]>
  owner: ReadonlyMap<string, string>
  /** The types mapped to tables, whose navigations to each other an ORM expects both ways. */
  entities: ReadonlySet<string>
}

/** A namespace's key: its project and namespace, which a namespace's name alone doesn't tell apart. */
export const namespaceKey = (project: string, namespace: string) => `${project}\n${namespace}`

/** Whether a type relationship is between two entities, which the type level leaves to the entity level. */
const betweenEntities = (edge: TypeEdge, entities: ReadonlySet<string>) => entities.has(edge.from) && entities.has(edge.to)

/** The node of `level` a type is in; none for a type the level doesn't hold. */
function nodeOf({places, entities}: AnalysisSource, level: Level): (type: string) => string | undefined {
  if (level === 'project') return type => places.get(type)?.project
  if (level === 'namespace') {
    return type => {
      const place = places.get(type)
      return place ? namespaceKey(place.project, place.namespace) : undefined
    }
  }
  if (level === 'entity') return type => (entities.has(type) ? type : undefined)
  return type => type
}

/** The type relationships of a level, each by the nodes of the level its types are in. */
function edgesOf(source: AnalysisSource, level: Level): {edge: TypeEdge; from: string; to: string}[] {
  const node = nodeOf(source, level)
  return source.code.edges.flatMap(edge => {
    if (level === 'type' && betweenEntities(edge, source.entities)) return []
    const from = node(edge.from)
    const to = node(edge.to)
    const crossing = from !== to || level === 'type' || level === 'entity'
    return from !== undefined && to !== undefined && crossing ? [{edge, from, to}] : []
  })
}

/** The type relationships a dependency between two nodes of `level` comes from, those a comparison removed left out. */
export function viaOf(source: AnalysisSource, level: Level, from: string, to: string): TypeEdge[] {
  return edgesOf(source, level)
    .filter(each => each.from === from && each.to === to && each.edge.status !== 'removed')
    .map(each => each.edge)
}

/** Each level's dependencies: methods' calls, types' relationships, and those between namespaces and projects. */
export function linksOf(source: AnalysisSource): Record<Level, Link[]> {
  const {calls} = source
  const between = (level: Level) => edgesOf(source, level).map(({edge, from, to}) => ({from, to, status: edge.status}))
  return {
    project: between('project'),
    namespace: between('namespace'),
    type: between('type'),
    entity: between('entity'),
    method: [...calls].flatMap(([from, steps]) =>
      steps.flatMap(step => (step.kind === 'calls' ? [{from, to: step.to, status: step.status}] : [])),
    ),
  }
}
