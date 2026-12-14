import {useEffect, useRef, useState, useSyncExternalStore, type PointerEvent} from 'react'
import {fieldAt, numberOf} from './fields.js'
import {narrowPanelWidths, narrowWindow, panelLimits, panelWidths, resizeStep, resizeStepLarge} from './constants.js'
import {t} from './words.js'

/** A side panel's width in pixels and whether the reader hid it. */
export interface Panel {
  width: number
  hidden: boolean
}

/** The list on the left and the details on the right, as the reader last left them. */
export interface Panels {
  side: Panel
  detail: Panel
}

const defaults: Panels = {side: {width: panelWidths.side, hidden: false}, detail: {width: panelWidths.detail, hidden: false}}

/** How narrow and how wide each panel can be dragged. */
export const limits = panelLimits

const storageKey = 'driftmap.archify.panels'

/** The panels as last saved in this browser; the defaults when nothing is saved or the page can't read storage. */
function saved(): Panels {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage.getItem(storageKey) ?? 'null')
    if (typeof value !== 'object' || value === null) return defaults
    const read = (name: 'side' | 'detail'): Panel => {
      const width = numberOf(fieldAt(value, name, 'width')) ?? defaults[name].width
      return {
        width: Math.min(limits[name].max, Math.max(limits[name].min, width)),
        hidden: fieldAt(value, name, 'hidden') === true,
      }
    }
    return {side: read('side'), detail: read('detail')}
  } catch {
    return defaults
  }
}

/** The panels' widths and visibility, kept for the next visit where the page may use storage. */
export function usePanels(): [Panels, (change: (panels: Panels) => Panels) => void] {
  const [panels, setPanels] = useState(saved)
  useEffect(() => {
    try {
      globalThis.localStorage.setItem(storageKey, JSON.stringify(panels))
    } catch {
      // A sandboxed page may have no storage: the layout then lasts for this visit only.
    }
  }, [panels])
  return [panels, setPanels]
}

/**
 * A handle on a panel's inner edge that the reader drags to resize it (double-click restores its width). `edge` says
 * which side of the panel the handle is on: dragging away from the panel widens it.
 */
export function ResizeHandle({
  label,
  width,
  min,
  max,
  edge,
  onResize,
}: {
  label: string
  width: number
  min: number
  max: number
  edge: 'end' | 'start'
  onResize: (width: number) => void
}) {
  const start = useRef<{x: number; width: number} | null>(null)
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)))
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    start.current = {x: event.clientX, width}
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const moved = event.clientX - start.current.x
    onResize(clamp(start.current.width + (edge === 'end' ? moved : -moved)))
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    start.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a focusable separator is a widget, the window splitter: its arrow keys move it.
    <div
      className="ad-resize"
      data-edge={edge}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      title={t('拖曳調整寬度，按兩下還原', 'Drag to resize; double-click to restore')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => onResize(edge === 'end' ? defaults.side.width : defaults.detail.width)}
      onKeyDown={event => {
        const step = event.shiftKey ? resizeStepLarge : resizeStep
        const grow = edge === 'end' ? 'ArrowRight' : 'ArrowLeft'
        const shrink = edge === 'end' ? 'ArrowLeft' : 'ArrowRight'
        if (event.key === grow) onResize(clamp(width + step))
        else if (event.key === shrink) onResize(clamp(width - step))
        else return
        event.preventDefault()
      }}
    />
  )
}

/** The slim strip a hidden panel leaves, whose button shows it again. */
export function Reveal({label, edge, onShow}: {label: string; edge: 'start' | 'end'; onShow: () => void}) {
  return (
    <div className="ad-reveal" data-edge={edge}>
      <button type="button" onClick={onShow} aria-label={label} title={label}>
        {edge === 'start' ? '›' : '‹'}
        <span className="ad-reveal-label">{label}</span>
      </button>
    </div>
  )
}

/**
 * The panels as a narrow window lays them out: a panel the reader left at its default width takes its narrower one,
 * so at the 1024px floor the diagram between them isn't squeezed to a third of the window. A width set by dragging stays.
 */
export function fittedPanels(panels: Panels, narrow: boolean): Panels {
  if (!narrow) return panels
  const fitted = (panel: Panel, wide: number, slim: number): Panel => (panel.width === wide ? {...panel, width: slim} : panel)
  return {
    side: fitted(panels.side, panelWidths.side, narrowPanelWidths.side),
    detail: fitted(panels.detail, panelWidths.detail, narrowPanelWidths.detail),
  }
}

/** The query for a window too narrow to give the details their column when they have nothing to show. */
const narrowQuery = `(max-width: ${narrowWindow}px)`

const subscribeNarrow = (onChange: () => void) => {
  const media = globalThis.matchMedia(narrowQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

/** Whether the window is narrow: at most `narrowWindow` wide, the 1024px floor among them. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => globalThis.matchMedia(narrowQuery).matches,
    () => false,
  )
}
