// The HTTP clients the code model recognizes a request through: Angular's `HttpClient` and axios.
import ts from 'typescript'
import {propertyValue} from './expressions.js'
import {declarationOf, isNode} from './syntax.js'

/** A declaration's type annotation or initializer, when it has one. */
function childOf(declared: ts.Declaration, key: 'type' | 'initializer'): ts.Node | undefined {
  const value: unknown = Reflect.get(declared, key)
  return isNode(value) ? value : undefined
}

/** A declaration's type annotation and initializer, as written. */
function written(declared: ts.Declaration): {type: string | undefined; initializer: string | undefined} {
  return {type: childOf(declared, 'type')?.getText(), initializer: childOf(declared, 'initializer')?.getText()}
}

/** Whether `node` is axios or an instance of it: by its type, or, when the packages aren't installed, as declared. */
export function isAxios(checker: ts.TypeChecker, node: ts.Expression): boolean {
  const type = checker.getTypeAtLocation(node)
  const name = type.aliasSymbol?.getName() ?? type.getSymbol()?.getName()
  if (name && ['AxiosInstance', 'AxiosStatic', 'Axios'].includes(name)) return true
  let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node)
  const imported = symbol?.declarations?.[0]
  if (imported && (ts.isImportClause(imported) || ts.isImportSpecifier(imported) || ts.isNamespaceImport(imported))) {
    const declaration = ts.findAncestor(imported, ts.isImportDeclaration)
    if (declaration && ts.isStringLiteral(declaration.moduleSpecifier) && declaration.moduleSpecifier.text === 'axios') return true
  }
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
  if (!declared) return false
  const {type: annotation, initializer} = written(declared)
  return annotation === 'AxiosInstance' || /^axios\s*\.\s*create\s*\(/u.test(initializer ?? '')
}

/** The base address an axios instance `axios.create({baseURL})` made has: its expression, when it has one. */
export function baseUrlOf(checker: ts.TypeChecker, node: ts.Expression): ts.Expression | undefined {
  const declared = declarationOf(checker, node)
  const made = declared ? childOf(declared, 'initializer') : undefined
  if (!made || !ts.isCallExpression(made)) return undefined
  const [options] = made.arguments
  return options && ts.isObjectLiteralExpression(options) ? propertyValue(options, 'baseURL') : undefined
}

/** Whether `node` is an Angular `HttpClient`: by its type, or, when the packages aren't installed, as declared. */
export function isHttpClient(checker: ts.TypeChecker, node: ts.Expression): boolean {
  if (checker.getTypeAtLocation(node).getSymbol()?.getName() === 'HttpClient') return true
  const declared = declarationOf(checker, node)
  if (!declared) return false
  const {type, initializer} = written(declared)
  return type === 'HttpClient' || /^inject\(\s*HttpClient\b/u.test(initializer ?? '')
}
