// The events a component raises for the one that renders it: an Angular output's `emit` (`this.saved.emit(order)`) or a
// Vue component's `emit('save', order)`. Each is a call of the handlers the parent's template binds to that event
// (`(saved)="onSaved($event)"` on the child's selector, `@save="onSave"` on its tag), in the place the emit has among
// the emitting member's calls.
import ts from 'typescript'
import {modelCall} from './angular-outputs.js'
import type {Builder} from './builder.js'
import type {Model} from './model.js'
import {declarationOf, setupId} from './syntax.js'
import {markTriggers} from './triggers.js'

/** An event raised: by which member, at which of its calls, and which event (`key`). */
interface Emit {
  from: string
  order: number
  key: string
}

/** An Angular component or directive a template can bind to: the tags and attributes it matches, its outputs by event. */
export interface Outlet {
  elements: string[]
  attributes: string[]
  outputs: Map<string, string>
}

/** The handlers a parent's template binds to an event on a tag; `key` is set where the event names its child already. */
export interface Listener {
  element: string
  attributes: string
  event: string
  handlers: string[]
  key?: string
}

export class Events {
  readonly #emits: Emit[] = []
  readonly #outlets: Outlet[] = []
  readonly #listeners: Listener[] = []
  /** What a person does in a child's template that raises an event there (`@click="$emit('close')"`), by event. */
  readonly #raisedBy = new Map<string, Set<string>>()

  emit(from: string, order: number, key: string): void {
    this.#emits.push({from, order, key})
  }

  outlet(outlet: Outlet): void {
    this.#outlets.push(outlet)
  }

  /** Records that `trigger`, in a Vue component's template, raises the event `key` names. */
  raisedBy(key: string, trigger: string): void {
    this.#raisedBy.set(key, new Set([...(this.#raisedBy.get(key) ?? []), trigger]))
  }

  listen(listener: Listener): void {
    if (listener.handlers.length) this.#listeners.push(listener)
  }

  /** Links each emit to the handlers listening for its event. */
  link(builder: Builder): void {
    const handlers = new Map<string, string[]>()
    for (const listener of this.#listeners) {
      for (const key of listener.key === undefined ? this.#keysOf(listener) : [listener.key]) {
        handlers.set(key, [...(handlers.get(key) ?? []), ...listener.handlers])
      }
    }
    for (const {from, order, key} of this.#emits) {
      for (const handler of handlers.get(key) ?? []) builder.link('calls', from, handler, String(order), {order})
    }
    // A handler of an event the child's template raises is started by what a person does there too.
    for (const [key, triggers] of this.#raisedBy) {
      for (const handler of handlers.get(key) ?? []) markTriggers(builder, handler, triggers)
    }
  }

  /** The outputs an Angular binding listens to: of the components whose selector its tag or an attribute matches. */
  #keysOf(listener: Listener): string[] {
    const present = attributeNames(listener.attributes)
    return this.#outlets.flatMap(outlet => {
      const matched = outlet.elements.includes(listener.element) || outlet.attributes.some(name => present.has(name))
      const key = matched ? outlet.outputs.get(listener.event) : undefined
      return key === undefined ? [] : [key]
    })
  }
}

/** The attribute names on a tag, lowercase, without Angular's binding brackets: `[appTip]="x"` has `apptip`. */
function attributeNames(attributes: string): Set<string> {
  return new Set(
    attributes
      .split(/[\s=]+/u)
      .map(token => token.replaceAll(/[[\]()*#]/gu, '').toLowerCase())
      .filter(token => /^[a-z][\w.:-]*$/u.test(token)),
  )
}

/** A Vue event as the parent's template binds it: `toggle-sub-block` is `toggleSubBlock`. */
export function eventName(event: string): string {
  return event.replaceAll(/-(\w)/gu, (_, letter: string) => letter.toUpperCase())
}

/**
 * The event a call raises, when it raises one: an Angular output's `emit`, keyed by the output's property; a Vue
 * `emit('save')` through the function `defineEmits` returns, keyed by the component's setup and the event.
 */
export function emitted(model: Model, checker: ts.TypeChecker, node: ts.CallExpression): string | undefined {
  const callee = node.expression
  if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'emit') {
    const output = model.memberOf(declarationOf(checker, callee.expression))
    return output?.startsWith('ts:P:') === true ? output : undefined
  }
  // A model signal raises its change when it is set: `this.value.set(next)`, `this.value.update(…)`.
  if (ts.isPropertyAccessExpression(callee) && (callee.name.text === 'set' || callee.name.text === 'update')) {
    const declared = declarationOf(checker, callee.expression)
    const held = declared && ts.isPropertyDeclaration(declared) ? declared.initializer : undefined
    return held && ts.isCallExpression(held) && modelCall(held) ? model.memberOf(declared) : undefined
  }
  const [event] = node.arguments
  if (!ts.isIdentifier(callee) || !event || !ts.isStringLiteralLike(event)) return undefined
  const declared = declarationOf(checker, callee)
  if (!declared || !ts.isVariableDeclaration(declared) || !isDefineEmits(declared.initializer)) return undefined
  const moduleId = model.typeId(declared.getSourceFile())
  return moduleId === undefined ? undefined : `${setupId(moduleId)}|${eventName(event.text)}`
}

function isDefineEmits(node: ts.Expression | undefined): boolean {
  return node !== undefined && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineEmits'
}
