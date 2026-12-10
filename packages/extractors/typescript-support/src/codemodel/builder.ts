// The entities and relationships a code model collects, each recorded once.
import type {Entity, Evidence, Json, Relationship} from '../types.js'

export type Data = Record<string, Json>

export class Builder {
  readonly entities = new Map<string, Entity>()
  readonly relationships = new Map<string, Relationship>()

  entity(id: string, kind: string, label: string, data: Data, evidence: Evidence[] = []): void {
    if (this.entities.has(id)) return
    this.entities.set(id, {id, kind, label, data, ...(evidence.length ? {evidence} : {}), confidence: 'authoritative'})
  }

  link(kind: string, from: string, to: string, discriminator = '', data: Data = {}): void {
    if (from === to && (kind === 'calls' || kind === 'holds' || kind === 'uses')) return
    const id = `edge:${kind}:${JSON.stringify([from, to, discriminator])}`
    if (!this.relationships.has(id)) this.relationships.set(id, {id, kind, from, to, data, confidence: 'authoritative'})
  }

  /** Adds `data` to an entity's, when it is recorded. */
  mark(id: string | undefined, data: Data): void {
    const entity = id ? this.entities.get(id) : undefined
    if (entity) entity.data = {...entity.data, ...data}
  }
}
