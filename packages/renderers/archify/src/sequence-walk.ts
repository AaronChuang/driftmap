// Walking a flow into a sequence diagram's participants, messages and bars, depth first, in the order it happens.
import type {Row} from './model.js'
import {Cast} from './sequence-cast.js'
import {creating, externalLabel, outsideName, sqlLabel} from './sequence-labels.js'
import {sendMessage, type Message} from './sequence-messages.js'
import type {SequenceModel, Step} from './sequence-model.js'
import {roleOf, type Shows} from './sequence-roles.js'
import {t} from './words.js'

/** A participant's bar, by the messages it spans. */
export interface Bar {
  participant: string
  first: number
  last: number
}

export interface WalkOptions {
  /** The entry's type. */
  start: string
  comparing: boolean
  limit: number
  depth: number
  shows: Shows
}

/** Where a method runs while it is walked: its participant, how deep, the members on the way, and where its notes go. */
interface Call {
  here: string
  level: number
  path: Set<string>
  /** The message that runs it; none for the entry. */
  incoming: number | undefined
  /** Where its notes go: the message running it, else (the entry) the last one it sent. */
  noteTo: number | undefined
}

/**
 * The participants and messages of one flow, as walking it draws them. A participant the cast hides is noted under
 * the message the step runs in instead, and a hidden type's own calls are drawn from the participant that called it.
 */
export class FlowDrawing {
  readonly cast: Cast
  readonly messages: Message[] = []
  readonly bars: Bar[] = []
  /** The entry's type's participant. */
  readonly root: string
  /** Whether the flow went on past what is drawn. */
  truncated = false
  readonly #model: SequenceModel
  readonly #options: WalkOptions
  /** Notes from the entry's own method before it sends a message, for the first one it sends. */
  #early = new Map<string, number>()

  constructor(model: SequenceModel, options: WalkOptions) {
    this.#model = model
    this.#options = options
    this.cast = new Cast(model, options.comparing, options.shows)
    this.root = this.cast.typeParticipant(options.start)
  }

  /** Walks the member's steps; `here` is the participant it runs in, `incoming` the message that runs it. */
  walk(member: string, here: string, level: number, path: Set<string>, incoming: number | undefined): void {
    const call: Call = {here, level, path, incoming, noteTo: incoming}
    for (const step of this.#model.steps.get(member) ?? []) {
      if (this.messages.length >= this.#options.limit) {
        this.truncated = true
        return
      }
      const target = this.#model.byId.get(step.to)
      if (!target) continue
      if (step.kind === 'runs' || step.kind === 'persists') this.#toDatabase(call, step, target)
      else if (step.kind === 'contacts') this.#toOutside(call, step, target)
      else this.#toMember(call, step)
    }
  }

  #toDatabase(call: Call, step: Step, target: Row): void {
    const label = step.kind === 'runs' ? sqlLabel(target.label) : `${step.operation ?? 'Save'} ${target.label}`
    const name = t('資料庫', 'Database')
    if (!this.cast.drawn('database', name, 'store')) {
      this.#aside(call.noteTo, label)
      return
    }
    this.#send(
      call,
      this.cast.participant('database', () => ({type: 'database', label: name})),
      label,
      step.status,
    )
  }

  #toOutside(call: Call, step: Step, target: Row): void {
    if (this.#model.requested.has(step.to)) return
    const key = outsideName(target)
    if (!this.cast.drawn(`external:${key}`, key, 'external')) {
      this.#aside(call.noteTo, externalLabel(target))
      return
    }
    const there = this.cast.participant(`external:${key}`, () => ({type: 'external', label: key}))
    this.#send(call, there, externalLabel(target), step.status, 'dashed')
  }

  /** A call or a request: to an interface member's one implementation where there is one. */
  #toMember(call: Call, step: Step): void {
    const model = this.#model
    const implementations = model.dispatches.get(step.to) ?? []
    const callee = (implementations.length === 1 ? implementations[0] : undefined) ?? step.to
    const type = model.owner.get(callee)
    if (!type || !model.byId.has(type) || model.byId.get(type)?.data.stub === true) return
    const constructor = model.byId.get(callee)?.data.memberKind === 'constructor'
    const name = constructor ? 'new' : (model.byId.get(callee)?.label ?? '')
    const goOn = (here: string, incoming: number | undefined) => {
      if (call.level < this.#options.depth && !call.path.has(callee)) {
        this.walk(callee, here, call.level + 1, new Set([...call.path, callee]), incoming)
      }
    }
    const label = model.byId.get(type)?.label ?? ''
    if (!this.cast.drawn(type, label, roleOf(model, type), type === this.#options.start || step.kind === 'requests')) {
      this.#aside(call.noteTo, constructor ? `${creating()}${label}` : `${label}.${name}()`)
      // Its own calls go on, from the participant that called it.
      goOn(call.here, call.noteTo)
      return
    }
    const there = this.cast.typeParticipant(type)
    if (there === call.here) {
      goOn(call.here, call.noteTo)
      return
    }
    const request = step.kind === 'requests'
    const sent = this.#send(call, there, request ? `HTTP ${name}` : `${name}()`, step.status, request ? 'emphasis' : undefined)
    const before = this.messages.length
    goOn(there, sent)
    // Where it called on, its bar spans its own calls.
    if (this.messages.length > before) this.bars.push({participant: there, first: sent, last: this.messages.length - 1})
  }

  /** Sends a message from where `call` runs; the entry's first one takes the notes made before it. */
  #send(call: Call, to: string, label: string, status: string, variant?: string): number {
    const change = this.#options.comparing && status !== 'unchanged' ? status : undefined
    const index = sendMessage(this.messages, {from: call.here, to, label, variant, change})
    if (call.incoming === undefined) {
      call.noteTo = index
      const asides = this.messages[index]?.asides
      if (asides) for (const [text, count] of this.#early) asides.set(text, (asides.get(text) ?? 0) + count)
      this.#early = new Map()
    }
    return index
  }

  #aside(index: number | undefined, text: string): void {
    const into = index === undefined ? this.#early : this.messages[index]?.asides
    into?.set(text, (into.get(text) ?? 0) + 1)
  }
}
