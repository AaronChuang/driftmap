// Where an Angular component or directive starts flows: its template's events, its host listeners and its lifecycle hooks.
import path from 'node:path'
import ts from 'typescript'
import {readSource} from '../shared.js'
import {angularDecorator, decorators, stringProperty} from './decorators.js'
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
  const triggers: Triggers = new Map()
  for (const template of await templates(model, node, decorator.options)) {
    for (const binding of eventBindings(template)) {
      const label = controlLabel(binding.following, binding.element, binding.attributes)
      const trigger = triggerOf(`(${binding.event})`, binding.element, label)
      for (const name of handlerCalls(binding.handler)) addTrigger(triggers, name, trigger)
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
