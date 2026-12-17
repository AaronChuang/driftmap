// What one member's code does, in source order: the own members it calls, reads, writes and assigns, and the HTTP
// requests it sends.
import ts from 'typescript'
import {emitted} from './events.js'
import {httpRequest} from './http-calls.js'
import type {Model} from './model.js'
import {usedIn} from './requests.js'
import {isAssignment, isCallee, isConstant, propertyValue, skipParentheses} from './expressions.js'
import {declarationOf} from './syntax.js'

export class Flow {
  #order = 0
  readonly #model: Model
  readonly #checker: ts.TypeChecker
  readonly #member: string
  /** The member's own parameters, by position. */
  readonly #parameters: string[]

  constructor(model: Model, checker: ts.TypeChecker, member: string, parameters: string[]) {
    this.#model = model
    this.#checker = checker
    this.#member = member
    this.#parameters = parameters
  }

  /** Records a request; one whose address holds the member's own parameters is also a relay for its callers. */
  #request(method: string | null, address: ts.Expression | undefined, assembly: string, base = ''): void {
    const target = base + (address ? this.#model.text(address, this.#checker) : '{}')
    this.#model.requests.contact(this.#member, method, target, assembly)
    const used = usedIn(target, this.#parameters)
    if (used.length) this.#model.requests.addRelay(this.#member, {method, assembly, template: target, parameters: used})
  }

  /** Records a call of an own member from here, as rendering a child component calls its setup. */
  callsTo(target: string): void {
    this.#model.builder.link('calls', this.#member, target, String(this.#order), {order: this.#order++})
  }

  walk(node: ts.Node | undefined): void {
    if (!node) return
    // A nested class is its own type, with its own members.
    if (ts.isClassLike(node)) return
    if (ts.isCallExpression(node)) this.#call(node)
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) this.#assignment(node)
    else if ((ts.isPropertyAccessExpression(node) || ts.isIdentifier(node)) && !isCallee(node)) this.#access(node)
    ts.forEachChild(node, child => {
      this.walk(child)
    })
  }

  #call(node: ts.CallExpression): void {
    const sent = httpRequest(this.#model, this.#checker, node)
    if (sent) {
      this.#request(sent.method, sent.address, sent.assembly, sent.base)
      return
    }
    const target = this.#model.memberOf(declarationOf(this.#checker, node.expression))
    // An event raised calls the parent's handlers (`Events`); a method of an own class named `emit` stays a call.
    const event = target === undefined || target.startsWith('ts:P:') ? emitted(this.#model, this.#checker, node) : undefined
    if (event !== undefined) {
      this.#model.events.emit(this.#member, this.#order++, event)
      return
    }
    if (!target) return
    // A generated client's endpoint: `this.request({path: \`/articles/\${slug}\`, method: 'GET'})`.
    const [config] = node.arguments
    if (config && ts.isObjectLiteralExpression(config)) {
      const method = propertyValue(config, 'method')
      const address = propertyValue(config, 'path') ?? propertyValue(config, 'url')
      if (method && ts.isStringLiteralLike(method) && address) this.#request(method.text.toUpperCase(), address, 'http')
    }
    this.#model.requests.addSite({
      caller: this.#member,
      target,
      arguments: node.arguments,
      checker: this.#checker,
      parameters: this.#parameters,
      order: this.#order,
    })
    this.#model.builder.link('calls', this.#member, target, String(this.#order), {order: this.#order++})
  }

  #assignment(node: ts.BinaryExpression): void {
    const target = this.#model.memberOf(declarationOf(this.#checker, node.left))
    if (!target) return
    const value = skipParentheses(node.right)
    const source = this.#model.memberOf(declarationOf(this.#checker, value))
    if (source && !ts.isCallExpression(value)) {
      this.#model.builder.link('assigns', source, target, this.#member, {in: this.#member})
    } else if (isConstant(value)) {
      this.#model.builder.link('sets', this.#member, target, value.getText(), {value: value.getText()})
    }
  }

  #access(node: ts.PropertyAccessExpression | ts.Identifier): void {
    // The name of a property access is resolved with it, not on its own.
    if (ts.isIdentifier(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) return
    const target = this.#model.memberOf(declarationOf(this.#checker, node))
    if (!target) return
    // A method passed on (`subscribe(this.load)`) is called from here.
    if (target.startsWith('ts:M:')) {
      this.#model.builder.link('calls', this.#member, target, String(this.#order), {order: this.#order++})
      return
    }
    const written = ts.isBinaryExpression(node.parent) && node.parent.left === node && isAssignment(node.parent.operatorToken.kind)
    this.#model.builder.link(written ? 'writes' : 'reads', this.#member, target)
  }
}
