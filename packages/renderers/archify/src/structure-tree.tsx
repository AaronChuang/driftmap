// The model's structure beside the diagrams: the projects, a project's namespaces and a namespace's types, open along
// the way to the scope, so where the reader is shows among its neighbours. A project or namespace chosen becomes the
// scope; a type opens its class diagram.
import {useEffect, useRef, useState} from 'react'
import {childrenOf, type ArchitectureModel, type Child, type Scope} from './architecture.js'
import {projectLanguage, relativeNamespace} from './architecture-scope.js'
import {Name} from './name.js'
import {scoping, showingClass, type Change} from './view-state.js'
import {t} from './words.js'

/** Whether a node is on the way to the scope: its project, or its namespace in that project. */
function onPath(scope: Scope, child: Child): boolean {
  if (!('scope' in child.drill) || scope.level === 'projects') return false
  const at = child.drill.scope
  if (at.level === 'project') return at.project === scope.project
  return at.level === 'namespace' && scope.level === 'namespace' && at.project === scope.project && at.namespace === scope.namespace
}

/** Whether a node is the scope itself. */
function isScope(scope: Scope, child: Child): boolean {
  if (!('scope' in child.drill)) return false
  const at = child.drill.scope
  return at.level === scope.level && onPath(scope, child)
}

/** A node's name: a namespace's relative to its project. */
function labelOf(child: Child): string {
  const drill = child.drill
  return 'scope' in drill && drill.scope.level === 'namespace' ? relativeNamespace(drill.scope.project, drill.scope.namespace) : child.label
}

/** A node's whole name: a project's build file, a namespace in full, a type's name. */
function wholeName(child: Child): string {
  const drill = child.drill
  if (!('scope' in drill)) return child.label
  if (drill.scope.level === 'project') return drill.scope.project
  return drill.scope.level === 'namespace' ? drill.scope.namespace : child.label
}

/** The leading folders or namespace parts every name shares (`src/app/pages/`), which the tree says once above them. */
function sharedPrefix(names: readonly string[]): string {
  if (names.length < 2) return ''
  const parts = names.map(name => name.split(/(?<=[./])/u))
  const first = parts[0] ?? []
  // Each name keeps its last part, so none is left empty.
  const sharedAt = (index: number) => parts.every(each => each.length > index + 1 && each[index] === first[index])
  const count = first.findIndex((_, index) => !sharedAt(index))
  return first.slice(0, count === -1 ? first.length - 1 : count).join('')
}

interface TreeContext {
  structure: ArchitectureModel
  scope: Scope
  /** The nodes the reader opened or closed against their default, by key. */
  toggled: ReadonlySet<string>
  toggle: (key: string) => void
  go: (change: Change) => void
}

/** A node and, when open, the nodes it holds; `prefix` is what its name shares with its siblings, left out. */
function Node({child, depth, prefix, context}: {child: Child; depth: number; prefix: string; context: TreeContext}) {
  const {scope, toggled, toggle, go} = context
  const holds = 'scope' in child.drill
  const open = holds && onPath(scope, child) !== toggled.has(child.key)
  const current = isScope(scope, child)
  return (
    <li>
      <div className="ad-tree-row" style={{paddingInlineStart: `${depth}rem`}} data-current={current ? '' : undefined}>
        {holds ? (
          <button
            type="button"
            className="ad-tree-toggle"
            aria-expanded={open}
            aria-label={open ? t('收合', 'Collapse') : t('展開', 'Expand')}
            onClick={() => toggle(child.key)}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="ad-tree-toggle" aria-hidden="true" />
        )}
        <button
          type="button"
          className="ad-tree-name"
          aria-current={current ? 'location' : undefined}
          title={wholeName(child)}
          onClick={() => go('scope' in child.drill ? scoping(child.drill.scope) : showingClass(child.drill.type))}
        >
          <Name text={labelOf(child).slice(prefix.length)} />
        </button>
        {'scope' in child.drill && child.drill.scope.level === 'project' ? <Language project={child.drill.scope.project} /> : null}
        {holds ? (
          <span className="ad-tree-count" title={t(`${child.types} 個型別`, `${child.types} types`)}>
            {child.types}
          </span>
        ) : null}
      </div>
      {open && 'scope' in child.drill ? <Children scope={child.drill.scope} depth={depth + 1} context={context} /> : null}
    </li>
  )
}

/** A project's language, as a tag beside its name. */
function Language({project}: {project: string}) {
  const language = projectLanguage(project)
  return language ? <span className="ad-tree-language">{language}</span> : null
}

/** What a scope holds, without the part of their names they all share (each name's title is whole). */
function Children({scope, depth, context}: {scope: Scope; depth: number; context: TreeContext}) {
  const children = childrenOf(context.structure, scope, false)
  const prefix = sharedPrefix(children.map(labelOf))
  return (
    <ul>
      {children.map(each => (
        <Node key={each.key} child={each} depth={depth} prefix={prefix} context={context} />
      ))}
    </ul>
  )
}

export function StructureTree({structure, scope, go}: {structure: ArchitectureModel; scope: Scope; go: (change: Change) => void}) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) =>
    setToggled(current => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const tree = useRef<HTMLUListElement>(null)
  // The scope's node in view whenever the scope moves.
  useEffect(() => {
    tree.current?.querySelector('[aria-current="location"]')?.scrollIntoView({block: 'nearest'})
  }, [scope])
  const projects = childrenOf(structure, {level: 'projects'}, false)
  const context = {structure, scope, toggled, toggle, go}
  return (
    <details className="ad-tree" open>
      <summary>{t('結構', 'Structure')}</summary>
      <ul ref={tree}>
        <li>
          <div className="ad-tree-row" data-current={scope.level === 'projects' ? '' : undefined}>
            <span className="ad-tree-toggle" aria-hidden="true" />
            <button
              type="button"
              className="ad-tree-name"
              aria-current={scope.level === 'projects' ? 'location' : undefined}
              onClick={() => go(scoping({level: 'projects'}))}
            >
              {t('全部專案', 'All projects')}
            </button>
            <span className="ad-tree-count" title={t(`${projects.length} 個專案`, `${projects.length} projects`)}>
              {projects.length}
            </span>
          </div>
        </li>
        {projects.map(child => (
          <Node key={child.key} child={child} depth={0} prefix="" context={context} />
        ))}
      </ul>
    </details>
  )
}
