// A flow from one entry, a web action, a hosted service or a page event, as the calls it makes in order, across the
// types (and the outside services and database) it reaches, in Archify's sequence diagram format.

import type {Row} from './model.js'
import {drawingLocale, t} from './words.js'

export type EntryKind = 'http' | 'background' | 'ui'

export interface Entry {
  id: string
  label: string
  kind: EntryKind
  /** The type it belongs to. */
  owner: string
  ownerLabel: string
  /** Its route (`GET api/x`) or what triggers it (`(click) <button>`). */
  detail?: string | undefined
  /** Whether the flow from it changed, in a comparison. */
  changed: boolean
}

interface Step {
  to: string
  kind: 'calls' | 'requests' | 'contacts' | 'runs' | 'persists'
  order: number
  status: string
  candidate: boolean
  operation?: string | undefined
}

export interface SequenceModel {
  entries: Entry[]
  byId: Map<string, Row>
  /** The type that declares each member. */
  owner: Map<string, string>
  steps: Map<string, Step[]>
  dispatches: Map<string, string[]>
  /** The outside services a request to a web action stands for: drawn as that request instead. */
  requested: Set<string>
  /** The members each type declares. */
  members: Map<string, string[]>
}

const entryKinds: readonly EntryKind[] = ['http', 'background', 'ui']

export function buildSequenceModel(entities: readonly Row[], relationships: readonly Row[], comparing: boolean): SequenceModel {
  const byId = new Map(entities.map(row => [row.id, row]))
  const owner = new Map<string, string>()
  const steps = new Map<string, Step[]>()
  const dispatches = new Map<string, string[]>()
  const requested = new Set<string>()
  const add = (from: string, step: Step) => {
    const list = steps.get(from) ?? []
    list.push(step)
    steps.set(from, list)
  }
  relationships.forEach((row, index) => {
    const {from, to} = row
    if (!from || !to) return
    switch (row.kind) {
      case 'contains':
        if (byId.get(to)?.kind === 'member') owner.set(to, from)
        break
      case 'dispatches':
        dispatches.set(from, [...(dispatches.get(from) ?? []), to])
        break
      case 'requests':
        if (typeof row.data.external === 'string') requested.add(row.data.external)
      // falls through
      case 'calls':
      case 'contacts':
      case 'runs':
      case 'persists':
        add(from, {
          to,
          kind: row.kind,
          // Calls keep the order the method makes them; the rest follow, in the extraction's order.
          order: typeof row.data.order === 'number' ? row.data.order : 1e6 + index,
          status: row.status,
          candidate: row.data.candidate === true,
          operation: typeof row.data.operation === 'string' ? row.data.operation : undefined,
        })
        break
    }
  })
  for (const list of steps.values()) list.sort((a, b) => a.order - b.order)

  const members = new Map<string, string[]>()
  for (const [member, type] of owner) members.set(type, [...(members.get(type) ?? []), member])
  const model: SequenceModel = {entries: [], byId, owner, steps, dispatches, requested, members}
  for (const row of entities) {
    const kind = row.data.entry
    if (row.kind !== 'member' || !entryKinds.includes(kind as EntryKind)) continue
    const type = owner.get(row.id)
    model.entries.push({
      id: row.id,
      label: row.label,
      kind: kind as EntryKind,
      owner: type ?? '',
      ownerLabel: (type && byId.get(type)?.label) || '',
      detail: entryDetail(row),
      changed: comparing && flowChanged(model, row.id),
    })
  }
  model.entries.sort(
    (a, b) =>
      Number(b.changed) - Number(a.changed) ||
      entryKinds.indexOf(a.kind) - entryKinds.indexOf(b.kind) ||
      a.ownerLabel.localeCompare(b.ownerLabel) ||
      a.label.localeCompare(b.label),
  )
  return model
}

function entryDetail(row: Row): string | undefined {
  if (typeof row.data.route === 'string') {
    return [typeof row.data.httpMethod === 'string' ? row.data.httpMethod : undefined, row.data.route].filter(Boolean).join(' ')
  }
  const triggers = Array.isArray(row.data.triggers) ? row.data.triggers.filter(item => typeof item === 'string') : []
  return triggers.length ? triggers.join(', ') : undefined
}

/** Whether any member or step reachable from `start` changed. */
function flowChanged(model: SequenceModel, start: string): boolean {
  const seen = new Set<string>()
  const pending = [start]
  while (pending.length && seen.size < 5000) {
    const id = pending.pop()!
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

/** An Archify sequence diagram: what `renderSequence` reads. */
export interface SequenceDiagram {
  schema_version: 1
  diagram_type: 'sequence'
  meta: {title: string; output: string; locale: string; viewBox: [number, number]; column_fit: 'spread'; legend: {mode: 'hidden'}}
  participants: {id: string; type: string; label: string; sublabel?: string; change?: string; emphasis?: string}[]
  messages: {from: string; to: string; y: number; label: string; variant?: string; change?: string; note?: string}[]
  activations: {participant: string; from: number; to: number; type: string}[]
  segments: []
  cards: []
}

export interface DrawnSequence {
  diagram: SequenceDiagram
  /** The type each participant stands for (none for the outside services and the database). */
  typeOf: Map<string, string>
  /** Whether the flow went on past what is drawn. */
  truncated: boolean
  /** What the flow reaches that a reader may show or hide, in the order it reaches them. */
  reached: Reached[]
}

/** What a participant is to a flow: see `roleOf`; the database and an outside service are `store` and `external`. */
export type Role = 'actor' | 'data' | 'utility' | 'store' | 'external'

export interface Reached {
  /** A type's ID, `database`, or `external:` and the service's name. */
  key: string
  label: string
  role: Role
  shown: boolean
}

/** Whether a reached participant is drawn; a hidden one is noted under the messages it takes part in. */
export type Shows = (key: string, role: Role) => boolean

/** Draws what does work, the database and outside services; notes data objects and utility classes. */
export const showsActors: Shows = (_key, role) => role !== 'data' && role !== 'utility'

const dataMembers = new Set(['field', 'property', 'constructor', 'event'])

/**
 * What a type is to a flow: `data`, an object that carries values (a record, an enum, a class of fields, properties
 * and constructors); `utility`, a static class; else `actor`, an object that does work.
 */
function roleOf(model: SequenceModel, type: string): Role {
  const row = model.byId.get(type)
  const kind = String(row?.data.typeKind ?? '')
  if (row?.data.static === true && kind !== 'module') return 'utility'
  if (kind.startsWith('record') || kind === 'enum' || kind === 'struct') return 'data'
  if (kind !== 'class') return 'actor'
  const members = model.members.get(type) ?? []
  return members.length && members.every(member => dataMembers.has(String(model.byId.get(member)?.data.memberKind))) ? 'data' : 'actor'
}

const firstY = 160
const spacing = 34
const columnWidth = 210
/** About how many characters of a note fit on a line between two lifelines, and how tall a line is. */
const noteLineCharacters = 36
const noteLineHeight = 11

interface Message {
  from: string
  to: string
  label: string
  variant?: string | undefined
  change?: string | undefined
  /** What hidden participants did while this message ran (objects created, calls made) and how often. */
  asides: Map<string, number>
  repeats: number
}

/**
 * The sequence diagram of the flow from `entryId`: a message for each call from one type to another, a request
 * across languages, an outside service it contacts and a statement or entity write it sends to the database, in
 * the order they happen, depth first. A call within one type draws no message (Archify draws none to itself) but its
 * own calls follow; an interface call goes on in its one implementation. At most `limit` messages, `depth` deep.
 *
 * A participant `shows` hides is noted under the message the step runs in instead (`建立 AttachmentInfo ·
 * LogText.Clean() ×3`), and a hidden type's own calls are drawn from the participant that called it. The entry's type
 * and the web actions requests reach are always drawn.
 */
export function sequenceDiagram(
  model: SequenceModel,
  entryId: string,
  {
    comparing = false,
    limit = 80,
    depth = 10,
    shows = showsActors,
  }: {comparing?: boolean; limit?: number; depth?: number; shows?: Shows} = {},
): DrawnSequence | undefined {
  const entry = model.byId.get(entryId)
  const start = model.owner.get(entryId)
  if (!entry || !start) return undefined
  const participants = new Map<string, SequenceDiagram['participants'][number]>()
  const typeOf = new Map<string, string>()
  const ids = new Map<string, string>()
  const participant = (key: string, make: () => Omit<SequenceDiagram['participants'][number], 'id'>, type?: string) => {
    const known = ids.get(key)
    if (known) return known
    const id = `p${ids.size}`
    ids.set(key, id)
    participants.set(id, {id, ...make()})
    if (type) typeOf.set(id, type)
    return id
  }
  const typeParticipant = (type: string) =>
    participant(
      `type:${type}`,
      () => {
        const row = model.byId.get(type)
        const project = typeof row?.data.project === 'string' ? row.data.project : undefined
        const change = comparing ? typeChange(model, type) : undefined
        return {
          type: project?.endsWith('.csproj') ? 'backend' : 'frontend',
          label: row?.label || type,
          ...(project ? {sublabel: project.split('/').at(-1)!} : {}),
          ...(change ? {change} : {}),
        }
      },
      type,
    )
  const messages: Message[] = []
  // Bars, by the messages they span.
  const bars: {participant: string; first: number; last: number}[] = []
  const reached = new Map<string, Reached>()
  // Whether a participant is drawn, noting it as reached.
  const drawn = (key: string, label: string, role: Role, fixed = false) => {
    const known = reached.get(key)
    if (known) return known.shown
    // Drawn already as the entry's type or a request's web action.
    if (ids.has(`type:${key}`)) return true
    const shown = fixed || shows(key, role)
    if (!fixed) reached.set(key, {key, label, role, shown})
    return shown
  }
  // Notes from the entry's own method before it sends a message, for the first one it sends.
  let early = new Map<string, number>()
  let truncated = false

  // Sends a message; the same call made again straight after reads as one: `Clean() ×3`. Returns its index.
  const send = (from: string, to: string, label: string, status: string, variant?: string) => {
    const last = messages.at(-1)
    const change = comparing && status !== 'unchanged' ? status : undefined
    const text = clip(label, 48)
    if (last && last.from === from && last.to === to && last.variant === variant && last.change === change && last.label === text) {
      last.repeats += 1
      return messages.length - 1
    }
    messages.push({from, to, label: text, variant, change, asides: new Map(), repeats: 1})
    return messages.length - 1
  }
  const aside = (index: number | undefined, text: string) => {
    const into = index === undefined ? early : messages[index]!.asides
    into.set(text, (into.get(text) ?? 0) + 1)
  }

  const root = typeParticipant(start)
  // Walks the member's steps; `here` is the participant it runs in, `incoming` the message that runs it.
  const walk = (member: string, here: string, level: number, path: Set<string>, incoming: number | undefined) => {
    // Where this method's notes go: the message running it, else (the entry) the last one it sent.
    let noteTo = incoming
    const sendHere = (to: string, label: string, status: string, variant?: string) => {
      const index = send(here, to, label, status, variant)
      if (incoming === undefined) {
        noteTo = index
        for (const [text, count] of early) messages[index]!.asides.set(text, (messages[index]!.asides.get(text) ?? 0) + count)
        early = new Map()
      }
      return index
    }
    for (const step of model.steps.get(member) ?? []) {
      if (messages.length >= limit) {
        truncated = true
        return
      }
      const target = model.byId.get(step.to)
      if (!target) continue
      if (step.kind === 'runs' || step.kind === 'persists') {
        const label = step.kind === 'runs' ? sqlLabel(target.label) : `${step.operation ?? 'Save'} ${target.label}`
        if (drawn('database', t('資料庫', 'Database'), 'store'))
          sendHere(
            participant('database', () => ({type: 'database', label: t('資料庫', 'Database')})),
            label,
            step.status,
          )
        else aside(noteTo, label)
        continue
      }
      if (step.kind === 'contacts') {
        if (model.requested.has(step.to)) continue
        const key =
          target.data.category === 'package' && typeof target.data.assembly === 'string'
            ? target.data.assembly
            : t('外部服務', 'Outside service')
        if (drawn(`external:${key}`, key, 'external')) {
          sendHere(
            participant(`external:${key}`, () => ({type: 'external', label: key})),
            externalLabel(target),
            step.status,
            'dashed',
          )
        } else aside(noteTo, externalLabel(target))
        continue
      }
      // A call or a request: to an interface member's one implementation where there is one.
      const implementations = model.dispatches.get(step.to) ?? []
      const callee = implementations.length === 1 ? implementations[0]! : step.to
      const type = model.owner.get(callee)
      if (!type || !model.byId.has(type) || model.byId.get(type)?.data.stub === true) continue
      const constructor = model.byId.get(callee)?.data.memberKind === 'constructor'
      const name = constructor ? 'new' : (model.byId.get(callee)?.label ?? '')
      const deeper = level < depth && !path.has(callee)
      const label = model.byId.get(type)?.label ?? ''
      const role = roleOf(model, type)
      if (!drawn(type, label, role, type === start || step.kind === 'requests')) {
        aside(noteTo, constructor ? `${creating()}${label}` : `${label}.${name}()`)
        // Its own calls go on, from the participant that called it.
        if (deeper) walk(callee, here, level + 1, new Set([...path, callee]), noteTo)
        continue
      }
      const there = typeParticipant(type)
      if (there === here) {
        if (deeper) walk(callee, here, level + 1, new Set([...path, callee]), noteTo)
        continue
      }
      const sent = sendHere(
        there,
        step.kind === 'requests' ? `HTTP ${name}` : `${name}()`,
        step.status,
        step.kind === 'requests' ? 'emphasis' : undefined,
      )
      const before = messages.length
      if (deeper) walk(callee, there, level + 1, new Set([...path, callee]), sent)
      // Where it called on, its bar spans its own calls.
      if (messages.length > before) bars.push({participant: there, first: sent, last: messages.length - 1})
    }
  }
  walk(entryId, root, 0, new Set([entryId]), undefined)
  if (messages.length) bars.push({participant: root, first: 0, last: messages.length - 1})

  // Each message below the last, and below its note.
  const notes = messages.map(each => noteOf(each.asides))
  const ys: number[] = []
  messages.forEach((_, index) => {
    ys.push(index ? ys[index - 1]! + spacing + noteHeight(notes[index - 1]) : firstY)
  })
  const bottom = (index: number) => ys[index]! + noteHeight(notes[index])
  const columns = Math.max(participants.size, 2)
  const height = (messages.length ? bottom(messages.length - 1) : firstY) + 90
  return {
    diagram: {
      schema_version: 1,
      diagram_type: 'sequence',
      meta: {
        title: `${model.byId.get(start)?.label ?? ''}.${entry.label}`,
        output: 'sequence.html',
        locale: drawingLocale(),
        viewBox: [Math.max(920, 100 + columns * columnWidth), Math.max(480, height)],
        column_fit: 'spread',
        legend: {mode: 'hidden'},
      },
      participants: [...participants.values()].map(each => (each.id === root ? {...each, emphasis: 'primary'} : each)),
      messages: messages.map((each, index) => ({
        from: each.from,
        to: each.to,
        y: ys[index]!,
        label: each.repeats > 1 ? `${each.label} ×${each.repeats}` : each.label,
        ...(each.variant ? {variant: each.variant} : {}),
        ...(each.change ? {change: each.change} : {}),
        ...(notes[index] ? {note: notes[index]} : {}),
      })),
      activations: bars.map(({participant: id, first, last}) => ({
        participant: id,
        from: ys[first]! - (id === root ? 8 : 4),
        to: bottom(last) + (id === root ? 8 : 6),
        type: participants.get(id)!.type,
      })),
      segments: [],
      cards: [],
    },
    typeOf,
    truncated,
    reached: [...reached.values()],
  }
}

/** How a note starts that names a data object created. */
const creating = () => t('建立 ', 'new ')

/** A message's note: the data objects created, then the utility calls made, each with how often. */
function noteOf(asides: ReadonlyMap<string, number>): string | undefined {
  if (!asides.size) return undefined
  const items = [...asides].map(([text, count]) => (count > 1 ? `${text} ×${count}` : text))
  const created = creating()
  return [...items.filter(item => item.startsWith(created)), ...items.filter(item => !item.startsWith(created))].join(' · ')
}

function noteHeight(note: string | undefined): number {
  return note ? Math.ceil(note.length / noteLineCharacters) * noteLineHeight + 6 : 0
}

function typeChange(model: SequenceModel, type: string): string | undefined {
  const status = model.byId.get(type)?.status
  if (status === 'added' || status === 'removed') return status
  for (const [member, owner] of model.owner) if (owner === type && model.byId.get(member)?.status !== 'unchanged') return 'modified'
  return undefined
}

function clip(text: string, length: number): string {
  const line = text.replace(/\s+/gu, ' ').trim()
  return line.length > length ? `${line.slice(0, length - 1)}…` : line
}

/** A statement by what it does to which table: `SELECT … FROM dbo.PanelSite`. */
function sqlLabel(statement: string): string {
  const verb = /\b(select|insert|update|delete|merge|exec(?:ute)?)\b/iu.exec(statement)?.[1]?.toUpperCase()
  const table = /\b(?:from|into|update|join)\s+([\w.[\]]+)/iu.exec(statement)?.[1]
  return verb && table ? `${verb} … ${table}` : clip(statement, 40)
}

function externalLabel(external: Row): string {
  const assembly = typeof external.data.assembly === 'string' ? external.data.assembly : undefined
  return assembly && external.label.startsWith(`${assembly}: `) ? external.label.slice(assembly.length + 2) : external.label
}

interface Diagnostic {
  code?: string
  subject?: {path?: string}
}

/**
 * `render(diagram)`, with a participant's name too long for its box shortened (`DirectoryProvisioningSer…`) and its
 * project left out until Archify fits them; any other problem is thrown as Archify reported it.
 */
/**
 * What a flow from `entry` reaches, through calls, requests and dispatches to implementations, as deep as a sequence
 * diagram follows it: its members and the types that declare them.
 */
export function reached(model: SequenceModel, entry: string, depth = 10): {members: Set<string>; types: Set<string>} {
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
export function entriesThrough(model: SequenceModel, depth = 10): Map<string, Entry[]> {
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

export function fitParticipants(diagram: SequenceDiagram, render: (diagram: SequenceDiagram) => string): string {
  const current = structuredClone(diagram)
  for (let attempt = 0; ; attempt++) {
    try {
      return render(structuredClone(current))
    } catch (error) {
      const diagnostics = (error as {archifyDiagnostics?: Diagnostic[]}).archifyDiagnostics ?? []
      const fit = (code?: string) => code === 'sequence/participant-label-overflow' || code === 'sequence/participant-sublabel-overflow'
      if (attempt >= 40 || !diagnostics.length || !diagnostics.every(({code}) => fit(code))) throw error
      for (const {code, subject} of diagnostics) {
        const participant = current.participants[Number(/^\/participants\/(\d+)\//u.exec(subject?.path ?? '')?.[1])]
        if (!participant) throw error
        if (code === 'sequence/participant-sublabel-overflow') delete participant.sublabel
        else participant.label = `${participant.label.replace(/…$/u, '').slice(0, -2)}…`
      }
    }
  }
}
