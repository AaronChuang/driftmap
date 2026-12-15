// What a scope holds one level down, for the list beside the diagram, and the breadcrumb down to it.
import type {ArchitectureModel, Drill, Scope, TypeInfo} from './architecture-model.js'
import {describe, keyOfType, projectLabel, relativeNamespace} from './architecture-scope.js'
import {serviceOfScope} from './architecture-services.js'
import {t} from './words.js'

export interface Child {
  key: string
  label: string
  /** Its project, for a namespace; its kind, for a type. */
  detail: string
  types: number
  /** How many of its types changed, in a comparison. */
  changedTypes: number
  changed: boolean
  drill: Drill
}

/** What `scope` holds, one level down: its services or projects, namespaces or types, changed ones first in a comparison. */
export function childrenOf(model: ArchitectureModel, scope: Scope, comparing: boolean): Child[] {
  const children = new Map<string, Child>()
  for (const [type, info] of model.types) {
    if (scope.level === 'projects' && scope.service !== undefined && info.service !== scope.service) continue
    if (scope.level !== 'projects' && info.project !== scope.project) continue
    if (scope.level === 'namespace' && info.namespace !== scope.namespace) continue
    const key = childKey(model, scope, info, type)
    const known = children.get(key)
    if (known) {
      known.types++
      known.changedTypes += Number(info.changed)
      known.changed ||= info.changed
      continue
    }
    const described = describe(model, scope, key, type)
    children.set(key, {
      key,
      label: described.label,
      detail: childDetail(scope, described.sublabel, info),
      types: 1,
      changedTypes: Number(info.changed),
      changed: info.changed,
      drill: described.drill ?? {type},
    })
  }
  return [...children.values()].toSorted(
    (a, b) => (comparing ? Number(b.changed) - Number(a.changed) : 0) || a.label.localeCompare(b.label),
  )
}

function childKey(model: ArchitectureModel, scope: Scope, info: TypeInfo, type: string): string {
  if (scope.level === 'projects') return keyOfType(model, scope, type) ?? `project:${info.project}`
  if (scope.level === 'project') return `namespace:${info.namespace}`
  return `type:${type}`
}

function childDetail(scope: Scope, sublabel: string | undefined, info: TypeInfo): string {
  if (scope.level === 'namespace') return sublabel ?? ''
  if (scope.level === 'project') return info.namespace
  return !scope.service && info.service ? (sublabel ?? '') : info.project
}

/**
 * The scopes from all projects down to `scope`, for a breadcrumb: through the service it is in, where `projectService`
 * says, and a namespace named relative to its project.
 */
export function trailOf(scope: Scope, projectService?: ReadonlyMap<string, string>): {scope: Scope; label: string}[] {
  const trail: {scope: Scope; label: string}[] = [{scope: {level: 'projects'}, label: t('全部專案', 'All projects')}]
  const service = serviceOfScope(projectService ?? new Map<string, string>(), scope)
  if (service) trail.push({scope: {level: 'projects', service}, label: service})
  if (scope.level !== 'projects') trail.push({scope: {level: 'project', project: scope.project}, label: projectLabel(scope.project)})
  if (scope.level === 'namespace') trail.push({scope, label: relativeNamespace(scope.project, scope.namespace)})
  return trail
}
