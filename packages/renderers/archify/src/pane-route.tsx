import type {Route} from './path.js'
import {nounCount, t} from './words.js'

/** A route being traced from its first card. */
export interface Tracing {
  card: string
  name: string
}

/** A route traced between two cards, the way found if any, and the names of the cards on it. */
export interface Traced {
  from: string
  to: string
  found: Route | undefined
  names: Map<string, string>
}

/** The way a traced route is shown: one with at least one step. */
export const shownRoute = (route: Traced | null) => (route?.found && route.found.cards.length > 1 ? route.found : undefined)

/** Above the diagram, while a route is traced or shown: where it starts, or the way it takes, and how to stop. */
export function RouteBar({
  tracing,
  route,
  onCancel,
  onClear,
}: {
  tracing: Tracing | null
  route: Traced | null
  onCancel: () => void
  onClear: () => void
}) {
  if (tracing) {
    return (
      <div className="ad-route" role="status">
        <span>{t(`從 ${tracing.name} 出發：點另一張卡片畫出路徑`, `From ${tracing.name}: click another card to trace the way`)}</span>
        <button type="button" onClick={onCancel}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    )
  }
  if (!route) return null
  const shown = shownRoute(route)
  const from = route.names.get(route.from) ?? route.from
  const to = route.names.get(route.to) ?? route.to
  return (
    <div className="ad-route" role="status">
      {shown ? (
        <>
          <span className="ad-route-cards">{shown.cards.map(card => route.names.get(card) ?? card).join(' → ')}</span>
          <span>
            {t(`${shown.cards.length - 1} 步`, nounCount(shown.cards.length - 1, 'step', 'steps'))}
            {directionNote(shown.direction)}
          </span>
        </>
      ) : (
        <span>{t(`${from} 和 ${to} 之間沒有相連的線`, `No lines join ${from} and ${to}`)}</span>
      )}
      <button type="button" onClick={onClear}>
        {t('清除路徑', 'Clear the route')}
      </button>
    </div>
  )
}

function directionNote(direction: Route['direction']): string {
  if (direction === 'backward') return t('（沿線反向）', ' (against the lines)')
  if (direction === 'either') return t('（線的方向不一致）', ' (lines both ways)')
  return ''
}
