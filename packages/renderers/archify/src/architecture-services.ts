// The services a repository deploys, which the architecture's top level shows: the service each project is built in
// (the one built from the deepest folder holding it), and the connections between services their deployments declare.
import type {ArchitectureModel, Component, Scope, TypeInfo} from './architecture-model.js'
import type {Row} from './model.js'

export interface ServiceInfo {
  name: string
  /** The folder it is built from; none for an image built elsewhere. */
  directory?: string | undefined
  image?: string | undefined
  /** Whether any project is built in it; one without code (a database, a cache) stands outside. */
  code: boolean
}

/** A deployment's connection from one service to another, by their names. */
export interface ServiceLink {
  from: string
  to: string
  protocols: string[]
  status: string
}

export interface Deployment {
  services: Map<string, ServiceInfo>
  connects: ServiceLink[]
  /** The service each project is built in. */
  projectService: Map<string, string>
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The services of `entities` and their connections, each project in `types` placed in its service. */
export function deploymentOf(entities: readonly Row[], relationships: readonly Row[], types: ReadonlyMap<string, TypeInfo>): Deployment {
  const services = new Map<string, ServiceInfo>()
  const names = new Map<string, string>()
  for (const row of entities) {
    if (row.kind !== 'service') continue
    const name = text(row.data.name) ?? row.label
    names.set(row.id, name)
    services.set(name, {name, directory: text(row.data.directory), image: text(row.data.image), code: false})
  }
  const projectService = new Map<string, string>()
  const deepestFirst = (a: ServiceInfo, b: ServiceInfo) => (b.directory?.length ?? 0) - (a.directory?.length ?? 0)
  const folders = [...services.values()].filter(each => each.directory).toSorted(deepestFirst)
  for (const {project} of types.values()) {
    if (projectService.has(project)) continue
    const service = folders.find(({directory}) => project === directory || project.startsWith(`${directory}/`))
    if (!service) continue
    projectService.set(project, service.name)
    service.code = true
  }
  const connects: ServiceLink[] = []
  for (const row of relationships) {
    const from = names.get(row.from ?? '')
    const to = names.get(row.to ?? '')
    if (row.kind !== 'connects' || !from || !to) continue
    const protocols = Array.isArray(row.data.protocols) ? row.data.protocols.filter((each): each is string => typeof each === 'string') : []
    connects.push({from, to, protocols, status: row.status})
  }
  return {services, connects, projectService}
}

/** A service's box: inner (`service:`) when code is built in it, else outer (`infra:`). */
export function serviceKey(services: ReadonlyMap<string, ServiceInfo>, name: string): string {
  return services.get(name)?.code ? `service:${name}` : `infra:${name}`
}

/** The service a scope is in: the one it is, or the one its project is built in. */
export function serviceOfScope(projectService: ReadonlyMap<string, string>, scope: Scope): string | undefined {
  return scope.level === 'projects' ? scope.service : projectService.get(scope.project)
}

/**
 * A type's component among the projects: its service's, outside one service's projects or above them all, else its
 * project's; outside a service's, a project in no service stands outside too (`loose:`).
 */
export function projectsKey(service: string | undefined, info: TypeInfo): string {
  if (!info.service) return service ? `loose:${info.project}` : `project:${info.project}`
  return info.service === service ? `project:${info.project}` : `service:${info.service}`
}

/** A service's box: one with code leads to its projects; one without stands outside, by its image. */
export function describeService(model: ArchitectureModel, key: string, inner: boolean): Omit<Component, 'changed' | 'size'> {
  const name = key.slice(key.indexOf(':') + 1)
  const info = model.services.get(name)
  if (key.startsWith('infra:')) return {key, type: 'external', label: name, ...(info?.image ? {sublabel: info.image} : {}), inner}
  const sublabel = info?.directory
  return {key, type: 'backend', label: name, ...(sublabel ? {sublabel} : {}), inner, drill: {scope: {level: 'projects', service: name}}}
}
