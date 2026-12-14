// What ⌘K jumps to: the model's types, entries, tables, namespaces and projects, and which of them a query finds.
import {namespaceLabel, projectLabel, relativeNamespace} from './architecture-scope.js'
import type {ArchitectureModel, Scope} from './architecture-model.js'
import {jumpLimit, recentLimit, matchRank} from './constants.js'
import type {DatabaseModel} from './database-model.js'
import type {Model} from './model-types.js'
import type {SequenceModel} from './sequence-model.js'

export type JumpKind = 'type' | 'entry' | 'table' | 'namespace' | 'project'

/** Somewhere to jump to, by its name and where it is. */
export interface JumpItem {
  kind: JumpKind
  id: string
  label: string
  detail: string
  changed: boolean
  /** The scope a namespace or project stands for. */
  scope?: Scope | undefined
}

interface Sources {
  code: Pick<Model, 'types'>
  flows: Pick<SequenceModel, 'entries'>
  database: Pick<DatabaseModel, 'tables'>
  structure: Pick<ArchitectureModel, 'types'>
}

/** The namespaces and projects the types are in, each changed when a type in it changed. */
function places(structure: Sources['structure']): JumpItem[] {
  const byKey = new Map<string, JumpItem>()
  const add = (item: JumpItem) => {
    const known = byKey.get(`${item.kind}:${item.id}`)
    if (known) known.changed ||= item.changed
    else byKey.set(`${item.kind}:${item.id}`, item)
  }
  for (const {project, namespace, changed} of structure.types.values()) {
    add({kind: 'project', id: project, label: projectLabel(project), detail: project, changed, scope: {level: 'project', project}})
    add({
      kind: 'namespace',
      id: `${project}\n${namespace}`,
      label: namespaceLabel(namespace),
      detail: `${relativeNamespace(project, namespace)} · ${projectLabel(project)}`,
      changed,
      scope: {level: 'namespace', project, namespace},
    })
  }
  return [...byKey.values()]
}

/** Everything ⌘K can jump to. */
export function jumpItems({code, flows, database, structure}: Sources): JumpItem[] {
  const where = (type: string) => {
    const info = structure.types.get(type)
    return info ? `${relativeNamespace(info.project, info.namespace)} · ${projectLabel(info.project)}` : ''
  }
  return [
    ...[...code.types.values()].map(type => ({
      kind: 'type' as const,
      id: type.id,
      label: type.label,
      detail: where(type.id),
      changed: type.changed,
    })),
    ...flows.entries.map(entry => ({
      kind: 'entry' as const,
      id: entry.id,
      label: entry.label,
      detail: [entry.detail, where(entry.owner)].filter(Boolean).join(' · '),
      changed: entry.changed,
    })),
    ...[...database.tables.values()].map(table => ({
      kind: 'table' as const,
      id: table.id,
      label: table.label,
      detail: table.context,
      changed: table.changed,
    })),
    ...places(structure),
  ]
}

/** How well `label` matches `word`: whole, at its start, at a word's start, anywhere; none. */
function closeness(label: string, word: string): number | undefined {
  const text = label.toLowerCase()
  if (text === word) return matchRank.whole
  if (text.startsWith(word)) return matchRank.start
  const at = text.indexOf(word)
  if (at < 0) return undefined
  // A word starts after a separator or where an uppercase letter follows a lowercase one (`IamAccount`).
  const before = label.charAt(at - 1)
  const starts = /[^\p{L}\p{N}]/u.test(before) || (label.charAt(at) !== text.charAt(at) && before === before.toLowerCase())
  return starts ? matchRank.word : matchRank.inside
}

/**
 * The items a query finds, best first: every word of it in the name or where the item is, ranked by how well the first
 * matches the name (a match only in where it is last), changed ones ahead of equal matches in a comparison, then the
 * shorter name. Without a query, the changed items in a comparison, else none.
 */
export function found(items: readonly JumpItem[], query: string, comparing: boolean, recent: readonly string[] = []): JumpItem[] {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const [first] = words
  // Nothing typed: the places just visited, then in a comparison what changed, so the box never opens empty.
  if (first === undefined) {
    const visited = recent.flatMap(id => items.filter(item => item.id === id).slice(0, 1))
    const changed = comparing ? items.filter(item => item.changed && !recent.includes(item.id)) : []
    return [...visited, ...changed].slice(0, jumpLimit)
  }
  const scored = items.flatMap(item => {
    const text = `${item.label} ${item.detail}`.toLowerCase()
    if (!words.every(word => text.includes(word))) return []
    return [{item, score: closeness(item.label, first) ?? matchRank.place}]
  })
  return scored
    .toSorted(
      (a, b) =>
        a.score - b.score ||
        Number(comparing && b.item.changed) - Number(comparing && a.item.changed) ||
        a.item.label.length - b.item.label.length ||
        a.item.label.localeCompare(b.item.label),
    )
    .slice(0, jumpLimit)
    .map(each => each.item)
}

/** The things the places visited centred on or picked, the latest first, each once: what the empty box offers. */
export function recentOf(
  history: readonly {chosen: string | null; entryChosen: string | null; tableChosen: string | null | undefined; picked: string | null}[],
): string[] {
  const ids = history.toReversed().flatMap(place => [place.picked, place.chosen, place.entryChosen, place.tableChosen])
  return [...new Set(ids.filter((id): id is string => typeof id === 'string'))].slice(0, recentLimit)
}
