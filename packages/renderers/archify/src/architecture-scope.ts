// What each box of an architecture diagram stands for at a scope: which component a type belongs to, and its label.
import type {ArchitectureModel, Component, Scope} from './architecture-model.js'
import {describeService, projectsKey} from './architecture-services.js'
import {namespaceLabelParts} from './constants.js'
import {t} from './words.js'

/** The component a type belongs to at `scope`: its service, its project, its namespace, or itself. */
export function keyOfType(model: ArchitectureModel, scope: Scope, type: string): string | undefined {
  const info = model.types.get(type)
  if (!info) return undefined
  if (scope.level === 'projects') return projectsKey(scope.service, info)
  if (info.project !== scope.project) return `project:${info.project}`
  if (scope.level === 'project' || info.namespace !== scope.namespace) return `namespace:${info.namespace}`
  return `type:${type}`
}

/**
 * The card of a drawing (`keys`, each card's component) that holds a type: its own, else its project's or namespace's,
 * else the box of the rest of the scope's components or of those elsewhere; none where no box holds it.
 */
export function cardHolding(model: ArchitectureModel, scope: Scope, keys: ReadonlyMap<string, string>, type: string): string | undefined {
  const key = keyOfType(model, scope, type)
  if (!key) return undefined
  const cardOf = (wanted: string) => [...keys].find(([, each]) => each === wanted)?.[0]
  return cardOf(key) ?? cardOf(isInner(scope, key) ? 'rest' : 'elsewhere')
}

/** Whether a component is what `scope` is about rather than something it reaches. */
export function isInner(scope: Scope, key: string): boolean {
  if (key === 'rest') return true
  if (scope.level === 'projects') return key.startsWith('project:') || (!scope.service && key.startsWith('service:'))
  if (scope.level === 'project') return key.startsWith('namespace:')
  return key.startsWith('type:')
}

/**
 * A project by a short name: a C# project's file name, else the folder its build file is in (`ClientApp` for
 * `src/Web/ClientApp/tsconfig.json`); the whole path is its title where it is shown.
 */
export function projectLabel(project: string): string {
  // A project whose build file is at the repository's root (`pom.xml`), or a model of the whole repository (`.`).
  if (!project.includes('/') && !project.endsWith('.csproj')) return t('根目錄', '(root)')
  if (project.endsWith('.csproj')) return (project.split('/').at(-1) ?? project).replace(/\.csproj$/u, '')
  // The folder the build file is in: the path's last part before the file.
  return project.split('/').slice(0, -1).at(-1) ?? project
}

/** The language a project is in, by its build file; none where the file doesn't say. */
export function projectLanguage(project: string): string | undefined {
  const file = project.split('/').at(-1) ?? project
  if (file.endsWith('.csproj')) return 'C#'
  if (/^tsconfig.*\.json$/u.test(file)) return 'TS'
  if (file === 'pom.xml' || file.startsWith('build.gradle')) return 'Java'
  if (file === 'pyproject.toml' || file === 'setup.py') return 'Python'
  if (file === 'go.mod') return 'Go'
  return undefined
}

/** A namespace by its last two parts: `Shop.Api.Services` reads `Api.Services`, `src/app/core` reads `app/core`. */
export function namespaceLabel(namespace: string): string {
  const parts = namespace.split(/[./]/u).filter(Boolean)
  if (parts.length <= namespaceLabelParts) return namespace
  const separator = namespace.includes('/') ? '/' : '.'
  return `…${separator}${parts.slice(-namespaceLabelParts).join(separator)}`
}

/**
 * A namespace by what it adds to its project's name: `Shop.Api.Services` in `Shop.Api` reads `Services`, `web/src/app`
 * in `web` reads `src/app`; one that doesn't start with it by its last two parts.
 */
export function relativeNamespace(project: string, namespace: string): string {
  const prefix = projectLabel(project)
  const rest = namespace.slice(prefix.length)
  if (namespace.startsWith(prefix) && /^[./]./u.test(rest)) return rest.slice(1)
  return namespaceLabel(namespace)
}

/** A component's box as `key` names it at `scope`: its kind, label, where it leads, and whether it is inner. */
export function describe(model: ArchitectureModel, scope: Scope, key: string, type?: string): Omit<Component, 'changed' | 'size'> {
  if (key === 'database') return {key, type: 'database', label: t('資料庫', 'Database'), inner: false}
  if (key.startsWith('external:')) return {key, type: 'external', label: key.slice('external:'.length), inner: false}
  const inner = isInner(scope, key)
  if (key.startsWith('service:') || key.startsWith('infra:')) return describeService(model, key, inner)
  if (key.startsWith('loose:')) {
    const project = key.slice('loose:'.length)
    const drill = {scope: {level: 'project', project}} as const
    return {key, type: kindOf(project), label: projectLabel(project), sublabel: t('不在服務中', 'No service'), inner, drill}
  }
  if (key.startsWith('project:')) {
    const project = key.slice('project:'.length)
    return {key, type: kindOf(project), label: projectLabel(project), inner, drill: {scope: {level: 'project', project}}}
  }
  const project = scope.level === 'projects' ? '' : scope.project
  if (key.startsWith('namespace:')) {
    const namespace = key.slice('namespace:'.length)
    return {
      key,
      type: kindOf(project),
      label: namespaceLabel(namespace),
      ...(inner ? {} : {sublabel: projectLabel(project)}),
      inner,
      drill: {scope: {level: 'namespace', project, namespace}},
    }
  }
  const id = type ?? key.slice('type:'.length)
  const kind = model.byId.get(id)?.data.typeKind
  return {
    key,
    type: kindOf(project),
    label: model.byId.get(id)?.label ?? id,
    ...(typeof kind === 'string' ? {sublabel: kind} : {}),
    inner,
    drill: {type: id},
  }
}

function kindOf(project: string): string {
  return project.endsWith('.csproj') ? 'backend' : 'frontend'
}
