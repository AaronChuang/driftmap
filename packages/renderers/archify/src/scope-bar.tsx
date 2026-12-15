// Where the reader is, above every diagram: back and forward (also from the keyboard), the scope from all projects down with each level's
// neighbours a click away, what the diagram centres on, and the diagrams, each with how much of it the scope holds.
import {useEffect, useRef, type ReactNode} from 'react'
import {childrenOf, trailOf, type Child, type Scope} from './architecture.js'
import {relativeNamespace} from './architecture-scope.js'
import {DiagramNav, diagrams} from './diagram-nav.js'
import type {Count} from './scope.js'
import type {Models} from './view-models.js'
import {centreName, describePlace} from './view-places.js'
import {placeOf, scoping, showingClass, type Change, type Place, type Tab, type ViewAction, type ViewState} from './view-state.js'
import {t} from './words.js'

const diagramLabel = (tab: Tab) => diagrams.find(each => each.tab === tab)?.label ?? tab

/** A child's name in a menu: a namespace's relative to its project. */
function childLabel(child: Child): string {
  const drill = child.drill
  return 'scope' in drill && drill.scope.level === 'namespace' ? relativeNamespace(drill.scope.project, drill.scope.namespace) : child.label
}

/** Where choosing a child goes: a scope, in the diagram shown; a type, to its class diagram. */
const goingTo = (child: Child): Change => ('scope' in child.drill ? scoping(child.drill.scope) : showingClass(child.drill.type))

/** A level's other choices, opened from the ▾ beside it. */
function LevelMenu({
  label,
  choices,
  current,
  go,
}: {
  label: string
  choices: readonly Child[]
  current?: string | undefined
  go: (change: Change) => void
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const close = () => {
    if (menu.current) menu.current.open = false
  }
  if (!choices.length) return null
  return (
    <details ref={menu} className="ad-level-menu">
      <summary aria-label={label} title={label}>
        ▾
      </summary>
      <ul>
        {choices.map(child => (
          <li key={child.key}>
            <button
              type="button"
              aria-current={child.key === current ? 'location' : undefined}
              title={child.label}
              onClick={() => {
                close()
                go(goingTo(child))
              }}
            >
              {childLabel(child)}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The key the level above lists a scope by. */
function keyOf(scope: Scope): string | undefined {
  if (scope.level === 'projects') return scope.service ? `service:${scope.service}` : undefined
  if (scope.level === 'project') return `project:${scope.project}`
  return `namespace:${scope.namespace}`
}

/** The scope from all projects down, each level with its neighbours, then a menu of what the scope holds. */
function Trail({models, scope, centre, go}: {models: Models; scope: Scope; centre: string | undefined; go: (change: Change) => void}) {
  const trail = trailOf(scope, models.structure.projectService)
  return (
    <ol className="ad-trail" aria-label={t('位置', 'Location')}>
      {trail.map((step, index) => {
        const last = index === trail.length - 1
        const above = trail[index - 1]
        return (
          <li key={step.label}>
            {last ? (
              <span aria-current={centre ? undefined : 'location'} title={step.label}>
                {step.label}
              </span>
            ) : (
              <button type="button" title={step.label} onClick={() => go(scoping(step.scope))}>
                {step.label}
              </button>
            )}
            {above ? (
              <LevelMenu
                label={t('同一層的其他項目', 'Others at this level')}
                choices={childrenOf(models.structure, above.scope, false)}
                current={keyOf(step.scope)}
                go={go}
              />
            ) : null}
            {last ? <LevelMenu label={t('往下一層', 'A level down')} choices={childrenOf(models.structure, scope, false)} go={go} /> : null}
          </li>
        )
      })}
      {centre ? (
        <li className="ad-trail-centre">
          <span aria-current="location" title={centre}>
            {centre}
          </span>
        </li>
      ) : null}
    </ol>
  )
}

/** What a page that hosts the view itself puts in its scope bar: its own controls first, and its status last. */
export interface Chrome {
  start?: ReactNode
  end?: ReactNode
}

/** Back or forward a place, named by where it goes. */
function Step({place, way, models, onStep}: {place: Place | undefined; way: 'back' | 'forward'; models: Models; onStep: () => void}) {
  const words = way === 'back' ? t('上一步', 'Back') : t('下一步', 'Forward')
  const where = place ? describePlace(models, place, diagramLabel(place.tab)) : undefined
  return (
    <button
      type="button"
      className="ad-step"
      disabled={!place}
      onClick={onStep}
      title={where ? t(`${words}：${where}`, `${words}: ${where}`) : words}
      aria-label={words}
    >
      {way === 'back' ? '‹' : '›'}
    </button>
  )
}

/** What the diagram shown centres on, by name: the type, entry or table it draws around. */
export function centreOf(
  models: Models,
  state: ViewState,
  shown: Pick<Place, 'chosen' | 'entryChosen' | 'tableChosen'>,
): string | undefined {
  // The architecture centres on its scope, and every table is the scope's own.
  const own = state.tab === 'architecture' || state.tab === 'summary' || state.tab === 'analysis'
  if (own || (state.tab === 'erd' && shown.tableChosen === null)) return undefined
  return centreName(models, {...placeOf(state), ...shown}) ?? undefined
}

/** Back and forward from the keyboard: ⌘[ and ⌘] (Ctrl elsewhere), or Alt with the arrows, outside text fields. */
export function useHistoryKeys(dispatch: (action: ViewAction) => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      const command = event.metaKey || event.ctrlKey
      let way: 'back' | 'forward'
      if ((command && event.key === '[') || (event.altKey && event.key === 'ArrowLeft')) way = 'back'
      else if ((command && event.key === ']') || (event.altKey && event.key === 'ArrowRight')) way = 'forward'
      else return
      event.preventDefault()
      dispatch({type: way})
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [dispatch])
}

export function ScopeBar({
  models,
  state,
  comparing,
  counts,
  centre,
  chrome,
  go,
  step,
}: {
  /** What the page around the view puts at the bar's ends (`ArchifyProps.chrome`). */
  chrome?: Chrome | undefined
  models: Models
  state: ViewState
  comparing: boolean
  counts: Partial<Record<Tab, Count>>
  /** What the diagram shown centres on, by name. */
  centre: string | undefined
  go: (change: Change) => void
  step: (way: 'back' | 'forward') => void
}) {
  return (
    <header className="ad-scopebar">
      {chrome?.start}
      <div className="ad-where">
        <Step place={state.history.at(-1)} way="back" models={models} onStep={() => step('back')} />
        <Step place={state.future.at(-1)} way="forward" models={models} onStep={() => step('forward')} />
        <Trail models={models} scope={state.scope} centre={centre} go={go} />
      </div>
      <DiagramNav
        tab={state.tab}
        setTab={tab => go(() => ({tab}))}
        counts={counts}
        comparing={comparing}
        database={models.database.tables.size > 0}
      />
      {chrome?.end}
    </header>
  )
}
