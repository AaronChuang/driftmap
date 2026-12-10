// The HTTP requests a code model records: each one a member sends, and the ones sent through a member that takes its
// address from its callers, worked out once every call is known.
import type ts from 'typescript'
import {relayRounds} from '../constants.js'
import type {Builder, Data} from './builder.js'

/** A request whose address holds some of the member's parameters: each `[name, position]`. */
export interface Relay {
  method: string | null
  /** The package sending it. */
  assembly: string
  template: string
  parameters: (readonly [string, number])[]
}

/** A call to an own member, with what it passes. */
export interface CallSite {
  caller: string
  target: string
  arguments: readonly ts.Expression[]
  checker: ts.TypeChecker
  /** The caller's own parameters, by position. */
  parameters: string[]
  order: number
}

/** The parameters of `parameters` whose names `template` holds (`{path}`), each with its position. */
export function usedIn(template: string, parameters: readonly string[]): (readonly [string, number])[] {
  return parameters.flatMap((name, position) => (name && template.includes(`{${name}}`) ? [[name, position] as const] : []))
}

export class Requests {
  readonly #builder: Builder
  readonly #text: (node: ts.Expression, checker: ts.TypeChecker) => string
  readonly #counts = new Map<string, Map<string, number>>()
  /** Members whose request address is made of their own parameters: `{method, template, parameter positions}`. */
  readonly #relays = new Map<string, Relay>()
  readonly #sites: CallSite[] = []

  constructor(builder: Builder, text: (node: ts.Expression, checker: ts.TypeChecker) => string) {
    this.#builder = builder
    this.#text = text
  }

  /** Records an outgoing HTTP request of `member`, made through `via` when a caller supplied its address. */
  contact(member: string, method: string | null, target: string, assembly: string, via?: string): void {
    const verb = method ?? 'REQUEST'
    const label = `${verb} ${target}`
    const counts = this.#counts.get(member) ?? new Map<string, number>()
    this.#counts.set(member, counts)
    const nth = counts.get(label) ?? 0
    counts.set(label, nth + 1)
    const id = `${member}:external:http:${label}:${nth}`
    const data: Data = {category: 'http', method: verb, target, assembly}
    if (via) data.via = via
    this.#builder.entity(id, 'external', label, data)
    this.#builder.link('contacts', member, id)
  }

  /** Notes that `member` sends a request whose address holds some of its parameters (`{path}`). */
  addRelay(member: string, relay: Relay): void {
    if (!this.#relays.has(member)) this.#relays.set(member, relay)
  }

  addSite(site: CallSite): void {
    this.#sites.push(site)
  }

  /**
   * Fills a relay's parameters with what each caller passes, as SQL passed on to a helper is recorded where it is
   * written: a caller whose arguments are known sends the request, through the relay; one that passes its own
   * parameters on becomes a relay itself, for its callers in the next round.
   */
  relay(): void {
    const done = new Set<string>()
    for (let round = 0; round < relayRounds; round++) {
      let added = false
      for (const site of this.#sites) {
        const relay = this.#relays.get(site.target)
        const key = `${site.caller}|${site.target}|${site.order}`
        if (!relay || done.has(key)) continue
        done.add(key)
        added = this.#pass(site, relay) || added
      }
      if (!added) break
    }
  }

  /** What one call passes a relay: the request, when its address is known; else a relay of the caller's own. */
  #pass(site: CallSite, relay: Relay): boolean {
    let template = relay.template
    for (const [name, position] of relay.parameters) {
      const argument = site.arguments[position]
      template = template.replaceAll(`{${name}}`, argument ? this.#text(argument, site.checker) : `{${name}}`)
    }
    const passed = usedIn(template, site.parameters)
    if (!passed.length) {
      this.contact(site.caller, relay.method, template, relay.assembly, site.target)
      return false
    }
    if (this.#relays.has(site.caller)) return false
    this.#relays.set(site.caller, {method: relay.method, assembly: relay.assembly, template, parameters: passed})
    return true
  }
}
