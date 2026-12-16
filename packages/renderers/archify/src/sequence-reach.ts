// What a flow reaches from its entry, and whether anything on it changed.
import {flowChangeLimit, sequenceDepth} from './constants.js'
import type {Entry, SequenceModel} from './sequence-model.js'

/** Whether any member or step reachable from `start` changed. */
export function flowChanged(model: SequenceModel, start: string): boolean {
  const seen = new Set<string>()
  const pending = [start]
  for (let id = pending.pop(); id !== undefined && seen.size < flowChangeLimit; id = pending.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    if (model.byId.get(id)?.status !== 'unchanged') return true
    for (const step of model.steps.get(id) ?? []) {
      if (step.status !== 'unchanged') return true
      pending.push(step.to)
    }
    pending.push(...(model.dispatches.get(id) ?? []))
  }
  return false
}

/**
 * What a flow from `entry` reaches, through calls, requests and dispatches to implementations, as deep as a sequence
 * diagram follows it: its members and the types that declare them.
 */
export function reached(model: SequenceModel, entry: string, depth = sequenceDepth): {members: Set<string>; types: Set<string>} {
  const members = new Set<string>([entry])
  const types = new Set<string>()
  let frontier = [entry]
  for (let level = 0; level <= depth && frontier.length; level++) {
    const next: string[] = []
    for (const member of frontier) {
      const owner = model.owner.get(member)
      if (owner) types.add(owner)
      for (const to of [...(model.steps.get(member) ?? []).map(step => step.to), ...(model.dispatches.get(member) ?? [])]) {
        if (members.has(to)) continue
        members.add(to)
        next.push(to)
      }
    }
    frontier = next
  }
  return {members, types}
}

/** The entries whose flow passes through each type (`reached`). */
export function entriesThrough(model: SequenceModel, depth = sequenceDepth): Map<string, Entry[]> {
  const through = new Map<string, Entry[]>()
  for (const entry of model.entries) {
    for (const type of reached(model, entry.id, depth).types) {
      const list = through.get(type) ?? []
      list.push(entry)
      through.set(type, list)
    }
  }
  return through
}

/** Whether nothing the entry's flow reaches lies outside its own type: no other type, outside service or table. */
export function callsNothing(model: SequenceModel, entry: string): boolean {
  const owner = model.owner.get(entry)
  return [...reached(model, entry).members].every(member => model.owner.get(member) === owner)
}
