// What the code model reads off the syntax: members and their names, parameters, modifiers and expressions.
import ts from 'typescript'

/** A declaration the model records as a member. */
export type Member =
  | ts.ClassElement
  | ts.TypeElement
  | ts.ParameterDeclaration
  | ts.FunctionDeclaration
  | ts.VariableDeclaration
  | ts.PropertyAssignment

/** A declaration the model records as a type. */
export type Declared = ts.ClassDeclaration | ts.InterfaceDeclaration | ts.EnumDeclaration

/** Whether a constructor parameter declares a data member (`private api: Api`). */
export function isParameterProperty(node: ts.Node): boolean {
  return (
    ts.isParameter(node) &&
    (ts
      .getModifiers(node)
      ?.some(modifier =>
        [ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.ReadonlyKeyword].includes(
          modifier.kind,
        ),
      ) ??
      false)
  )
}

/** The declaration a name or call expression refers to, through import aliases. */
export function declarationOf(checker: ts.TypeChecker, node: ts.Node): ts.Declaration | undefined {
  const named = ts.isCallExpression(node) ? node.expression : node
  let symbol = checker.getSymbolAtLocation(referenced(named))
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  return symbol?.valueDeclaration ?? symbol?.declarations?.[0]
}

/** The name a call's callee or a heritage clause refers to. */
function referenced(named: ts.Node): ts.Node {
  if (ts.isPropertyAccessExpression(named)) return named.name
  if (ts.isExpressionWithTypeArguments(named)) return named.expression
  return named
}

export function isNode(value: unknown): value is ts.Node {
  return typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'number'
}

/** A declaration's name node, when it has one. */
export function nameOf(node: ts.Node): ts.Node | undefined {
  const value: unknown = Reflect.get(node, 'name')
  return isNode(value) ? value : undefined
}

/** The function a variable, field or property holds, when it holds one. */
export function heldFunction(node: ts.Node): ts.ArrowFunction | ts.FunctionExpression | undefined {
  const initializer =
    ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node) ? node.initializer : undefined
  return initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) ? initializer : undefined
}

export function memberName(node: ts.Node): string | undefined {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  const name = nameOf(node)
  if (!name) return undefined
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return undefined
}

/** The names of a member's own parameters, by position: a function's, a method's, or a function a variable holds. */
export function parameterNames(node: ts.Node): string[] {
  const callable =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
      ? node
      : heldFunction(node)
  return (callable?.parameters ?? []).map(parameter => (ts.isIdentifier(parameter.name) ? parameter.name.text : ''))
}

/** The file a top-level function or variable belongs to. */
export function topLevel(node: ts.Node): ts.SourceFile | undefined {
  if (ts.isFunctionDeclaration(node)) return ts.isSourceFile(node.parent) ? node.parent : undefined
  if (ts.isVariableDeclaration(node)) {
    const statement = node.parent.parent
    return ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent) ? statement.parent : undefined
  }
  return undefined
}

/** A file's top-level named functions and variables. */
export function moduleMembers(source: ts.SourceFile): (ts.FunctionDeclaration | ts.VariableDeclaration)[] {
  return source.statements.flatMap((statement): (ts.FunctionDeclaration | ts.VariableDeclaration)[] => {
    if (ts.isFunctionDeclaration(statement)) return statement.name && statement.body ? [statement] : []
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.filter(declaration => ts.isIdentifier(declaration.name))
    }
    return []
  })
}

/** A variable holding a function: called like a method. */
export function holdsFunction(node: ts.Node): boolean {
  const initializer =
    ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node) ? node.initializer : undefined
  return initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
}

export function memberKind(node: ts.Node): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) return 'method'
  if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && holdsFunction(node)) return 'method'
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isPropertySignature(node)) return 'property'
  return 'field'
}

export function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(modifier => modifier.kind === kind) ?? false)
}

export function typeParameters(parameters: ts.NodeArray<ts.TypeParameterDeclaration> | undefined): string {
  return parameters && parameters.length > 0 ? `<${parameters.map(parameter => parameter.name.text).join(', ')}>` : ''
}

/** A method, or a field holding a function: what a template event can call. */
export function isCallable(node: ts.ClassElement): boolean {
  return ts.isMethodDeclaration(node) || holdsFunction(node)
}

/** The ID of a Vue component's setup: the member that runs its script's top-level code. */
export function setupId(moduleId: string): string {
  return `ts:M:${moduleId.slice('ts:T:'.length)}#setup`
}
