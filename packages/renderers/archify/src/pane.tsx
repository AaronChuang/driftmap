import {useEffect, useEffectEvent, useRef, useState, type ReactNode} from 'react'
import type {Rendered} from './archify/render.js'
import {floatingOffset} from './constants.js'
import {Minimap} from './minimap.js'
import {CardActions, useActionsAt} from './pane-actions.js'
import {cardOf, usePaneDrag} from './pane-drag.js'
import {MarkFrame} from './pane-mark.js'
import {RouteBar, shownRoute, type Traced, type Tracing} from './pane-route.js'
import {useSavePng} from './pane-save.js'
import {ZoomControls} from './pane-toolbar.js'
import {useCentre, usePaneZoom} from './pane-zoom.js'
import {neighbourhood, routeBetween, routeStyle, type Route} from './path.js'
import {t} from './words.js'

/**
 * A stylesheet that dims every card and line except `selected`, the lines it ends and the cards at their other ends.
 */
function selectionStyle(selected: string, edges: readonly {from: string; to: string}[]): string {
  const near = neighbourhood(selected, edges)
  const cards = [...near].map(id => `:not([data-node-id="${id}"])`).join('')
  const lines = `:not([data-edge-from="${selected}"]):not([data-edge-to="${selected}"])`
  return `.ad-canvas [data-node-id]${cards}, .ad-canvas [data-edge-from]${lines} { opacity: 0.3; }`
}

/** What the diagram highlights: a route shown, else the selected card and its lines. */
function highlightStyle(
  route: Route | undefined,
  selected: string | null,
  edges: readonly {from: string; to: string}[],
): string | undefined {
  if (route) return routeStyle(route.cards)
  return selected ? selectionStyle(selected, edges) : undefined
}

export interface DiagramPaneProps {
  rendered: Rendered
  /** The diagram's lines by the cards they join, for highlighting a selected card's. */
  edges: readonly {from: string; to: string}[]
  /** The card a new diagram is scrolled to, centred; else it opens at its top left. */
  centre?: string | undefined
  /** The controls and the legend in the bar over the diagram, and how to use it behind the bar's ⓘ. */
  controls?: ReactNode
  hint: string
  legend?: ReactNode
  /** What a selected card offers; nothing to offer floats nothing. */
  actions: (card: string) => ReactNode
  /** The card selected when the diagram is drawn or this changes: the one picked in another diagram or list. */
  select?: string | undefined
  /** The card framed apart from the selection: where the type the reader is looking for is drawn. */
  mark?: string | undefined
  /** The reader selected a card (or cleared the selection, `null`). */
  onPick?: ((card: string | null) => void) | undefined
  /** A card's whole name, and where it is, floated beside the pointer over it: a card may show its name shortened. */
  nameOf?: ((card: string) => {name: string; detail?: string | undefined} | undefined) | undefined
  /** What the diagram shows: a new one is fitted and scrolled anew, the same one drawn again keeps its zoom and place. */
  view?: unknown
}

/**
 * An Archify diagram fitted to the view until the reader zooms (buttons, the keyboard's + − 0, or ⌘/Ctrl and the
 * wheel or a pinch, around the pointer) and dragged to move it in any direction, with a minimap while it is larger
 * than the view. A click on a card highlights it and its lines and floats its actions beside it: zooming in on it and
 * its neighbours, and tracing the way from it to another card.
 */
export function DiagramPane({
  rendered,
  edges,
  centre,
  controls,
  hint,
  legend,
  actions,
  select,
  mark,
  onPick,
  nameOf,
  view,
}: DiagramPaneProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(select ?? null)
  // A route being traced (from its first card) or traced, which a new diagram clears.
  const [tracing, setTracing] = useState<Tracing | null>(null)
  const [route, setRoute] = useState<Traced | null>(null)
  // A new diagram, or a card picked elsewhere, selects that card; a new diagram also clears the route.
  const [shownFor, setShownFor] = useState({rendered, select})
  if (shownFor.rendered !== rendered || shownFor.select !== select) {
    setShownFor({rendered, select})
    setSelected(select ?? null)
    if (shownFor.rendered !== rendered) {
      setTracing(null)
      setRoute(null)
    }
  }
  const zoom = usePaneZoom(scroller, rendered, view ?? rendered)
  useCentre(scroller, view ?? rendered, centre)
  const drag = usePaneDrag(scroller, nameOf)
  const [minimap, setMinimap] = useState(true)
  const size = 'svg' in rendered ? rendered : undefined
  const saving = useSavePng(stage, scroller, size)
  const actionsAt = useActionsAt(stage, selected, zoom.scale, rendered)
  const pick = (card: string | null) => {
    setSelected(card)
    onPick?.(card)
  }
  /** A card's name for the route's line, read when it is picked: its whole name where the view gives one, else its title as drawn. */
  const cardName = (card: string) =>
    nameOf?.(card)?.name ?? stage.current?.querySelector(`[data-node-id=${JSON.stringify(card)}] text`)?.textContent.trim() ?? card

  // Archify's SVG is set as HTML, so its clicks and keys are listened to on the element it is drawn in.
  const onCanvasClick = useEffectEvent((event: MouseEvent) => {
    if (drag.endsDrag()) return
    const card = cardOf(event.target)
    if (!tracing) {
      pick(card)
      return
    }
    if (!card || card === tracing.card) return
    const found = routeBetween(tracing.card, card, edges)
    const names = new Map([tracing.card, card, ...(found?.cards ?? [])].map(each => [each, cardName(each)]))
    setRoute({from: tracing.card, to: card, found, names})
    setTracing(null)
    setSelected(null)
  })
  const onCanvasKey = useEffectEvent((event: KeyboardEvent) => {
    const card = cardOf(event.target)
    if (zoom.zoomKey(event)) return
    if (event.key === 'Escape' && (tracing || route)) {
      setTracing(null)
      setRoute(null)
    } else if (event.key === 'Escape') pick(null)
    else if (card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      pick(card)
    }
  })
  useEffect(() => {
    const canvas = stage.current?.querySelector<HTMLElement>('.ad-canvas')
    if (!canvas) return undefined
    const click = (event: MouseEvent) => onCanvasClick(event)
    const key = (event: KeyboardEvent) => onCanvasKey(event)
    canvas.addEventListener('click', click)
    canvas.addEventListener('keydown', key)
    return () => {
      canvas.removeEventListener('click', click)
      canvas.removeEventListener('keydown', key)
    }
  }, [rendered])

  const highlight = highlightStyle(shownRoute(route), selected, edges)
  return (
    <>
      <div className="ad-toolbar">
        {controls}
        {legend}
        <details className="ad-hint">
          <summary aria-label={t('怎麼操作這張圖', 'How to use this diagram')} title={hint}>
            ⓘ
          </summary>
          <p>{hint}</p>
        </details>
      </div>
      <div className="ad-scroll-frame">
        <RouteBar tracing={tracing} route={route} onCancel={() => setTracing(null)} onClear={() => setRoute(null)} />
        <div className="ad-toolbar ad-float">
          <ZoomControls zoom={zoom} minimap={minimap} onMinimap={setMinimap} saving={saving} />
        </div>
        <div
          className="ad-scroll"
          ref={scroller}
          data-panning={drag.panning ? '' : undefined}
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerUp}
          onPointerLeave={drag.clearFloating}
        >
          {drag.floating ? (
            <div
              className="ad-floating"
              role="tooltip"
              style={{left: drag.floating.x + floatingOffset.x, top: drag.floating.y + floatingOffset.y}}
            >
              <span className="ad-floating-name">{drag.floating.name}</span>
              {drag.floating.detail ? <span className="ad-floating-detail">{drag.floating.detail}</span> : null}
            </div>
          ) : null}
          {size ? (
            <div className="ad-stage" ref={stage}>
              {highlight ? <style>{highlight}</style> : null}
              {/* Archify's SVG is built from the extraction's names, each escaped as text; it carries no script. */}
              <div
                className="ad-canvas"
                style={{width: size.width * zoom.scale, height: size.height * zoom.scale}}
                dangerouslySetInnerHTML={{__html: size.svg}}
              />
              <MarkFrame stage={stage} mark={mark} scale={zoom.scale} rendered={rendered} />
              {selected && actionsAt && !tracing ? (
                <CardActions
                  at={actionsAt}
                  offered={actions(selected)}
                  onZoom={() => zoom.zoomOnto(selected, edges)}
                  onTrace={() => {
                    setRoute(null)
                    setTracing({card: selected, name: cardName(selected)})
                  }}
                  onClear={() => pick(null)}
                />
              ) : null}
            </div>
          ) : (
            <Problems rendered={rendered} />
          )}
        </div>
        {size && minimap ? <Minimap scroller={scroller} svg={size.svg} width={size.width} height={size.height} scale={zoom.scale} /> : null}
      </div>
    </>
  )
}

/** Why Archify couldn't draw the diagram. */
function Problems({rendered}: {rendered: Rendered}) {
  return (
    <div className="ad-problems">
      <p>{t('Archify 沒辦法畫出這張圖：', "Archify couldn't draw this diagram:")}</p>
      <ul>
        {('problems' in rendered ? rendered.problems : []).map(problem => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </div>
  )
}
