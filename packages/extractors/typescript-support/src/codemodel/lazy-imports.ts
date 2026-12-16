// What a lazy import names in a route table: the module it loads (`import('./Orders.vue')`), or the export a `.then`
// picks from it (`import('./orders').then(m => m.OrdersComponent)`), among the program's own sources.
import path from 'node:path'
import ts from 'typescript'
import {native} from '../typescript/model.js'
import type {Model} from './model.js'

/** What a lazy import names: the module itself (`import('./Orders.vue')`), or the export a `.then` picks. */
export function lazy(model: Model, call: ts.CallExpression): ts.Node[] {
  if (call.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const specifier = call.arguments[0]
    const file = specifier && ts.isStringLiteralLike(specifier) ? imported(model, call.getSourceFile(), specifier.text) : undefined
    return file ? [file] : []
  }
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'then' || !ts.isCallExpression(callee.expression)) return []
  const [module] = lazy(model, callee.expression)
  const pick = call.arguments[0]
  const body = pick && (ts.isArrowFunction(pick) ? pick.body : undefined)
  const name = body && ts.isPropertyAccessExpression(body) ? body.name.text : undefined
  if (!module || !ts.isSourceFile(module) || !name) return []
  return declaredIn(module, name)
}

/** The top-level class, function or variable a module declares as `name`. */
function declaredIn(module: ts.SourceFile, name: string): ts.Node[] {
  return module.statements.flatMap((statement): ts.Node[] => {
    if ((ts.isClassDeclaration(statement) || ts.isFunctionDeclaration(statement)) && statement.name?.text === name) return [statement]
    if (!ts.isVariableStatement(statement)) return []
    return statement.declarationList.declarations.filter(each => ts.isIdentifier(each.name) && each.name.text === name)
  })
}

/** The own source file an import specifier names from `source`. */
function imported(model: Model, source: ts.SourceFile, specifier: string): ts.SourceFile | undefined {
  const program = model.project.programs.find(candidate => candidate.getSourceFile(source.fileName))
  if (!program) return undefined
  const host: ts.ModuleResolutionHost = {
    fileExists: file => model.project.texts.has(native(file)),
    readFile: file => model.project.texts.get(native(file)),
  }
  const resolved = ts.resolveModuleName(specifier, source.fileName, program.getCompilerOptions(), host).resolvedModule?.resolvedFileName
  const candidates = [resolved, path.posix.join(path.posix.dirname(source.fileName), `${specifier}.ts`)]
  return candidates.map(file => (file ? program.getSourceFile(file) : undefined)).find(file => file && model.own.has(file.fileName))
}
