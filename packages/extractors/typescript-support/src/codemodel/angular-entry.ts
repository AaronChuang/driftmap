// Where an Angular component or directive starts flows: its template's events, its host listeners and its lifecycle hooks;
// and the outputs it raises events through, which its parents' templates bind to (`Events`).
import path from 'node:path'
import ts from 'typescript'
import {readSource} from '../shared.js'
import {angularDecorator, decorators, stringProperty} from './decorators.js'
import type {Outlet} from './events.js'
import {LIFECYCLE} from './frameworks.js'
import type {Model} from './model.js'
import {isCallable, memberName} from './syntax.js'
import {controlLabel, triggerOf} from './labels.js'
import {pugHtml} from './pug.js'
import {eventBindings, handlerCalls} from './templates.js'
import {addTrigger, type Triggers} from './triggers.js'

/** Marks the members a component's template events, its host listeners or Angular's lifecycle start a flow from. */
export async function entries(model: Model, node: ts.ClassDeclaration): Promise<void> {
  const decorator = angularDecorator(node)
  if (!decorator || !['Component', 'Directive'].includes(decorator.name)) return
  model.events.outlet(outletOf(model, node, decorator.options))
  const methods = new Map(
    node.members.flatMap(member => {
      const name = memberName(member)
      const id = model.memberId(member)
      return name !== undefined && id !== undefined && ts.isMethodDeclaration(member) ? [[name, id] as const] : []
    }),
  )
  const triggers: Triggers = new Map()
  for (const template of await templates(model, node, decorator.options)) {
    for (const binding of eventBindings(template)) {
      const label = controlLabel(binding.following, binding.element, binding.attributes)
      const trigger = triggerOf(`(${binding.event})`, binding.element, label)
      const names = handlerCalls(binding.handler)
      for (const name of names) addTrigger(triggers, name, trigger)
      const handlers = names.flatMap(name => methods.get(name) ?? [])
      model.events.listen({element: binding.element, attributes: binding.attributes, event: binding.event, handlers})
    }
  }
  for (const member of node.members) {
    const name = memberName(member)
    if (name === undefined || !ts.isMethodDeclaration(member)) continue
    if (LIFECYCLE.has(name)) addTrigger(triggers, name, name)
    for (const listener of decorators(member).filter(each => each.name === 'HostListener')) {
      const event = listener.arguments[0]
      addTrigger(triggers, name, `@HostListener(${event && ts.isStringLiteralLike(event) ? event.text : ''})`)
    }
  }
  for (const member of node.members) {
    const name = memberName(member)
    const found = name === undefined ? undefined : triggers.get(name)
    if (!found || !isCallable(member)) continue
    model.builder.mark(model.memberId(member), {entry: 'ui', triggers: [...found].toSorted()})
  }
}

/** A component's inline template and the one its `templateUrl` names, when the repository has it. */
async function templates(model: Model, node: ts.ClassDeclaration, options: ts.ObjectLiteralExpression | undefined): Promise<string[]> {
  if (!options) return []
  const result: string[] = []
  const inline = stringProperty(options, 'template')
  if (inline !== undefined) result.push(inline)
  const url = stringProperty(options, 'templateUrl')
  if (url !== undefined) {
    const file = path.posix.normalize(path.posix.join(path.posix.dirname(model.file(node)), url))
    const text = await readSource(model.project.context, file).catch(() => undefined)
    if (text !== undefined) result.push(url.endsWith('.pug') ? pugHtml(text) : text)
  }
  return result
}

/**
 * What a template binds a component or directive by: the tags its selector names (`app-list`), or the attributes
 * (`[appTip]`, `button[appBusy]`); and its outputs, by the event a parent binds (`@Output('picked') pick`, `output()`).
 */
function outletOf(model: Model, node: ts.ClassDeclaration, options: ts.ObjectLiteralExpression | undefined): Outlet {
  const outlet: Outlet = {elements: [], attributes: [], outputs: new Map()}
  for (const part of (options ? (stringProperty(options, 'selector') ?? '') : '').split(',')) {
    const attributes = [...part.matchAll(/\[([\w-]+)/gu)].flatMap(match => (match[1] ? [match[1].toLowerCase()] : []))
    const element = /^\s*([a-z][\w-]*)/iu.exec(part)?.[1]
    if (attributes.length) outlet.attributes.push(...attributes)
    else if (element) outlet.elements.push(element.toLowerCase())
  }
  for (const member of node.members) {
    const name = memberName(member)
    const id = model.memberId(member)
    if (name === undefined || id === undefined || !ts.isPropertyDeclaration(member)) continue
    const event = outputEvent(member, name)
    if (event !== undefined) outlet.outputs.set(event, id)
  }
  return outlet
}

/** The event an output property raises: its alias or its name; undefined for a property that is no output. */
function outputEvent(member: ts.PropertyDeclaration, name: string): string | undefined {
  const decorator = decorators(member).find(each => each.name === 'Output')
  if (decorator) {
    const [alias] = decorator.arguments
    return alias && ts.isStringLiteralLike(alias) ? alias.text : name
  }
  const call = member.initializer
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return undefined
  const callee = call.expression.text
  if (callee !== 'output' && callee !== 'outputFromObservable') return undefined
  // `output({alias})`; `outputFromObservable(source$, {alias})`.
  const options = call.arguments[callee === 'output' ? 0 : 1]
  const alias = options && ts.isObjectLiteralExpression(options) ? stringProperty(options, 'alias') : undefined
  return alias ?? name
}
