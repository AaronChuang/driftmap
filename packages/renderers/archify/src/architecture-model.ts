// A code model at three depths, for the architecture diagrams: the projects (in the services a repository deploys,
// when it declares any), the namespaces of one project and the types of one namespace, with every call, request,
// statement and outside contact between them.
import {linksOf, type Link} from './architecture-links.js'
import {deploymentOf, type ServiceInfo, type ServiceLink} from './architecture-services.js'
import type {Row} from './model.js'

/**
 * What an architecture diagram shows: all projects (as the services they are built in, where the repository deploys
 * any) or one service's, one project's namespaces, or one namespace's types.
 */
export type Scope =
  | {level: 'projects'; service?: string | undefined}
  | {level: 'project'; project: string}
  | {level: 'namespace'; project: string; namespace: string}

/** Where a component leads: a deeper scope, or a type's class diagram. */
export type Drill = {scope: Scope} | {type: string}

export interface TypeInfo {
  project: string
  namespace: string
  changed: boolean
  /** The service its project is built in. */
  service?: string | undefined
}

export interface ArchitectureModel {
  byId: Map<string, Row>
  /** The type that declares each member. */
  owner: Map<string, string>
  types: Map<string, TypeInfo>
  /** Every call, request, statement, entity write and outside contact, from the element that makes it. */
  links: Link[]
  /** The services the repository deploys, by name. */
  services: Map<string, ServiceInfo>
  /** The connections between services their deployments declare. */
  connects: ServiceLink[]
  /** The service each project is built in. */
  projectService: Map<string, string>
}

/** A box of an architecture diagram: a project, namespace or type, the database, an outside service, or the rest. */
export interface Component {
  key: string
  type: string
  label: string
  sublabel?: string | undefined
  inner: boolean
  changed: boolean
  drill?: Drill | undefined
  size: number
}

export function buildArchitectureModel(entities: readonly Row[], relationships: readonly Row[]): ArchitectureModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const owner = new Map<string, string>()
  for (const row of relationships) {
    if (row.kind === 'contains' && row.from && row.to && byId.get(row.to)?.kind === 'member') owner.set(row.to, row.from)
  }
  const types = new Map<string, TypeInfo>()
  for (const row of entities) {
    if (row.kind !== 'type' || row.data.stub === true || typeof row.data.project !== 'string') continue
    types.set(row.id, {project: row.data.project, namespace: namespaceOf(row), changed: row.status !== 'unchanged'})
  }
  for (const [member, type] of owner) {
    const info = types.get(type)
    if (info && byId.get(member)?.status !== 'unchanged') info.changed = true
  }
  const deployment = deploymentOf(entities, relationships, types)
  for (const info of types.values()) info.service = deployment.projectService.get(info.project)
  return {byId, owner, types, links: linksOf(byId, relationships), ...deployment}
}

/** A C# type's namespace, or the folder of a TypeScript type's file. */
function namespaceOf(row: Row): string {
  const namespace = typeof row.data.namespace === 'string' ? row.data.namespace : ''
  if (String(row.data.project).endsWith('.csproj')) return namespace || '(global)'
  return namespace.includes('/') ? namespace.slice(0, namespace.lastIndexOf('/')) : namespace || '(root)'
}
