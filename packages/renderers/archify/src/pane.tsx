import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import type {Rendered} from './archify/render.js'
import {SavingContext, backgroundOf, diagramPng, fileName} from './export.js'
import {Minimap} from './minimap.js'
import {neighbourhood, routeBetween, routeStyle, type Route} from './path.js'
import {t} from './words.js'

const minimumScale = 0.1
const maximumScale = 3
const clampScale = (scale: number) => Math.min(maximumScale, Math.max(minimumScale, scale))
/** Room around the diagram inside the scroller: its padding and a little air. */
const margin = 32

/**
 * A stylesheet that dims every card and line except `selected`, the lines it ends and the cards at their other ends.
 */
function selectionStyle(selected: string, edges: readonly {from: string; to: string}[]): string {
  const near = neighbourhood(selected, edges)
  const cards = [...near].map(id => `:not([data-node-id="${id}"])`).join('')
  const lines = `:not([data-edge-from="${selected}"]):not([data-edge-to="${selected}"])`
  return `.ad-canvas [data-node-id]${cards}, .ad-canvas [data-edge-from]${lines} { opacity: 0.3; }`
}

export interface DiagramPaneProps {
  rendered: Rendered
  /** The diagram's lines by the cards they join, for highlighting a selected card's. */
  edges: readonly {from: string; to: string}[]
  /** The card a new diagram is scrolled to, centred; else it opens at its top left. */
  centre?: string | undefined
  /** The way back to the last place, first in the toolbar. */
  back?: ReactNode
  /** The controls before the hint, the hint, and the legend after it. */
  controls?: ReactNode
  hint: string
  legend?: ReactNode
  /** What a selected card offers; nothing to offer floats nothing. */
  actions: (card: string) => ReactNode
  /** The card selected when the diagram is drawn or this changes: the one picked in another diagram or list. */
  select?: string | undefined
  /** The reader selected a card (or cleared the selection, `null`). */
  onPick?: ((card: string | null) => void) | undefined
  /** A card's whole name, and where it is, floated beside the pointer over it: a card may show its name shortened. */
  nameOf?: ((card: string) => {name: string; detail?: string | undefined} | undefined) | undefined
}

/** How far the pointer moves, in pixels, before a press on the diagram is a drag rather than a click. */
const dragThreshold = 4

/**
 * An Archify diagram fitted to the view until the reader zooms (buttons, the keyboard's + − 0, or ⌘/Ctrl and the
 * wheel or a pinch, around the pointer) and dragged to move it in any direction, with a minimap while it is larger
 * than the view. A click on a card highlights it and its lines and floats its actions beside it: zooming in on it and
 * its neighbours, and tracing the way from it to another card.
 */
export function DiagramPane({rendered, edges, centre, back, controls, hint, legend, actions, select, onPick, nameOf}: DiagramPaneProps) {
  const [selected, setSelected] = useState<string | null>(null)
  // `fit` shows the diagram whole; a number is the reader's own zoom.
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  // A new diagram opens fitted again, set while rendering so it is centred at the scale it is shown at.
  const [zoomedFor, setZoomedFor] = useState(rendered)
  // A route being traced (from its first card, `tracing`) or traced, which a new diagram clears.
  const [tracing, setTracing] = useState<{card: string; name: string} | null>(null)
  const [route, setRoute] = useState<{from: string; to: string; found: Route | undefined; names: Map<string, string>} | null>(null)
  if (zoomedFor !== rendered) {
    setZoomedFor(rendered)
    setZoom('fit')
    setTracing(null)
    setRoute(null)
  }
  const cardOf = (target: EventTarget) => (target as Element).closest('[data-node-id]')?.getAttribute('data-node-id') ?? null
  const pick = (card: string | null) => {
    setSelected(card)
    onPick?.(card)
  }
  // A drag that moved the diagram ends in a click, which must not change the selection.
  const dragged = useRef(false)
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (dragged.current) {
      dragged.current = false
      return
    }
    const card = cardOf(event.target)
    if (tracing) {
      if (!card || card === tracing.card) return
      const found = routeBetween(tracing.card, card, edges)
      const names = new Map([tracing.card, card, ...(found?.cards ?? [])].map(each => [each, cardName(each)]))
      setRoute({from: tracing.card, to: card, found, names})
      setTracing(null)
      setSelected(null)
      return
    }
    pick(card)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const card = cardOf(event.target)
    if (onZoomKey(event)) return
    if (event.key === 'Escape' && (tracing || route)) {
      setTracing(null)
      setRoute(null)
    } else if (event.key === 'Escape') pick(null)
    else if (card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      pick(card)
    }
  }
  useEffect(() => setSelected(select ?? null), [rendered, select])

  const scroller = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({width: 0, height: 0})
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const measure = () => setRoom({width: element.clientWidth, height: element.clientHeight})
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const size = 'svg' in rendered ? rendered : undefined
  const across = size && room.width ? (room.width - margin) / size.width : 1
  const down = size && room.height ? (room.height - margin) / size.height : 1
  const fitted = clampScale(Math.min(1, across, down))
  const scale = zoom === 'fit' ? fitted : zoom
  // Where a ⌘/Ctrl-wheel zoom started, kept under the pointer once the new scale is laid out.
  const anchor = useRef<{x: number; y: number; px: number; py: number} | null>(null)
  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      const px = event.clientX - bounds.left
      const py = event.clientY - bounds.top
      const canvas = canvasIn(element)
      setZoom(current => {
        const from = current === 'fit' ? fitted : current
        anchor.current = {
          x: (element.scrollLeft + px - (canvas?.offsetLeft ?? 0)) / from,
          y: (element.scrollTop + py - (canvas?.offsetTop ?? 0)) / from,
          px,
          py,
        }
        return clampScale(from * Math.exp(-event.deltaY * 0.002))
      })
    }
    element.addEventListener('wheel', wheel, {passive: false})
    return () => element.removeEventListener('wheel', wheel)
  }, [fitted])
  useLayoutEffect(() => {
    const element = scroller.current
    const point = anchor.current
    if (!element || !point) return
    anchor.current = null
    const canvas = canvasIn(element)
    element.scrollLeft = (canvas?.offsetLeft ?? 0) + point.x * scale - point.px
    element.scrollTop = (canvas?.offsetTop ?? 0) + point.y * scale - point.py
  }, [scale])
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const card = centre ? element.querySelector(`[data-node-id="${centre}"]`) : null
    if (!card) {
      element.scrollLeft = 0
      element.scrollTop = 0
      return
    }
    const view = element.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    element.scrollLeft += box.left + box.width / 2 - (view.left + view.width / 2)
    element.scrollTop += box.top - view.top - Math.max(16, (view.height - box.height) / 2)
  }, [rendered, centre])
  const zoomBy = (factor: number) => setZoom(clampScale(scale * factor))

  /** Zooms in on `card` and the cards a line joins it to, centred, as large as they fit (up to actual size). */
  const zoomOnto = (card: string) => {
    const element = scroller.current
    const canvas = element && canvasIn(element)
    if (!element || !canvas) return
    const origin = canvas.getBoundingClientRect()
    const boxes = [...neighbourhood(card, edges)]
      .map(id => canvas.querySelector(`[data-node-id=${JSON.stringify(id)}]`)?.getBoundingClientRect())
      .filter((box): box is DOMRect => Boolean(box))
    if (!boxes.length) return
    // The cards' bounds in the diagram's own units.
    const left = Math.min(...boxes.map(box => box.left - origin.left)) / scale
    const top = Math.min(...boxes.map(box => box.top - origin.top)) / scale
    const right = Math.max(...boxes.map(box => box.right - origin.left)) / scale
    const bottom = Math.max(...boxes.map(box => box.bottom - origin.top)) / scale
    const next = clampScale(
      Math.min(1, (element.clientWidth - margin * 2) / (right - left), (element.clientHeight - margin * 2) / (bottom - top)),
    )
    anchor.current = {x: (left + right) / 2, y: (top + bottom) / 2, px: element.clientWidth / 2, py: element.clientHeight / 2}
    if (next === scale) {
      // The same scale lays nothing out again: move there now.
      const point = anchor.current
      anchor.current = null
      element.scrollLeft = canvas.offsetLeft + point.x * scale - point.px
      element.scrollTop = canvas.offsetTop + point.y * scale - point.py
    } else setZoom(next)
  }
  /** A card's name for the route's line: its whole name where the view gives one, else its title as drawn. */
  /** A card's name for the route's line, read when it is picked: its whole name where the view gives one, else its title as drawn. */
  function cardName(card: string): string {
    return nameOf?.(card)?.name ?? stage.current?.querySelector(`[data-node-id=${JSON.stringify(card)}] text`)?.textContent?.trim() ?? card
  }

  // Dragging with the mouse moves the diagram the way the pointer goes, in any direction.
  const drag = useRef<{x: number; y: number; left: number; top: number; moved: boolean} | null>(null)
  const [panning, setPanning] = useState(false)
  const [minimap, setMinimap] = useState(true)
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const element = scroller.current
    if (!element || event.button !== 0 || event.pointerType === 'touch') return
    if ((event.target as Element).closest('button, a, input, .ad-actions')) return
    // A press on the scroll bars scrolls as they do.
    const bounds = element.getBoundingClientRect()
    if (event.clientX - bounds.left > element.clientWidth || event.clientY - bounds.top > element.clientHeight) return
    drag.current = {x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop, moved: false}
  }
  // The whole name of the card under the pointer, floated beside it.
  const [floating, setFloating] = useState<{x: number; y: number; name: string; detail?: string | undefined} | null>(null)
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const element = scroller.current
    const start = drag.current
    if (!start?.moved) {
      const card = cardOf(event.target)
      const named = card ? nameOf?.(card) : undefined
      setFloating(named ? {x: event.clientX, y: event.clientY, ...named} : null)
    }
    if (!element || !start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved) {
      if (Math.hypot(dx, dy) < dragThreshold) return
      start.moved = true
      setPanning(true)
      setFloating(null)
      element.setPointerCapture(event.pointerId)
    }
    element.scrollLeft = start.left - dx
    element.scrollTop = start.top - dy
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    drag.current = null
    if (!start?.moved) return
    dragged.current = true
    setPanning(false)
    if (scroller.current?.hasPointerCapture(event.pointerId)) scroller.current.releasePointerCapture(event.pointerId)
  }
  /** Zooms for + − 0 pressed on the diagram; whether the key was one of them. */
  function onZoomKey(event: KeyboardEvent<HTMLDivElement>): boolean {
    if (event.metaKey || event.ctrlKey || event.altKey) return false
    if (event.key === '+' || event.key === '=') zoomBy(1.25)
    else if (event.key === '-') zoomBy(1 / 1.25)
    else if (event.key === '0') setZoom('fit')
    else return false
    event.preventDefault()
    return true
  }

  // The selected card's actions float above it (below it when it is at the top), in the diagram's own coordinates.
  const stage = useRef<HTMLDivElement>(null)
  const [actionsAt, setActionsAt] = useState<{left: number; top: number; below: boolean} | null>(null)
  useLayoutEffect(() => {
    const card = selected ? stage.current?.querySelector(`[data-node-id="${selected}"]`) : null
    if (!stage.current || !card) {
      setActionsAt(null)
      return
    }
    const origin = stage.current.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    const below = box.top - origin.top < 48
    setActionsAt({left: box.left - origin.left + box.width / 2, top: (below ? box.bottom : box.top) - origin.top, below})
  }, [selected, scale, rendered])
  const offered = selected ? actions(selected) : null
  const routeShown = route?.found && route.found.cards.length > 1 ? route.found : undefined

  // Saving the diagram as an image: the whole diagram, at twice its size, on the view's background.
  const saving = useContext(SavingContext)
  const [saved, setSaved] = useState<'saving' | 'failed' | undefined>()
  const savePng = () => {
    const svg = stage.current?.querySelector('.ad-canvas svg')
    if (!saving || !size || !(svg instanceof SVGSVGElement)) return
    setSaved('saving')
    diagramPng(svg, size.width, size.height, backgroundOf(scroller.current ?? svg))
      .then(bytes => saving.save(fileName([saving.name], 'png'), bytes))
      // The page saves it and says how that went (a download, or the desktop app's note).
      .then(
        () => setSaved(undefined),
        () => setSaved('failed'),
      )
  }
  useEffect(() => {
    if (saved !== 'failed') return undefined
    const timer = setTimeout(() => setSaved(undefined), 2500)
    return () => clearTimeout(timer)
  }, [saved])

  return (
    <>
      <div className="ad-toolbar">
        {back}
        {controls}
        <span className="ad-hint">{hint}</span>
        {legend}
        <div className="ad-zoom" role="group" aria-label={t('縮放', 'Zoom')}>
          <button type="button" onClick={() => zoomBy(1 / 1.25)} disabled={scale <= minimumScale} aria-label={t('縮小', 'Zoom out')}>
            −
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label={t('實際大小', 'Actual size')}
            title={t('拖曳移動圖；⌘/Ctrl＋滾輪或觸控板縮放；鍵盤 + − 0', 'Drag to move; ⌘/Ctrl + wheel or a pinch to zoom; keys + − 0')}
          >
            {Math.round(scale * 100)}%
          </button>
          <button type="button" onClick={() => zoomBy(1.25)} disabled={scale >= maximumScale} aria-label={t('放大', 'Zoom in')}>
            +
          </button>
          <button
            type="button"
            aria-pressed={zoom === 'fit'}
            onClick={() => setZoom('fit')}
            title={t('縮放到整張圖都放得下', 'Zoom out until the whole diagram fits')}
          >
            {t('符合畫面', 'Fit')}
          </button>
          <button
            type="button"
            aria-pressed={minimap}
            onClick={() => setMinimap(!minimap)}
            title={t(
              '放大後在右下角顯示整張圖的縮圖，點或拖曳可移到那裡',
              'While zoomed in, a small copy of the whole diagram in the corner; click or drag it to move there',
            )}
          >
            {t('小地圖', 'Minimap')}
          </button>
          {saving && size ? (
            <button
              type="button"
              onClick={savePng}
              disabled={saved === 'saving'}
              title={t('把整張圖存成 PNG 圖片', 'Save the whole diagram as a PNG image')}
            >
              {saved === 'saving'
                ? t('匯出中…', 'Saving…')
                : saved === 'failed'
                  ? t('匯出失敗', 'Could not save')
                  : t('匯出 PNG', 'Save PNG')}
            </button>
          ) : null}
        </div>
      </div>
      <div className="ad-scroll-frame">
        {tracing ? (
          <div className="ad-route" role="status">
            <span>{t(`從 ${tracing.name} 出發：點另一張卡片畫出路徑`, `From ${tracing.name}: click another card to trace the way`)}</span>
            <button type="button" onClick={() => setTracing(null)}>
              {t('取消', 'Cancel')}
            </button>
          </div>
        ) : route ? (
          <div className="ad-route" role="status">
            {routeShown ? (
              <>
                <span className="ad-route-cards">{routeShown.cards.map(card => route.names.get(card) ?? card).join(' → ')}</span>
                <span>
                  {t(`${routeShown.cards.length - 1} 步`, `${routeShown.cards.length - 1} steps`)}
                  {routeShown.direction === 'backward'
                    ? t('（沿線反向）', ' (against the lines)')
                    : routeShown.direction === 'either'
                      ? t('（線的方向不一致）', ' (lines both ways)')
                      : ''}
                </span>
              </>
            ) : (
              <span>
                {t(
                  `${route.names.get(route.from)} 和 ${route.names.get(route.to)} 之間沒有相連的線`,
                  `No lines join ${route.names.get(route.from)} and ${route.names.get(route.to)}`,
                )}
              </span>
            )}
            <button type="button" onClick={() => setRoute(null)}>
              {t('清除路徑', 'Clear the route')}
            </button>
          </div>
        ) : null}
        <div
          className="ad-scroll"
          ref={scroller}
          data-panning={panning ? '' : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setFloating(null)}
        >
          {floating ? (
            <div className="ad-floating" role="tooltip" style={{left: floating.x + 14, top: floating.y + 18}}>
              <span className="ad-floating-name">{floating.name}</span>
              {floating.detail ? <span className="ad-floating-detail">{floating.detail}</span> : null}
            </div>
          ) : null}
          {'svg' in rendered ? (
            <div className="ad-stage" ref={stage}>
              {routeShown ? (
                <style>{routeStyle(routeShown.cards)}</style>
              ) : selected ? (
                <style>{selectionStyle(selected, edges)}</style>
              ) : null}
              {/* Archify's SVG is built from the extraction's names, each escaped as text; it carries no script. */}
              <div
                className="ad-canvas"
                style={{width: rendered.width * scale, height: rendered.height * scale}}
                onClick={onClick}
                onKeyDown={onKeyDown}
                dangerouslySetInnerHTML={{__html: rendered.svg}}
              />
              {selected && actionsAt && !tracing ? (
                <div
                  className="ad-actions"
                  role="toolbar"
                  data-below={actionsAt.below ? '' : undefined}
                  style={{left: actionsAt.left, top: actionsAt.top}}
                >
                  {offered}
                  <button
                    type="button"
                    onClick={() => zoomOnto(selected)}
                    title={t('放大到它和相連的卡片', 'Zoom in on it and the cards it is joined to')}
                  >
                    {t('聚焦', 'Zoom to')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoute(null)
                      setTracing({card: selected, name: cardName(selected)})
                    }}
                    title={t('畫出它到另一張卡片的路徑', 'Trace the way from it to another card')}
                  >
                    {t('路徑…', 'Route…')}
                  </button>
                  <button type="button" onClick={() => pick(null)} aria-label={t('取消選取', 'Clear the selection')}>
                    ✕
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="ad-problems">
              <p>{t('Archify 沒辦法畫出這張圖：', "Archify couldn't draw this diagram:")}</p>
              <ul>
                {rendered.problems.map(problem => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {size && minimap ? <Minimap scroller={scroller} svg={size.svg} width={size.width} height={size.height} scale={scale} /> : null}
      </div>
    </>
  )
}

/** The element the diagram's SVG is drawn in. */
function canvasIn(scroller: HTMLElement): HTMLElement | null {
  return scroller.querySelector<HTMLElement>('.ad-canvas')
}
