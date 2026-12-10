// Decorators (Angular's, and the names of any) and the options object literals they and requests take.
import ts from 'typescript'
import {memberName} from './syntax.js'

export interface Decorator {
  name: string
  arguments: readonly ts.Expression[]
  options: ts.ObjectLiteralExpression | undefined
}

export function decorators(node: ts.Node): Decorator[] {
  if (!ts.canHaveDecorators(node)) return []
  return (ts.getDecorators(node) ?? []).flatMap(decorator => {
    const call = decorator.expression
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return []
    const [first] = call.arguments
    return [
      {name: call.expression.text, arguments: call.arguments, options: first && ts.isObjectLiteralExpression(first) ? first : undefined},
    ]
  })
}

/** The name a decorator's callee has: `Input`, or `Input` in `core.Input`. */
function calleeName(callee: ts.Expression): string | undefined {
  if (ts.isIdentifier(callee)) return callee.text
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text
  return undefined
}

/** The names of a declaration's decorators, called or not (`Input` for `@Input()`): a renderer tells by them what a framework calls or fills. */
export function decoratorNames(node: ts.Node): string[] {
  if (!ts.canHaveDecorators(node)) return []
  return (ts.getDecorators(node) ?? []).flatMap(decorator => {
    const callee = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression
    const name = calleeName(callee)
    return name ? [name] : []
  })
}

/** The Angular decorator that makes a class a component, directive, service, pipe or module. */
export function angularDecorator(node: ts.ClassDeclaration): Decorator | undefined {
  return decorators(node).find(decorator => ['Component', 'Directive', 'Injectable', 'Pipe', 'NgModule'].includes(decorator.name))
}

export function stringProperty(options: ts.ObjectLiteralExpression, name: string): string | undefined {
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) || memberName(property) !== name) continue
    if (ts.isStringLiteralLike(property.initializer)) return property.initializer.text
  }
  return undefined
}

export function fetchMethod(options: ts.Expression | undefined): string {
  if (options && ts.isObjectLiteralExpression(options)) {
    const method = stringProperty(options, 'method')
    if (method) return method.toUpperCase()
  }
  return 'GET'
}
