// How an Archify diagram is scaled in its pane: fitted to the view until the reader zooms, around the pointer with the
// wheel, onto a card and its neighbours, and scrolled to a card when it opens.
import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react'
import type {Rendered} from './archify/render.js'
import {centreMinTop, maximumScale, minimumScale, paneMargin, wheelNotch, wheelZoomRate, zoomStep} from './constants.js'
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

export interface PaneZoom {
  /** `fit` shows the diagram whole; a number is the reader's own zoom. */
  zoom: number | 'fit'
  scale: number
  setZoom: (zoom: number | 'fit') => void
  zoomBy: (factor: number) => void
  /** Zooms in on `card` and the cards a line joins it to, centred, as large as they fit (up to actual size). */
  zoomOnto: (card: string, edges: readonly {from: string; to: string}[]) => void
  /** Zooms for + − 0 pressed on the diagram; whether the key was one of them. */
  zoomKey: (event: KeyboardEvent) => boolean
}

export function usePaneZoom(scroller: Scroller, rendered: Rendered, view: unknown = rendered): PaneZoom {
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  // A new view opens fitted again, set while rendering so it is centred at the scale it is shown at; the same view
  // drawn again (another focus) keeps the reader's zoom.
  const [zoomedFor, setZoomedFor] = useState(view)
  if (zoomedFor !== view) {
    setZoomedFor(view)
    setZoom('fit')
  }
  const room = useRoom(scroller)
  const size = 'svg' in rendered ? rendered : undefined
  const across = size && room.width ? (room.width - paneMargin) / size.width : 1
  const down = size && room.height ? (room.height - paneMargin) / size.height : 1
  const fitted = clampScale(Math.min(1, across, down))
  const scale = zoom === 'fit' ? fitted : zoom
  const anchor = useRef<Anchor | null>(null)
  useWheelZoom(scroller, fitted, anchor, setZoom)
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
    else if (event.key === '0') setZoom('fit')
    else return false
    event.preventDefault()
    return true
  }
  return {zoom, scale, setZoom, zoomBy, zoomOnto, zoomKey}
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
  fitted: number,
  anchor: RefObject<Anchor | null>,
  setZoom: (update: (current: number | 'fit') => number) => void,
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
        const from = current === 'fit' ? fitted : current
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
  }, [scroller, fitted, anchor, setZoom])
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
      element.scrollLeft + box.left + box.width / 2 - (view.left + view.width / 2),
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
