// The model's structure beside the diagrams: the projects, a project's namespaces and a namespace's types, open along
// the way to the scope, so where the reader is shows among its neighbours. A project or namespace chosen becomes the
// scope; a type opens its class diagram.
import {useEffect, useId, useRef, useState, type FocusEvent} from 'react'
import {childrenOf, type ArchitectureModel, type Child, type Scope} from './architecture.js'
import {projectLanguage, relativeNamespace} from './architecture-scope.js'
import {serviceOfScope} from './architecture-services.js'
import {Name} from './name.js'
import {onTreeKey} from './tree-keys.js'
import {scoping, showingClass, type Change} from './view-state.js'
import {nounCount, t} from './words.js'

/** Whether a node is on the way to the scope: its service, its project, or its namespace in that project. */
function onPath(structure: ArchitectureModel, scope: Scope, child: Child): boolean {
  if (!('scope' in child.drill)) return false
  const at = child.drill.scope
  if (at.level === 'projects') return at.service !== undefined && at.service === serviceOfScope(structure.projectService, scope)
  if (scope.level === 'projects') return false
  if (at.level === 'project') return at.project === scope.project
  return scope.level === 'namespace' && at.project === scope.project && at.namespace === scope.namespace
}

/** Whether a node is the scope itself. */
function isScope(structure: ArchitectureModel, scope: Scope, child: Child): boolean {
  if (!('scope' in child.drill)) return false
  const at = child.drill.scope
  return at.level === scope.level && onPath(structure, scope, child)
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
  /** Whether this is a comparison, whose changed nodes say how many of what they count changed. */
  comparing: boolean
  /** The nodes the reader opened or closed against their default, by key. */
  toggled: ReadonlySet<string>
  toggle: (key: string) => void
  /** The row the tree's one tab stop is on, by its path; none for the scope's row. */
  active: string | null
  setActive: (path: string) => void
  /** Closes a row; the tab stop moves to it when it was on a row the row holds, which closing hides. */
  close: (key: string, path: string, hidesStop: boolean) => void
  go: (change: Change) => void
}

/** The root row's path: all projects. */
const rootPath = 'root'

/** Makes a row the tree's tab stop when focus lands on it or on a control in it, not on a row it holds. */
const focusing = (path: string, setActive: (path: string) => void) => (event: FocusEvent<HTMLDivElement>) => {
  if (event.target instanceof Element && event.target.closest('[role="treeitem"]') === event.currentTarget) setActive(path)
}

/** Whether a row holds the tab stop below it: the row focus was last on, or else the scope's (when the scope is inside it). */
const holdsStop = (active: string | null, path: string, scopeInside: boolean) =>
  active === null ? scopeInside : active.startsWith(`${path}>`)

/** Whether a row is the tree's tab stop: the row focus was last on, else the scope's. */
const tabStop = (active: string | null, path: string, current: boolean) => (active === null ? current : active === path)

/**
 * A node and, when open, the nodes it holds; `prefix` is what its name shares with its siblings, left out. The row is
 * the tree item (the tab stop and what the keys move between); its toggle and name stay for the pointer, out of the tab
 * order, and the keys reach them (see tree-keys.ts).
 */
function Node({child, depth, prefix, path, context}: {child: Child; depth: number; prefix: string; path: string; context: TreeContext}) {
  const {structure, scope, comparing, toggled, toggle, active, setActive, close, go} = context
  const id = useId()
  const holds = 'scope' in child.drill
  const along = onPath(structure, scope, child)
  const open = holds && along !== toggled.has(child.key)
  const current = isScope(structure, scope, child)
  const changed = holds && comparing && child.changedTypes > 0
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={current}
      aria-expanded={holds ? open : undefined}
      aria-labelledby={changed ? `${id}-name ${id}-changed` : `${id}-name`}
      tabIndex={tabStop(active, path, current) ? 0 : -1}
      onFocus={focusing(path, setActive)}
    >
      <div className="ad-tree-row" style={{paddingInlineStart: `${depth}rem`}} data-current={current ? '' : undefined}>
        {holds ? (
          <button
            type="button"
            className="ad-tree-toggle"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => (open ? close(child.key, path, holdsStop(active, path, along && !current)) : toggle(child.key))}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="ad-tree-toggle" aria-hidden="true" />
        )}
        <button
          type="button"
          id={`${id}-name`}
          className="ad-tree-name"
          tabIndex={-1}
          aria-current={current ? 'location' : undefined}
          title={wholeName(child)}
          onClick={() => go('scope' in child.drill ? scoping(child.drill.scope) : showingClass(child.drill.type))}
        >
          <Name text={labelOf(child).slice(prefix.length)} />
        </button>
        {'scope' in child.drill && child.drill.scope.level === 'project' ? <Language project={child.drill.scope.project} /> : null}
        {holds ? (
          <span className="ad-tree-count" title={t(`${child.types} 個型別`, nounCount(child.types, 'type', 'types'))}>
            {child.types}
          </span>
        ) : null}
        {changed ? (
          <Changed
            id={`${id}-changed`}
            count={child.changedTypes}
            title={t(`${child.changedTypes} 個型別有變更`, `${nounCount(child.changedTypes, 'type', 'types')} changed`)}
          />
        ) : null}
      </div>
      {open && 'scope' in child.drill ? <Children scope={child.drill.scope} depth={depth + 1} path={path} context={context} /> : null}
    </div>
  )
}

/**
 * How many of what a row counts changed, after its count, as the diagram tabs say it (`∼2`, U+223C, which unlike `~` doesn't read as a minus at the small size): in the hue of a change
 * and with its sign, so it never rests on colour alone. Nothing when none changed.
 */
function Changed({id, count, title}: {id: string; count: number; title: string}) {
  if (!count) return null
  return (
    <span id={id} className="ad-tree-changed" data-change-hue="modified" title={title} aria-label={title}>
      ∼{count}
    </span>
  )
}

/** A project's language, as a tag beside its name. */
function Language({project}: {project: string}) {
  const language = projectLanguage(project)
  return language ? <span className="ad-tree-language">{language}</span> : null
}

/** What a scope holds, without the part of their names they all share (each name's title is whole). */
function Children({scope, depth, path, context}: {scope: Scope; depth: number; path: string; context: TreeContext}) {
  const children = childrenOf(context.structure, scope, false)
  const prefix = sharedPrefix(children.map(labelOf))
  return (
    <div role="group">
      {children.map(each => (
        <Node key={each.key} child={each} depth={depth} prefix={prefix} path={`${path}>${each.key}`} context={context} />
      ))}
    </div>
  )
}

interface TreeProps {
  structure: ArchitectureModel
  scope: Scope
  comparing: boolean
  go: (change: Change) => void
}

export function StructureTree({structure, scope, comparing, go, folded = false}: TreeProps & {folded?: boolean}) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) =>
    setToggled(current => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  // The row focus was last on, for the scope it was on: a new scope puts the tab stop back on the scope's row.
  const [focused, setFocused] = useState<{path: string; scope: Scope} | null>(null)
  const active = focused?.scope === scope ? focused.path : null
  const setActive = (path: string) => setFocused({path, scope})
  const close = (key: string, path: string, hidesStop: boolean) => {
    toggle(key)
    if (hidesStop) setActive(path)
  }
  const id = useId()
  const tree = useRef<HTMLDivElement>(null)
  // The scope's node in view whenever the scope moves.
  useEffect(() => {
    tree.current?.querySelector('[aria-current="location"]')?.scrollIntoView({block: 'nearest'})
  }, [scope])
  const projects = childrenOf(structure, {level: 'projects'}, false)
  const context = {structure, scope, comparing, toggled, toggle, active, setActive, close, go}
  const atRoot = scope.level === 'projects' && !scope.service
  const changedProjects = comparing ? projects.filter(project => project.changed).length : 0
  return (
    // Folded on the tabs that read the whole model, where a scope changes nothing; open wherever it does. Each tab kind
    // starts its own way, and the reader's toggle holds until the kind changes.
    <details className="ad-tree" key={folded ? 'folded' : 'open'} open={!folded}>
      <summary>{t('結構', 'Structure')}</summary>
      <div
        ref={tree}
        className="ad-tree-items"
        role="tree"
        aria-label={t('結構', 'Structure')}
        // The rows are the tab stops; the tree itself only takes the keys they send.
        tabIndex={-1}
        onKeyDown={onTreeKey}
      >
        <div
          role="treeitem"
          aria-level={1}
          aria-selected={atRoot}
          aria-labelledby={changedProjects ? `${id}-name ${id}-changed` : `${id}-name`}
          tabIndex={tabStop(active, rootPath, atRoot) ? 0 : -1}
          onFocus={focusing(rootPath, setActive)}
        >
          <div className="ad-tree-row" data-current={atRoot ? '' : undefined}>
            <span className="ad-tree-toggle" aria-hidden="true" />
            <button
              type="button"
              id={`${id}-name`}
              className="ad-tree-name ad-tree-root"
              tabIndex={-1}
              aria-current={atRoot ? 'location' : undefined}
              onClick={() => go(scoping({level: 'projects'}))}
            >
              {t('全部專案', 'All projects')}
            </button>
            <span className="ad-tree-count" title={t(`${projects.length} 個專案`, nounCount(projects.length, 'project', 'projects'))}>
              {projects.length}
            </span>
            <Changed
              id={`${id}-changed`}
              count={changedProjects}
              title={t(`${changedProjects} 個專案有變更`, `${nounCount(changedProjects, 'project', 'projects')} changed`)}
            />
          </div>
        </div>
        {projects.map(child => (
          <Node key={child.key} child={child} depth={0} prefix="" path={child.key} context={context} />
        ))}
      </div>
    </details>
  )
}
