// The triggers a framework starts a member's flow from, by member name.
/** Triggers by the member they start a flow from. */
export type Triggers = Map<string, Set<string>>

export function addTrigger(triggers: Triggers, name: string, trigger: string): void {
  const set = triggers.get(name) ?? new Set<string>()
  set.add(trigger)
  triggers.set(name, set)
}
