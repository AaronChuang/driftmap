// The architecture diagram's tab: where it is drilled into, what that holds, and its diagram.
import {useEffect, useMemo, useState} from 'react'
import {childrenOf, type ArchitectureModel, type Drill, type FoldedPart, type Scope} from './architecture.js'
import {drawArchitecture, drawingKey, remember, remembered, type ArchitectureDrawing} from './architecture-drawing.js'
import {cardHolding} from './architecture-scope.js'
import {architectureLines, Legend} from './legend.js'
import {DiagramPane} from './pane.js'
import {Notes, type Cards, type PaneCommon} from './view-shared.js'
import {filtered, following, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useArchitectureTab(structure: ArchitectureModel, comparing: boolean, state: ViewState) {
  const {tab, scope} = state
  const children = useMemo(
    () => (tab === 'architecture' ? childrenOf(structure, scope, comparing) : []),
    [tab, structure, scope, comparing],
  )
  const changed = comparing ? children.filter(child => child.changed).length : 0
  const listed = useMemo(
    () =>
      filtered(children, state.children, {
        changed: child => child.changed,
        text: child => `${child.label} ${child.detail}`,
        anyChanged: changed > 0,
      }),
    [children, state.children, changed],
  )
  // The component whose every line is drawn, while the reader stays at the scope it was picked in.
  const [focus, setFocus] = useState<{scope: Scope; key: string}>()
  const focused = focus?.scope === scope ? focus.key : undefined
  // A drawing remembered shows at once; one not yet drawn is drawn once the page has said so, the last one staying
  // up meanwhile, since Archify can take seconds on a crowded level.
  const remembering = drawingKey(scope, comparing, focused)
  const ready = tab === 'architecture' ? remembered(structure, remembering) : undefined
  const [latest, setLatest] = useState<{model: ArchitectureModel; drawing: ArchitectureDrawing}>()
  useEffect(() => {
    if (tab !== 'architecture' || ready) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    // After the next frame is painted, so the page shows that it is drawing before Archify holds it.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        const drawing = drawArchitecture(structure, scope, comparing, focused)
        remember(structure, remembering, drawing)
        setLatest({model: structure, drawing})
      }, 0)
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [tab, structure, scope, comparing, focused, remembering, ready])
  const drawn = tab === 'architecture' ? (ready ?? (latest?.model === structure ? latest.drawing : undefined)) : undefined
  const drawing = tab === 'architecture' && !ready
  /** Draws every line of the component on `card`, putting the last one's back to its count; `null` draws none. */
  const focusOn = (card: string | null) => {
    const key = card === null ? undefined : drawn?.keys.get(card)
    setFocus(key === undefined ? undefined : {scope, key})
  }
  // The type cards, by card.
  const types = useMemo(
    () => new Map(drawn ? [...drawn.drill].flatMap(([card, drill]) => ('type' in drill ? [[card, drill.type] as const] : [])) : []),
    [drawn],
  )
  // The card that holds the type the reader is looking for.
  const marked = drawn && state.marked ? cardHolding(structure, scope, drawn.keys, state.marked) : undefined
  // Another focus redraws the same view: the reader's zoom and place stay.
  const view = drawingKey(scope, comparing, undefined)
  // The project or namespace picked, for the details: the card drawn for the focus, if it stands for a scope.
  const focusCard = drawn && focused !== undefined ? [...drawn.keys].find(([, key]) => key === focused)?.[0] : undefined
  const focusDrill = focusCard === undefined ? undefined : drawn?.drill.get(focusCard)
  const component = focusDrill && 'scope' in focusDrill ? focusDrill.scope : undefined
  return {children, changed, listed, drawn, drawing, types, focusOn, view, marked, component}
}

export type ArchitectureTab = ReturnType<typeof useArchitectureTab>

/** What a scope's components are, in words. */
export function levelWords(scope: Scope): string {
  if (scope.level === 'projects') return t('專案', 'projects')
  if (scope.level === 'project') return t('命名空間', 'namespaces')
  return t('型別', 'types')
}

/** A component's whole name and where it is: a type's, a namespace's or a project's. */
function drillName(drill: Drill | undefined, cards: Cards): {name: string; detail?: string | undefined} | undefined {
  if (!drill) return undefined
  if ('type' in drill) return cards.nameOf(drill.type)
  if (drill.scope.level === 'namespace') return {name: drill.scope.namespace, detail: drill.scope.project}
  if (drill.scope.level === 'project') return {name: drill.scope.project}
  return drill.scope.service ? {name: drill.scope.service} : undefined
}

/** The architecture diagram of the scope, with what it left out. */
export function ArchitecturePane({
  tab,
  state,
  go,
  comparing,
  cards,
}: {tab: ArchitectureTab; state: ViewState; go: (change: Change) => void} & PaneCommon) {
  const drawn = tab.drawn
  if (!drawn) {
    return (
      <div className="ad-empty" aria-busy="true">
        {t('繪製中…', 'Drawing…')}
      </div>
    )
  }
  const level = levelWords(state.scope)
  return (
    <DiagramPane
      // Read at a size its names and counts stay legible; the whole picture is a choice away (整張圖).
      fit="width"
      // Every project at once opens whole, the system's shape at a glance; a project or namespace at a readable size.
      opens={state.scope.level === 'projects' ? 'whole' : 'fit'}
      rendered={drawn.rendered}
      edges={drawn.diagram.connections}
      view={tab.view}
      select={drawn.focused ?? cards.select(tab.types)}
      mark={tab.marked}
      onPick={card => {
        cards.pick(tab.types)(card)
        tab.focusOn(card)
      }}
      nameOf={card => drillName(drawn.drill.get(card), cards)}
      controls={
        <Notes
          texts={[
            tab.drawing ? t('繪製中…', 'Drawing…') : '',
            drawn.rest ? t(`${drawn.rest} 個${level}併入「其他」`, `${drawn.rest} ${level} in "Other"`) : '',
            drawn.thinned ? t(`省略 ${drawn.thinned} 條少用的線`, `${drawn.thinned} quiet lines left out`) : '',
            drawn.omitted ? t(`${drawn.omitted} 條放不下`, `${drawn.omitted} lines don't fit`) : '',
          ]}
        />
      }
      hint={t(
        '點元件畫出它的所有線，也可以往下一層或到類別圖查看',
        'Click a component to draw all its lines, go a level down, or view it in the class diagram',
      )}
      legend={
        <Legend
          lines={architectureLines}
          kinds={new Set(drawn.diagram.connections.map(each => each.variant ?? 'default'))}
          comparing={comparing}
        />
      }
      actions={card => {
        const drill = drawn.drill.get(card)
        const folded = drawn.folded.get(card)
        if (folded) return <FoldedList parts={folded} go={go} />
        if (!drill) return null
        return (
          <button type="button" onClick={() => go(following(drill))}>
            {'type' in drill ? t('在類別圖查看', 'View in the class diagram') : t('進入', 'Open')}
          </button>
        )
      }}
    />
  )
}

/** What a box standing for several holds, each leading where its own box would: a level down or its class diagram. */
function FoldedList({parts, go}: {parts: readonly FoldedPart[]; go: (change: Change) => void}) {
  return (
    <details className="ad-folded">
      <summary>{t(`內含 ${parts.length} 項`, `${parts.length} inside`)}</summary>
      <ul>
        {parts.map(part => {
          const drill = part.drill
          return (
            <li key={`${part.label} ${part.sublabel ?? ''}`}>
              {drill ? (
                <button type="button" onClick={() => go(following(drill))}>
                  {part.label}
                </button>
              ) : (
                <span>{part.label}</span>
              )}
              {part.sublabel ? <small>{part.sublabel}</small> : null}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
