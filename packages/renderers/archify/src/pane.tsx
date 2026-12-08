import {useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode} from 'react'
import type {Rendered} from './archify/render.js'
import {SavingContext, backgroundOf, diagramPng, fileName} from './export.js'
import {t} from './words.js'

const minimumScale = 0.1
const maximumScale = 3
const clampScale = (scale: number) => Math.min(maximumScale, Math.max(minimumScale, scale))

/**
 * A stylesheet that dims every card and line except `selected`, the lines it ends and the cards at their other ends.
 */
function selectionStyle(selected: string, edges: readonly {from: string; to: string}[]): string {
  const near = new Set([selected])
  for (const {from, to} of edges) {
    if (from === selected) near.add(to)
    if (to === selected) near.add(from)
  }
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
}

/**
 * An Archify diagram fitted to the view until the reader zooms (buttons, or ⌘/Ctrl and the wheel, around the
 * pointer); a click on a card highlights it and its lines and floats its actions beside it.
 */
export function DiagramPane({rendered, edges, centre, back, controls, hint, legend, actions, select, onPick}: DiagramPaneProps) {
  const [selected, setSelected] = useState<string | null>(null)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const cardOf = (target: EventTarget) => (target as Element).closest('[data-node-id]')?.getAttribute('data-node-id') ?? null
  const pick = (card: string | null) => {
    setSelected(card)
    onPick?.(card)
  }
  const onClick = (event: MouseEvent<HTMLDivElement>) => pick(cardOf(event.target))
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const card = cardOf(event.target)
    if (event.key === 'Escape') pick(null)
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
  const fitted = size && room.width ? clampScale(Math.min(1, (room.width - 16) / size.width, (room.height - 16) / size.height)) : 1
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
      setZoom(current => {
        const from = current === 'fit' ? fitted : current
        anchor.current = {x: (element.scrollLeft + px) / from, y: (element.scrollTop + py) / from, px, py}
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
    element.scrollLeft = point.x * scale - point.px
    element.scrollTop = point.y * scale - point.py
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
          <button type="button" onClick={() => setZoom(1)} aria-label={t('實際大小', 'Actual size')}>
            {Math.round(scale * 100)}%
          </button>
          <button type="button" onClick={() => zoomBy(1.25)} disabled={scale >= maximumScale} aria-label={t('放大', 'Zoom in')}>
            +
          </button>
          <button type="button" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
            {t('符合畫面', 'Fit')}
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
      <div className="ad-scroll" ref={scroller}>
        {'svg' in rendered ? (
          <div className="ad-stage" ref={stage}>
            {selected ? <style>{selectionStyle(selected, edges)}</style> : null}
            {/* Archify's SVG is built from the extraction's names, each escaped as text; it carries no script. */}
            <div
              className="ad-canvas"
              style={{width: rendered.width * scale, height: rendered.height * scale}}
              onClick={onClick}
              onKeyDown={onKeyDown}
              dangerouslySetInnerHTML={{__html: rendered.svg}}
            />
            {offered && actionsAt ? (
              <div
                className="ad-actions"
                role="toolbar"
                data-below={actionsAt.below ? '' : undefined}
                style={{left: actionsAt.left, top: actionsAt.top}}
              >
                {offered}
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
    </>
  )
}
