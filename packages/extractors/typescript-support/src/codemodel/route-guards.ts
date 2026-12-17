// What a router runs before showing a route: Angular's guards and resolvers, each an entry started by its key and the
// route's path. A class guard runs its method of the key's name, a function guard itself, a factory call's guard the
// factory; one written inline is a member of its own, named for its key and where it is.
import ts from 'typescript'
import {branchesOf} from './branches.js'
import {declaration} from './declarations.js'
import {Flow} from './flow.js'
import type {Model} from './model.js'
import {declarationsOf} from './route-targets.js'
import {memberName} from './syntax.js'

/**
 * The own members a guard key names: a class's method of the key's name (`AuthGuard`'s `canActivate`), a function
 * (`adminGuard`), the function a factory call is (`roleGuard('admin')`), or one written inline; in a list, or a
 * resolver object's values.
 */
export function guardsOf(model: Model, key: string, node: ts.Expression, checker: ts.TypeChecker): string[] {
  return listed(node).flatMap(each => {
    if (ts.isArrowFunction(each) || ts.isFunctionExpression(each)) return inlineGuard(model, key, each, checker)
    const callee = ts.isCallExpression(each) ? each.expression : each
    if (!ts.isIdentifier(callee) && !ts.isPropertyAccessExpression(callee)) return []
    return declarationsOf(model, callee, checker).flatMap(declaration => {
      const method = ts.isClassDeclaration(declaration) ? declaration.members.find(member => memberName(member) === key) : declaration
      const id = method ? model.memberId(method) : undefined
      return id === undefined ? [] : [id]
    })
  })
}

/** The guards a key lists: an array's elements, a resolver object's values, or the one expression. */
function listed(node: ts.Expression): readonly ts.Expression[] {
  if (ts.isArrayLiteralExpression(node)) return node.elements
  if (ts.isObjectLiteralExpression(node)) return node.properties.flatMap(each => (ts.isPropertyAssignment(each) ? [each.initializer] : []))
  return [node]
}

/** A guard written inline, as a member of the module declaring it: `canActivate@12`, its calls walked as any member's. */
function inlineGuard(model: Model, key: string, node: ts.ArrowFunction | ts.FunctionExpression, checker: ts.TypeChecker): string[] {
  const source = node.getSourceFile()
  const moduleId = model.typeId(source)
  if (!moduleId || !model.builder.entities.has(moduleId)) return []
  const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  const name = `${key}@${line}`
  const id = `ts:M:${moduleId.slice('ts:T:'.length)}#${name}`
  const data = {memberKind: 'method', signature: `${name}()`, accessibility: 'Public', branches: branchesOf(node) ?? 1}
  model.builder.entity(id, 'member', name, data, declaration(model.file(node), node, true))
  model.builder.link('contains', moduleId, id, 'member')
  new Flow(model, checker, id, []).walk(node.body)
  return [id]
}
