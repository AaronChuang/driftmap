// The text a string expression has when the compiler can know it, for the addresses requests are sent to.
import ts from 'typescript'
import {constantDepth} from '../constants.js'
import {declarationOf} from './syntax.js'

/** Whether a declaration is the program's own, whose constants are read. */
type IsOwn = (node: ts.Node) => boolean

/** The text a string expression has when the compiler can know it: literals, templates, concatenation and constants. */
export function textOf(node: ts.Expression, checker: ts.TypeChecker, isOwn: IsOwn, depth = 0): string {
  const known = constantOf(node, checker, isOwn, depth)
  if (known !== undefined) return known
  if (ts.isTemplateExpression(node)) {
    return (
      node.head.text +
      node.templateSpans
        .map(span => (constantOf(span.expression, checker, isOwn, depth + 1) ?? `{${span.expression.getText()}}`) + span.literal.text)
        .join('')
    )
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return textOf(node.left, checker, isOwn, depth + 1) + textOf(node.right, checker, isOwn, depth + 1)
  }
  if (ts.isParenthesizedExpression(node)) return textOf(node.expression, checker, isOwn, depth + 1)
  return `{${node.getText()}}`
}

/** `new URL('api', document.baseURI).pathname`: a path relative to where the page is served; its address argument. */
function urlPath(node: ts.Expression): ts.Expression | undefined {
  if (!ts.isPropertyAccessExpression(node) || !['pathname', 'href'].includes(node.name.text)) return undefined
  const created = node.expression
  if (!ts.isNewExpression(created) || !ts.isIdentifier(created.expression) || created.expression.text !== 'URL') return undefined
  return created.arguments?.[0]
}

/** The initializer of a constant or a member, which a name reading it stands for. */
function initializerOf(declared: ts.Declaration): ts.Expression | undefined {
  if (ts.isVariableDeclaration(declared)) return ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const ? declared.initializer : undefined
  return ts.isPropertyDeclaration(declared) ? declared.initializer : undefined
}

/** The text of a literal, or of a constant or member initialized to one, or `undefined`. */
function constantOf(node: ts.Expression, checker: ts.TypeChecker, isOwn: IsOwn, depth: number): string | undefined {
  if (depth > constantDepth) return undefined
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text
  const address = urlPath(node)
  if (address) return constantOf(address, checker, isOwn, depth + 1)
  if (!(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return undefined
  const declared = declarationOf(checker, node)
  if (!declared || !isOwn(declared)) return undefined
  const initializer = initializerOf(declared)
  return initializer ? textOf(initializer, checker, isOwn, depth + 1) : undefined
}
