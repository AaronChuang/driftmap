import {useLayoutEffect, useState, type ReactNode, type RefObject} from 'react'
import type {Rendered} from './archify/render.js'
import {actionsFlipAbove} from './constants.js'
import {t} from './words.js'

/** Where the selected card's actions float: above it, or below it when it is at the top, in the diagram's coordinates. */
export function useActionsAt(
  stage: RefObject<HTMLDivElement | null>,
  selected: string | null,
  scale: number,
  rendered: Rendered,
): {left: number; top: number; below: boolean} | null {
  const [at, setAt] = useState<{left: number; top: number; below: boolean} | null>(null)
  useLayoutEffect(() => {
    const card = selected ? stage.current?.querySelector(`[data-node-id="${selected}"]`) : null
    if (!stage.current || !card) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the actions sit by the card, whose place only layout knows.
      setAt(null)
      return
    }
    const origin = stage.current.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    // Above the card unless that runs off the diagram's top.
    // Nor over another card just above it, as in a class diagram's packed rows.
    const above = {top: box.top - actionsFlipAbove, bottom: box.top, left: box.left, right: box.right}
    const overCard = [...stage.current.querySelectorAll('[data-node-id]')].some(other => {
      if (other === card) return false
      const rect = other.getBoundingClientRect()
      return rect.bottom > above.top && rect.top < above.bottom && rect.right > above.left && rect.left < above.right
    })
    const below = box.top - origin.top < actionsFlipAbove || overCard
    setAt({left: box.left - origin.left + box.width / 2, top: (below ? box.bottom : box.top) - origin.top, below})
  }, [stage, selected, scale, rendered])
  return at
}

/** The selected card's actions: what the view offers, zooming onto it, tracing a route from it, and clearing it. */
export function CardActions({
  at,
  offered,
  onZoom,
  onTrace,
  onClear,
}: {
  at: {left: number; top: number; below: boolean}
  offered: ReactNode
  onZoom: () => void
  onTrace: () => void
  onClear: () => void
}) {
  return (
    <div className="ad-actions" role="toolbar" data-below={at.below ? '' : undefined} style={{left: at.left, top: at.top}}>
      {offered}
      <button type="button" onClick={onZoom} title={t('放大到它和相連的卡片', 'Zoom in on it and the cards it is joined to')}>
        {t('聚焦', 'Zoom to')}
      </button>
      <button type="button" onClick={onTrace} title={t('畫出它到另一張卡片的路徑', 'Trace the way from it to another card')}>
        {t('路徑…', 'Route…')}
      </button>
      <button type="button" onClick={onClear} aria-label={t('取消選取', 'Clear the selection')}>
        ✕
      </button>
    </div>
  )
}
