// How many ways through a member's code there are: one, and one more for each decision it makes (a branch, a loop, a
// caught exception, a short-circuit operator), as cyclomatic complexity counts them. A function or class declared
// inside it is a member of its own and counted there; a callback written inline is counted here.
import ts from 'typescript'
import {heldFunction} from './syntax.js'

// Built on first use: `typescript` is the repository's own compiler, loaded only once the extraction starts.
let decisions: {deciding: Set<ts.SyntaxKind>; shortCircuits: Set<ts.SyntaxKind>} | undefined

function decisionKinds() {
  decisions ??= {
    deciding: new Set([
      ts.SyntaxKind.IfStatement,
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.ForStatement,
      ts.SyntaxKind.ForInStatement,
      ts.SyntaxKind.ForOfStatement,
      ts.SyntaxKind.WhileStatement,
      ts.SyntaxKind.DoStatement,
      ts.SyntaxKind.CatchClause,
      ts.SyntaxKind.CaseClause,
    ]),
    shortCircuits: new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]),
  }
  return decisions
}

/** The code a member runs: a method's, constructor's, accessor's or function's body, or the function a variable holds. */
function codeOf(node: ts.Node): ts.Node | undefined {
  if (ts.isFunctionLike(node) && 'body' in node) return node.body
  return heldFunction(node)?.body
}

/** The ways through a member's code; undefined for a member without code. */
export function branchesOf(node: ts.Node): number | undefined {
  const code = codeOf(node)
  if (!code) return undefined
  const {deciding, shortCircuits} = decisionKinds()
  let count = 1
  const visit = (child: ts.Node): void => {
    if (ts.isFunctionDeclaration(child) || ts.isClassLike(child)) return
    if (deciding.has(child.kind)) count++
    if (ts.isBinaryExpression(child) && shortCircuits.has(child.operatorToken.kind)) count++
    ts.forEachChild(child, visit)
  }
  // An arrow function's expression body can decide itself (`x => x ? a : b`).
  visit(code)
  return count
}
