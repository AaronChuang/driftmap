// How an Archify diagram is scaled in its pane: fitted to the view until the reader zooms, around the pointer with the
// wheel, onto a card and its neighbours, and scrolled to a card when it opens.
import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react'
import type {Rendered} from './archify/render.js'
import {
  centreMinTop,
  floatReserve,
  maximumScale,
  minimumScale,
  paneMargin,
  readableScale,
  readableTextPx,
  wheelNotch,
  wheelZoomRate,
  zoomStep,
} from './constants.js'
import {neighbourhood} from './path.js'

export const clampScale = (scale: number) => Math.min(maximumScale, Math.max(minimumScale, scale))

/** The element the diagram's SVG is drawn in. */
export function canvasIn(scroller: HTMLElement): HTMLElement | null {
  return scroller.querySelector<HTMLElement>('.ad-canvas')
}

/** A point of the diagram, in its own units, kept at a place in the view (`px`, `py`) once a new scale is laid out. */
interface Anchor {
  x: number
  y: number
  px: number
  py: number
}

type Scroller = RefObject<HTMLDivElement | null>

/**
 * A pane's zoom: `fit`, the pane's own fit (whole, or at a readable size for a diagram read up close); `whole`, all of
 * it in the view whatever its size; a number, the reader's own.
 */
export type Zoom = number | 'fit' | 'whole'

export interface PaneZoom {
  zoom: Zoom
  scale: number
  setZoom: (zoom: Zoom) => void
  /** How the pane fits by default: a `width` pane offers its readable size and the whole diagram as two choices. */
  fit: Fit
  /** Whether part of the diagram lies outside the view at the scale shown. */
  overflows: boolean
  zoomBy: (factor: number) => void
  /** Zooms in on `card` and the cards a line joins it to, centred, as large as they fit (up to actual size). */
  zoomOnto: (card: string, edges: readonly {from: string; to: string}[]) => void
  /** Zooms for + − 0 pressed on the diagram; whether the key was one of them. */
  zoomKey: (event: KeyboardEvent) => boolean
}

/**
 * How a diagram is fitted: `whole`, all of it in the view; `width`, whole while its text stays readable, else at the
 * readable scale, the rest scrolling rather than the diagram shrinking past reading.
 */
export type Fit = 'whole' | 'width'

/** The least scale a diagram's text reads at: `readableScale`, or more while its usual text is smaller than `readableTextPx`. */
const readableFor = (text: number | undefined) =>
  clampScale(Math.max(readableScale, text !== undefined && text > 0 ? readableTextPx / text : 0))

/**
 * The scale a diagram is fitted at, from the room's share of its width and of its height: whole; or, for a diagram
 * read up close, whole while that is still readable, else the readable scale, the rest scrolling.
 */
function fittedScale(fit: Fit, across: number, down: number, text: number | undefined): number {
  const whole = clampScale(Math.min(1, across, down))
  const readable = readableFor(text)
  return fit === 'width' && whole < readable ? readable : whole
}

/** The scale a zoom stands for. */
function scaleOf(zoom: Zoom, fitted: number, whole: number): number {
  if (zoom === 'fit') return fitted
  return zoom === 'whole' ? whole : zoom
}

/**
 * The pane's zoom: a new view opens at `opens` (its fit, or the whole diagram where the overview is the point), and 0
 * returns there.
 */
export function usePaneZoom(
  scroller: Scroller,
  rendered: Rendered,
  view: unknown = rendered,
  fit: Fit = 'whole',
  opens: Zoom = 'fit',
): PaneZoom {
  const [zoom, setZoom] = useState<Zoom>(opens)
  // A new view opens fitted again, set while rendering so it is centred at the scale it is shown at; the same view
  // drawn again (another focus) keeps the reader's zoom.
  const [zoomedFor, setZoomedFor] = useState(view)
  if (zoomedFor !== view) {
    setZoomedFor(view)
    setZoom(opens)
  }
  const room = useRoom(scroller)
  const size = 'svg' in rendered ? rendered : undefined
  const across = size && room.width ? (room.width - paneMargin) / size.width : 1
  const down = size && room.height ? (room.height - paneMargin - floatReserve) / size.height : 1
  const fitted = fittedScale(fit, across, down, size?.text)
  const whole = fittedScale('whole', across, down, size?.text)
  const scale = scaleOf(zoom, fitted, whole)
  const overflows =
    size !== undefined && (size.width * scale > room.width - paneMargin || size.height * scale > room.height - paneMargin - floatReserve)
  const anchor = useRef<Anchor | null>(null)
  useWheelZoom(scroller, scale, anchor, setZoom)
  useLayoutEffect(() => {
    const element = scroller.current
    const point = anchor.current
    if (!element || !point) return
    anchor.current = null
    scrollTo(element, point, scale)
  }, [scroller, scale])
  const zoomBy = (factor: number) => setZoom(clampScale(scale * factor))
  const zoomOnto = (card: string, edges: readonly {from: string; to: string}[]) => {
    const element = scroller.current
    const canvas = element && canvasIn(element)
    const bounds = canvas ? cardBounds(canvas, card, edges, scale) : undefined
    if (!element || !bounds) return
    const {left, top, right, bottom} = bounds
    const next = clampScale(
      Math.min(1, (element.clientWidth - paneMargin * 2) / (right - left), (element.clientHeight - paneMargin * 2) / (bottom - top)),
    )
    const point = {x: (left + right) / 2, y: (top + bottom) / 2, px: element.clientWidth / 2, py: element.clientHeight / 2}
    // The same scale lays nothing out again: move there now.
    if (next === scale) scrollTo(element, point, scale)
    else {
      anchor.current = point
      setZoom(next)
    }
  }
  const zoomKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return false
    if (event.key === '+' || event.key === '=') zoomBy(zoomStep)
    else if (event.key === '-') zoomBy(1 / zoomStep)
    else if (event.key === '0') setZoom(opens)
    else return false
    event.preventDefault()
    return true
  }
  return {zoom, scale, setZoom, fit, overflows, zoomBy, zoomOnto, zoomKey}
}

/** Scrolls the pane to `left`, `top`. */
export function scrollPane(element: HTMLElement, left: number, top: number): void {
  element.scrollLeft = left
  element.scrollTop = top
}

/** Scrolls so that the diagram's `point` is at its place in the view, at `scale`. */
function scrollTo(element: HTMLElement, point: Anchor, scale: number): void {
  const canvas = canvasIn(element)
  scrollPane(element, (canvas?.offsetLeft ?? 0) + point.x * scale - point.px, (canvas?.offsetTop ?? 0) + point.y * scale - point.py)
}

/** The bounds of `card` and its neighbours, in the diagram's own units; undefined when none is drawn. */
function cardBounds(canvas: HTMLElement, card: string, edges: readonly {from: string; to: string}[], scale: number) {
  const origin = canvas.getBoundingClientRect()
  const boxes = [...neighbourhood(card, edges)].flatMap(
    id => canvas.querySelector(`[data-node-id=${JSON.stringify(id)}]`)?.getBoundingClientRect() ?? [],
  )
  if (!boxes.length) return undefined
  return {
    left: Math.min(...boxes.map(box => box.left - origin.left)) / scale,
    top: Math.min(...boxes.map(box => box.top - origin.top)) / scale,
    right: Math.max(...boxes.map(box => box.right - origin.left)) / scale,
    bottom: Math.max(...boxes.map(box => box.bottom - origin.top)) / scale,
  }
}

/** The scroller's inner size, as it is laid out. */
function useRoom(scroller: Scroller): {width: number; height: number} {
  const [room, setRoom] = useState({width: 0, height: 0})
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return undefined
    const measure = () => setRoom({width: element.clientWidth, height: element.clientHeight})
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [scroller])
  return room
}

/** A mouse's wheel, ⌘/Ctrl and the wheel, or a pinch zooms around the pointer; a trackpad's two fingers still scroll. */
function useWheelZoom(
  scroller: Scroller,
  shown: number,
  anchor: RefObject<Anchor | null>,
  setZoom: (update: (current: Zoom) => number) => void,
) {
  useEffect(() => {
    const element = scroller.current
    if (!element) return undefined
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey && !mouseWheel(event)) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      const px = event.clientX - bounds.left
      const py = event.clientY - bounds.top
      const canvas = canvasIn(element)
      setZoom(current => {
        const from = typeof current === 'number' ? current : shown
        anchor.current = {
          x: (element.scrollLeft + px - (canvas?.offsetLeft ?? 0)) / from,
          y: (element.scrollTop + py - (canvas?.offsetTop ?? 0)) / from,
          px,
          py,
        }
        return clampScale(from * Math.exp(-event.deltaY * wheelZoomRate))
      })
    }
    element.addEventListener('wheel', wheel, {passive: false})
    return () => element.removeEventListener('wheel', wheel)
  }, [scroller, shown, anchor, setZoom])
}

/** Scrolls a new view to the card `centre`, centred, else to its top left; the same view drawn again stays where it is. */
export function useCentre(scroller: Scroller, shown: unknown, centre: string | undefined): void {
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const card = centre ? element.querySelector(`[data-node-id="${centre}"]`) : null
    if (!card) {
      scrollPane(element, 0, 0)
      return
    }
    const view = element.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    scrollPane(
      element,
      // Centred across, or a card wider than the view from its start, so its name and first members show whole.
      element.scrollLeft + box.left - view.left - Math.max(centreMinTop, (view.width - box.width) / 2),
      element.scrollTop + box.top - view.top - Math.max(centreMinTop, (view.height - box.height) / 2),
    )
  }, [scroller, shown, centre])
}

/**
 * Whether a wheel event is a mouse wheel's notch rather than a trackpad's scroll: counted in lines, or a whole step
 * straight down or up. A trackpad scrolls in small, often fractional pixels, and sideways too.
 */
function mouseWheel(event: WheelEvent): boolean {
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true
  return event.deltaX === 0 && Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= wheelNotch
}
