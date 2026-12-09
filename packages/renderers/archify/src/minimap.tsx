import {useLayoutEffect, useRef, useState, type PointerEvent, type RefObject} from 'react'
import {t} from './words.js'

/** The minimap's largest size, in pixels. */
const most = {width: 200, height: 150}
/** The share of the diagram in view above which the minimap adds nothing: nearly all of it is on screen already. */
const mostlyShown = 0.6

/** Where the scroller is: its scrollable size, the part in view, and where the diagram sits in it. */
interface View {
  width: number
  height: number
  left: number
  top: number
  shownWidth: number
  shownHeight: number
  canvasLeft: number
  canvasTop: number
}

function viewOf(scroller: HTMLElement, canvas: HTMLElement | null): View {
  return {
    width: scroller.scrollWidth,
    height: scroller.scrollHeight,
    left: scroller.scrollLeft,
    top: scroller.scrollTop,
    shownWidth: scroller.clientWidth,
    shownHeight: scroller.clientHeight,
    canvasLeft: canvas?.offsetLeft ?? 0,
    canvasTop: canvas?.offsetTop ?? 0,
  }
}

/**
 * A small copy of the whole diagram in the corner, with the part in view outlined; pressing or dragging on it moves
 * the view there. It shows only while most of the diagram is out of view.
 */
export function Minimap({
  scroller,
  svg,
  width,
  height,
  scale,
}: {
  scroller: RefObject<HTMLDivElement | null>
  svg: string
  width: number
  height: number
  scale: number
}) {
  const [view, setView] = useState<View | null>(null)
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return undefined
    const canvas = element.querySelector<HTMLElement>('.ad-canvas')
    const update = () => setView(viewOf(element, canvas))
    update()
    element.addEventListener('scroll', update, {passive: true})
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      element.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [scroller, svg, scale])
  const pressed = useRef(false)
  const shown = view ? (Math.min(view.shownWidth, view.width) * Math.min(view.shownHeight, view.height)) / (view.width * view.height) : 1
  if (!view || shown > mostlyShown) return null
  const ratio = Math.min(most.width / view.width, most.height / view.height)
  const go = (event: PointerEvent<HTMLDivElement>) => {
    const element = scroller.current
    if (!element) return
    const bounds = event.currentTarget.getBoundingClientRect()
    element.scrollLeft = (event.clientX - bounds.left) / ratio - element.clientWidth / 2
    element.scrollTop = (event.clientY - bounds.top) / ratio - element.clientHeight / 2
  }
  return (
    <div
      className="ad-minimap"
      role="img"
      aria-label={t(
        '小地圖：整張圖的縮圖，框出目前看到的範圍；點或拖曳移到那裡',
        'Minimap: the whole diagram, with the part in view outlined; click or drag to move there',
      )}
      style={{width: view.width * ratio, height: view.height * ratio}}
      onPointerDown={event => {
        pressed.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        go(event)
      }}
      onPointerMove={event => {
        if (pressed.current) go(event)
      }}
      onPointerUp={() => {
        pressed.current = false
      }}
      onPointerCancel={() => {
        pressed.current = false
      }}
    >
      {/* The same SVG as the diagram's (escaped names, no script), drawn small. */}
      <div
        className="ad-minimap-canvas"
        style={{
          left: view.canvasLeft * ratio,
          top: view.canvasTop * ratio,
          width: width * scale * ratio,
          height: height * scale * ratio,
        }}
        dangerouslySetInnerHTML={{__html: svg}}
      />
      <div
        className="ad-minimap-view"
        style={{
          left: view.left * ratio,
          top: view.top * ratio,
          width: Math.min(view.shownWidth, view.width) * ratio,
          height: Math.min(view.shownHeight, view.height) * ratio,
        }}
      />
    </div>
  )
}
