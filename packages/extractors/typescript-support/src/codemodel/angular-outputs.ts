// What a parent's template binds an Angular component or directive by, and the outputs it raises events through; and
// the signal effects its members register.
import ts from 'typescript'
import {decorators, stringProperty} from './decorators.js'
import type {Outlet} from './events.js'
import type {Model} from './model.js'
import {memberName} from './syntax.js'

/** The functions that register code Angular runs again when the signals it reads change, or after rendering. */
const EFFECTS = new Set(['effect', 'afterRender', 'afterNextRender', 'afterRenderEffect'])

/** The code a constructor runs, or a field's initializer. */
function codeOf(member: ts.ClassElement): ts.Node | undefined {
  if (ts.isConstructorDeclaration(member)) return member.body
  return ts.isPropertyDeclaration(member) ? member.initializer : undefined
}

/** The effect a constructor or field registers (`effect(() => …)`), by the function's name; undefined for none. */
export function runsEffect(member: ts.ClassElement): string | undefined {
  const code = codeOf(member)
  let found: string | undefined
  const visit = (node: ts.Node): void => {
    if (found !== undefined || ts.isFunctionDeclaration(node) || ts.isClassLike(node)) return
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && EFFECTS.has(node.expression.text)) found = node.expression.text
    else ts.forEachChild(node, visit)
  }
  if (code) visit(code)
  return found
}

/**
 * What a template binds a component or directive by: the tags its selector names (`app-list`), or the attributes
 * (`[appTip]`, `button[appBusy]`); and its outputs, by the event a parent binds (`@Output('picked') pick`, `output()`).
 */
export function outletOf(model: Model, node: ts.ClassDeclaration, options: ts.ObjectLiteralExpression | undefined): Outlet {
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
  if (!call || !ts.isCallExpression(call)) return undefined
  const callee = signalKind(call)
  if (callee === undefined) return undefined
  // `output({alias})`, `model({alias})`; `outputFromObservable(source$, {alias})`.
  const options = call.arguments[callee === 'outputFromObservable' ? 1 : 0]
  const alias = options && ts.isObjectLiteralExpression(options) ? stringProperty(options, 'alias') : undefined
  // A model raises its value's change as `nameChange`, which `[(name)]` binds too.
  return callee === 'model' ? `${alias ?? name}Change` : (alias ?? name)
}

/** Which output-making function a call is: `output()`, `outputFromObservable()`, or a model (`model()`, `model.required()`). */
function signalKind(call: ts.CallExpression): 'output' | 'outputFromObservable' | 'model' | undefined {
  if (modelCall(call)) return 'model'
  const callee = call.expression
  if (!ts.isIdentifier(callee)) return undefined
  if (callee.text === 'output' || callee.text === 'outputFromObservable') return callee.text
  return undefined
}

/** Whether `call` makes a model signal: `model()`, `model.required()`. */
export function modelCall(call: ts.CallExpression): boolean {
  const callee = call.expression
  if (ts.isIdentifier(callee)) return callee.text === 'model'
  return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'model'
}
