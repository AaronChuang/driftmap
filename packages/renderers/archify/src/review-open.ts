// Where a queue item opens, and opening it as a step through the queue: remembered as seen, the bar then shown.
import {queueKey, type QueueItem} from './review-queue.js'
import {showingClass, showingEntry, showingTable, type Change} from './view-state.js'

/** Where an item opens: an entry in its sequence, a member in its class, a table in the ERD, the rest in the analysis. */
function opening(item: QueueItem): Change {
  if (item.kind === 'route') return showingEntry('sequence', item.subject)
  if (item.kind === 'table') return showingTable(item.subject)
  if (item.kind === 'api' && item.owner !== undefined) {
    const owner = item.owner
    return state => ({...showingClass(owner)(state), pickedMember: item.subject === owner ? null : item.subject})
  }
  return () => ({tab: 'analysis', analysisView: 'change', finding: item.finding ?? 'overview'})
}

/** Opens an item and remembers that the reader did, the latest last; the chip then shows where they are. */
export const visiting =
  (item: QueueItem): Change =>
  state => ({
    ...opening(item)(state),
    reviewed: [...state.reviewed.filter(key => key !== queueKey(item)), queueKey(item)],
    reviewing: true,
  })
