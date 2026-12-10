// A sequence diagram's participants: each type, the database and each outside service once, and which are drawn.
import {isFrontend, placeOf} from './model.js'
import type {SequenceModel} from './sequence-model.js'
import {typeChange, type Reached, type Role, type Shows} from './sequence-roles.js'

/** A participant as Archify reads it. */
export interface Participant {
  id: string
  type: string
  label: string
  sublabel?: string
  change?: string
  emphasis?: string
}

/** The participants a flow reaches, by key, and whether `shows` draws each. */
export class Cast {
  readonly participants = new Map<string, Participant>()
  /** The type each participant stands for (none for the outside services and the database). */
  readonly typeOf = new Map<string, string>()
  readonly reached = new Map<string, Reached>()
  readonly #model: SequenceModel
  readonly #comparing: boolean
  readonly #shows: Shows
  readonly #ids = new Map<string, string>()

  constructor(model: SequenceModel, comparing: boolean, shows: Shows) {
    this.#model = model
    this.#comparing = comparing
    this.#shows = shows
  }

  /** The participant `key` names, made by `make` the first time. */
  participant(key: string, make: () => Omit<Participant, 'id'>, type?: string): string {
    const known = this.#ids.get(key)
    if (known) return known
    const id = `p${this.#ids.size}`
    this.#ids.set(key, id)
    this.participants.set(id, {id, ...make()})
    if (type) this.typeOf.set(id, type)
    return id
  }

  /** A type's participant: where it is, and how it changed in a comparison. */
  typeParticipant(type: string): string {
    return this.participant(
      `type:${type}`,
      () => {
        const row = this.#model.byId.get(type)
        const place = row ? placeOf(row.data) : undefined
        const change = this.#comparing ? typeChange(this.#model, type) : undefined
        return {
          type: row && isFrontend(row.data) ? 'frontend' : 'backend',
          label: (row?.label ?? '') || type,
          ...(place ? {sublabel: place.split('/').at(-1) ?? place} : {}),
          ...(change ? {change} : {}),
        }
      },
      type,
    )
  }

  /** Whether a participant is drawn, noting it as reached; a `fixed` one is always drawn and not offered to hide. */
  drawn(key: string, label: string, role: Role, fixed = false): boolean {
    const known = this.reached.get(key)
    if (known) return known.shown
    // Drawn already as the entry's type or a request's web action.
    if (this.#ids.has(`type:${key}`)) return true
    const shown = fixed || this.#shows(key, role)
    if (!fixed) this.reached.set(key, {key, label, role, shown})
    return shown
  }
}
