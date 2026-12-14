// Dragging an Archify diagram to move it in any direction, and a card's whole name floated beside the pointer.
import {useRef, useState, type PointerEvent, type RefObject} from 'react'
import {dragThreshold} from './constants.js'
import {scrollPane} from './pane-zoom.js'

/** The card an event happened on, by its `data-node-id`. */
export function cardOf(target: EventTarget | null): string | null {
  return target instanceof Element ? (target.closest('[data-node-id]')?.getAttribute('data-node-id') ?? null) : null
}

/** A card's whole name and where it is, at the pointer. */
export interface Floating {
  x: number
  y: number
  name: string
  detail?: string | undefined
  /** The drawing it was read from: a name floated over one diagram never stays over the next. */
  drawing: unknown
}

type NameOf = ((card: string) => {name: string; detail?: string | undefined} | undefined) | undefined

/**
 * Drags the diagram, and floats the name of the card under the pointer. The name goes as soon as what is under the
 * pointer may have changed without it moving: a press, a scroll, or another drawing (`drawing`).
 */
export function usePaneDrag(scroller: RefObject<HTMLDivElement | null>, nameOf: NameOf, drawing: unknown) {
  const drag = useRef<{x: number; y: number; left: number; top: number; moved: boolean} | null>(null)
  // A drag that moved the diagram ends in a click, which must not change the selection.
  const dragged = useRef(false)
  const [panning, setPanning] = useState(false)
  const [floating, setFloating] = useState<Floating | null>(null)
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const element = scroller.current
    setFloating(null)
    if (!element || event.button !== 0 || event.pointerType === 'touch') return
    if (event.target instanceof Element && event.target.closest('button, a, input, .ad-actions')) return
    // A press on the scroll bars scrolls as they do.
    const bounds = element.getBoundingClientRect()
    if (event.clientX - bounds.left > element.clientWidth || event.clientY - bounds.top > element.clientHeight) return
    drag.current = {x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop, moved: false}
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const element = scroller.current
    const start = drag.current
    if (!start?.moved) {
      const card = cardOf(event.target)
      const named = card ? nameOf?.(card) : undefined
      setFloating(named ? {x: event.clientX, y: event.clientY, ...named, drawing} : null)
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
    scrollPane(element, start.left - dx, start.top - dy)
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    drag.current = null
    if (!start?.moved) return
    dragged.current = true
    setPanning(false)
    if (scroller.current?.hasPointerCapture(event.pointerId)) scroller.current.releasePointerCapture(event.pointerId)
  }
  /** Whether a click ends a drag, which then shouldn't count as a click; forgets the drag. */
  const endsDrag = () => {
    const ended = dragged.current
    dragged.current = false
    return ended
  }
  const clearFloating = () => setFloating(null)
  return {
    panning,
    floating: floating?.drawing === drawing ? floating : null,
    clearFloating,
    endsDrag,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  }
}
