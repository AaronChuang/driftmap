// What a route table's expressions name: the declarations behind an identifier, a lazy import or a JSX tag, and the own
// components among them.
import ts from 'typescript'
import {lazy} from './lazy-imports.js'
import type {Model} from './model.js'
import {topLevel} from './syntax.js'

/** The declarations an expression names, through imports, lazy imports and arrow functions. */
export function declarationsOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): ts.Node[] {
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const body = ts.isBlock(node.body) ? returned(node.body) : node.body
    return body ? declarationsOf(model, body, checker) : []
  }
  if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) return declarationsOf(model, node.expression, checker)
  if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
    const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName
    return ts.isIdentifier(tag) ? declarationsOf(model, tag, checker) : []
  }
  if (ts.isCallExpression(node)) return lazy(model, node)
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    let symbol = checker.getSymbolAtLocation(node)
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
    return symbol?.declarations ?? []
  }
  return []
}

function returned(block: ts.Block): ts.Expression | undefined {
  const statement = block.statements.find(ts.isReturnStatement)
  return statement?.expression
}

/** The own types a route shows: a class, or the module of a Vue or React component. */
export function componentsOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): string[] {
  return declarationsOf(model, node, checker).flatMap(declaration => {
    const owner = ts.isClassDeclaration(declaration) || ts.isSourceFile(declaration) ? declaration : topLevel(declaration)
    const id = owner ? model.typeId(owner) : undefined
    return id ? [id] : []
  })
}

