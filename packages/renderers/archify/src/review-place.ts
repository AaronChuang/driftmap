// Where the reader is in 「先看這些」: the item the view shows (so back and forward move the place too), else the one
// opened last; and where a step from there goes.
import {queueKey, type QueueItem, type ReviewQueue} from './review-queue.js'
import type {ViewState} from './view-state.js'

/** The views an entry is shown in. */
const entryTabs: ReadonlySet<ViewState['tab']> = new Set(['sequence', 'dataflow', 'slices'])

/**
 * Whether the view shows an item: where opening it went, whatever led there (a step, back, forward, a link). `loose`
 * takes a member's type for the member: going back returns to the type, not to the member that was picked in it.
 */
function shows(item: QueueItem, state: ViewState, loose = false): boolean {
  if (item.kind === 'route') return entryTabs.has(state.tab) && state.entryChosen === item.subject
  if (item.kind === 'table') return state.tab === 'erd' && state.tableChosen === item.subject
  if (item.kind === 'api' && item.owner !== undefined) {
    const member = item.subject === item.owner ? null : item.subject
    const picks = loose ? state.pickedMember === null || state.pickedMember === member : state.pickedMember === member
    return state.tab === 'class' && state.picked === item.owner && picks
  }
  return state.tab === 'analysis' && state.finding === (item.finding ?? 'overview')
}

/**
 * Where the reader is in the queue: the item the view shows, so going back or forward moves the place with the view;
 * else, when the view shows none, the one opened last (-1 for none), and whether the view shows it.
 */
export function placeIn(queue: ReviewQueue, state: ViewState): {at: number; shown: boolean} {
  const exact = queue.all.findIndex(item => shows(item, state))
  const showing = exact >= 0 ? exact : queue.all.findIndex(item => shows(item, state, true))
  if (showing >= 0) return {at: showing, shown: true}
  return {at: queue.all.map(queueKey).indexOf(state.reviewed.at(-1) ?? ''), shown: false}
}

/** The item a step goes to: after the place for n, before it for p; the first unopened with no place. */
export function stepTo(queue: ReviewQueue, state: ViewState, step: number): QueueItem | undefined {
  const {at, shown} = placeIn(queue, state)
  if (at < 0) return queue.all.find(item => !state.reviewed.includes(queueKey(item))) ?? queue.all[0]
  // Away from the item, p comes back to it and n goes on past it.
  if (!shown && step < 0) return queue.all[at]
  return queue.all[at + step]
}
