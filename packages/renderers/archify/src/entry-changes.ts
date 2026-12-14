// What a comparison did to an entry, told as a change: an entry whose signature changed is one entry modified (not one
// removed and one added), what changed directly (the entry itself, its owner type) apart from what its flow passes
// through, and how much a reviewer should look at it first.
import {riskRanks} from './constants.js'
import type {Member, Model} from './model-types.js'
import {reached} from './sequence-reach.js'
import type {Entry, SequenceModel} from './sequence-model.js'

/** What changed about a member, or about the owner type itself. */
export interface MemberChange {
  member: string
  owner: string
  status: 'added' | 'modified' | 'removed'
  /** A signature change (with the signature before and after), a body change, or the whole member or type. */
  what: 'signature' | 'body' | 'whole' | 'type'
  before?: string | undefined
  after?: string | undefined
}

export interface EntryChanges {
  /** The entry itself (added, removed, re-signed or its body changed) and its owner type. */
  direct: MemberChange[]
  /** The other members its flow passes through that changed, in the order the walk reaches them. */
  through: MemberChange[]
}

/** An entry as a pair of a removed and an added one would be told: the same owner, name and route. */
const pairKey = (entry: Entry) => `${entry.owner}\n${entry.label}\n${entry.detail ?? ''}`

/**
 * The entries with each removed one that an added one of the same owner, name and route replaces folded into it: one
 * entry, modified, naming the one it replaces (its signature changed, so the extractor gave it a new ID).
 */
export function pairEntries(entries: readonly Entry[]): Entry[] {
  const removed = new Map(entries.filter(entry => entry.status === 'removed').map(entry => [pairKey(entry), entry]))
  const added = new Set(entries.filter(entry => entry.status === 'added').map(pairKey))
  return entries.flatMap(entry => {
    const key = pairKey(entry)
    if (entry.status === 'removed' && added.has(key)) return []
    const was = entry.status === 'added' ? removed.get(key) : undefined
    return was ? [{...entry, status: 'modified', replaces: was.id}] : [entry]
  })
}

const signatureOf = (data: Record<string, unknown> | undefined) => (typeof data?.signature === 'string' ? data.signature : undefined)

/** A member's declaration in the code model, by its owner type. */
const memberIn = (code: Pick<Model, 'types'>, owner: string | undefined, id: string): Member | undefined =>
  owner === undefined ? undefined : code.types.get(owner)?.members.find(member => member.id === id)

/** What changed about a member, or nothing for one the comparison left as it was. */
function memberChange(code: Pick<Model, 'types'>, flows: SequenceModel, id: string): MemberChange | undefined {
  const owner = flows.owner.get(id) ?? ''
  const member = memberIn(code, owner, id)
  const status = member?.status ?? flows.byId.get(id)?.status
  if (status !== 'added' && status !== 'removed' && status !== 'modified') return undefined
  if (status !== 'modified') return {member: id, owner, status, what: 'whole'}
  const after = signatureOf(member?.data)
  const before = signatureOf(member?.before?.data)
  return before !== undefined && before !== after
    ? {member: id, owner, status, what: 'signature', before, after}
    : {member: id, owner, status, what: 'body'}
}

/** What changed directly: the entry itself (or the one it replaces), and its owner type when that changed. */
function directOf(code: Pick<Model, 'types'>, flows: SequenceModel, entry: Entry): MemberChange[] {
  const own: MemberChange | undefined = entry.replaces
    ? {
        member: entry.id,
        owner: entry.owner,
        status: 'modified',
        what: 'signature',
        before: signatureOf(memberIn(code, entry.owner, entry.replaces)?.data ?? flows.byId.get(entry.replaces)?.data),
        after: signatureOf(memberIn(code, entry.owner, entry.id)?.data ?? flows.byId.get(entry.id)?.data),
      }
    : memberChange(code, flows, entry.id)
  const type = code.types.get(entry.owner)
  const owner: MemberChange | undefined =
    type && (type.status === 'added' || type.status === 'removed' || type.status === 'modified')
      ? {member: entry.owner, owner: entry.owner, status: type.status, what: 'type'}
      : undefined
  return [own, owner].filter((each): each is MemberChange => each !== undefined)
}

/** What a comparison changed about an entry: directly, and along the flow from it as deep as a sequence follows it. */
export function changesOf(code: Pick<Model, 'types'>, flows: SequenceModel, entry: Entry): EntryChanges {
  const own = new Set([entry.id, entry.replaces])
  const through = [...reached(flows, entry.id).members].filter(id => !own.has(id)).flatMap(id => memberChange(code, flows, id) ?? [])
  return {direct: directOf(code, flows, entry), through}
}

/**
 * How early a reviewer should look at an entry, lowest first: removed, re-signed, added, changed directly, then only
 * passing through changes, then nothing changed.
 */
export function riskRank(entry: Entry, changes: EntryChanges | undefined): number {
  if (entry.status === 'removed') return riskRanks.removed
  if (entry.replaces) return riskRanks.resigned
  if (entry.status === 'added') return riskRanks.added
  if ((changes?.direct.length ?? 0) > 0) return riskRanks.direct
  return (changes?.through.length ?? 0) > 0 ? riskRanks.through : riskRanks.none
}

/** An entry's place in a review: its rank, how many changes its flow passes, and whether it changed directly. */
export interface Impact {
  rank: number
  through: number
  direct: boolean
}

/** Each changed entry's impact, worked out only for the entries a comparison changed. */
export function impactsOf(code: Pick<Model, 'types'>, flows: SequenceModel, entries: readonly Entry[]): Map<string, Impact> {
  return new Map(
    entries
      .filter(entry => entry.changed || entry.status !== 'unchanged')
      .map(entry => {
        const changes = changesOf(code, flows, entry)
        const rank = riskRank(entry, changes)
        return [entry.id, {rank, through: changes.through.length, direct: rank <= riskRanks.direct}] as const
      }),
  )
}

/** Orders entries for a review: by rank, then the more changes passed the earlier. */
export const byImpact =
  (impacts: ReadonlyMap<string, Impact>) =>
  (a: Entry, b: Entry): number => {
    const ia = impacts.get(a.id)
    const ib = impacts.get(b.id)
    return (ia?.rank ?? riskRanks.none) - (ib?.rank ?? riskRanks.none) || (ib?.through ?? 0) - (ia?.through ?? 0)
  }
