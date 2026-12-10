// Functions a class property groups in an object literal, each a member of its own.
import ts from 'typescript'
import {holdsFunction} from './syntax.js'

/**
 * The functions a class property groups in an object literal, as a generated API client's endpoints:
 * `articles = {getArticles: (query) => this.request({…})}`.
 */
export function groupedFunctions(member: ts.Node): ts.PropertyAssignment[] {
  if (!ts.isPropertyDeclaration(member) || !member.initializer || !ts.isObjectLiteralExpression(member.initializer)) return []
  return member.initializer.properties.filter(
    (property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && holdsFunction(property),
  )
}

/** The class property whose object literal groups a function (see `groupedFunctions`). */
export function groupOf(node: ts.Node): ts.PropertyDeclaration | undefined {
  if (!ts.isPropertyAssignment(node) || !holdsFunction(node)) return undefined
  const literal = node.parent
  const property = literal.parent
  return ts.isPropertyDeclaration(property) && property.initializer === literal && ts.isClassLike(property.parent) ? property : undefined
}
