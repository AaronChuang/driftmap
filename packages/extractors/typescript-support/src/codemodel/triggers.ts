// The triggers a framework starts a member's flow from, by member name.
import type {Builder} from './builder.js'

/** Triggers by the member they start a flow from. */
export type Triggers = Map<string, Set<string>>

export function addTrigger(triggers: Triggers, name: string, trigger: string): void {
  const set = triggers.get(name) ?? new Set<string>()
  set.add(trigger)
  triggers.set(name, set)
}

/** Marks `id` as a UI entry started by `triggers` too, beside any it has. */
export function markTriggers(builder: Builder, id: string, triggers: Iterable<string>): void {
  const marked = builder.entities.get(id)?.data?.triggers
  const before = Array.isArray(marked) ? marked.filter(each => typeof each === 'string') : []
  builder.mark(id, {entry: 'ui', triggers: [...new Set([...before, ...triggers])].toSorted()})
}
