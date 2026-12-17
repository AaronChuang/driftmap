// An own member's entity: its signature, type, accessibility and code, and the own types it holds or uses.
import ts from 'typescript'
import {namedTypeDepth} from '../constants.js'
import type {Data} from './builder.js'
import {branchesOf} from './branches.js'
import {decoratorNames} from './decorators.js'
import {accessibility, body, declaration, digest, isReactComponent, signature, typeOf, typeText} from './declarations.js'
import {groupOf} from './groups.js'
import type {Model} from './model.js'
import {hasModifier, memberKind, memberName, type Member} from './syntax.js'

/** A generic type's instance: the services layer gives every object type a `typeArguments` getter. */
function isReference(type: ts.Type): type is ts.TypeReference {
  return 'typeArguments' in type
}

/** Records the own types and members of `source`, with their containment and heritage. */

export function declareMember(model: Model, node: Member, owner: string, checker: ts.TypeChecker): void {
  const id = model.memberId(node)
  const group = groupOf(node)
  const own = memberName(node)
  // A function of a group (`articles = {getArticles: () => …}`) is named with it: `articles.getArticles`.
  const name = own !== undefined && group ? `${memberName(group)}.${own}` : own
  if (!id || name === undefined) return
  const file = model.file(node)
  const data: Data = {memberKind: memberKind(node), signature: signature(node, name, checker)}
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) {
    const callSignature = checker.getSignatureFromDeclaration(node)
    if (callSignature) data.returns = typeText(checker, checker.getReturnTypeOfSignature(callSignature))
  } else if (!ts.isConstructorDeclaration(node)) {
    data.type = typeText(checker, typeOf(checker, node))
  }
  data.accessibility = accessibility(node)
  if (hasModifier(node, ts.SyntaxKind.StaticKeyword)) data.static = true
  const annotations = decoratorNames(node)
  if (annotations.length) data.annotations = annotations
  if (isReactComponent(node)) data.component = 'react'
  const text = body(node)
  if (text !== undefined) data.sourceHash = digest(text)
  const branches = branchesOf(node)
  if (branches !== undefined) data.branches = branches
  model.builder.entity(id, 'member', name, data, text === undefined ? [] : declaration(file, node, true))
  model.builder.link('contains', owner, id, 'member')
  // A data member of an own type composes it; a parameter of an own type is a dependency.
  const callable =
    ts.isConstructorDeclaration(node) || ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || memberKind(node) === 'method'
  if (!callable) {
    for (const target of namedTypes(model, typeOf(checker, node))) model.builder.link('holds', owner, target, name, {member: id})
  }
  if (ts.isConstructorDeclaration(node) || ts.isMethodDeclaration(node)) {
    for (const parameter of node.parameters) {
      for (const target of namedTypes(model, typeOf(checker, parameter))) model.builder.link('uses', owner, target, 'parameter')
    }
  }
}

/** The own types `type` names: itself, its type arguments and array elements. */
function namedTypes(model: Model, type: ts.Type, depth = 0): string[] {
  if (depth > namedTypeDepth) return []
  const result: string[] = []
  const declared = type.aliasSymbol?.declarations?.[0] ?? type.getSymbol()?.declarations?.[0]
  const id = declared && model.typeId(declared)
  if (id) result.push(id)
  if (type.isUnion() || type.isIntersection()) for (const part of type.types) result.push(...namedTypes(model, part, depth + 1))
  for (const argument of isReference(type) ? (type.typeArguments ?? []) : []) result.push(...namedTypes(model, argument, depth + 1))
  return result
}
