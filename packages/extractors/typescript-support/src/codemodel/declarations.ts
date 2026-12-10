// What the code model records about a declaration: its signature, types, accessibility, code and where it is.
import {createHash} from 'node:crypto'
import path from 'node:path'
import ts from 'typescript'
import {sourceHashLength} from '../constants.js'
import type {Evidence} from '../types.js'
import {hasModifier, heldFunction, memberName, nameOf, topLevel, type Member} from './syntax.js'

export function signature(node: Member, name: string, checker: ts.TypeChecker): string {
  const held = ts.isPropertyDeclaration(node) ? undefined : heldFunction(node)
  const callable =
    ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isConstructorDeclaration(node) || ts.isFunctionDeclaration(node)
      ? node
      : held
  if (callable) {
    const parameters = callable.parameters.map(parameter =>
      parameter.getText().replace(/^(?:(?:public|private|protected|readonly)\s+)+/u, ''),
    )
    return `${name}(${parameters.join(', ')})`
  }
  return `${name}: ${typeText(checker, typeOf(checker, node))}`
}

/**
 * A type's text. A type from a module the file doesn't import is written with the module's absolute path
 * (`import("/home/dev/shop/src/user").User`): that path is left out (`User`), so the model names no host directory.
 */
export function typeText(checker: ts.TypeChecker, type: ts.Type): string {
  return checker.typeToString(type).replaceAll(/import\("([^"]+)"\)(\.?)/gu, (whole, module: string, dot: string) => {
    if (!path.isAbsolute(module) && !/^[A-Za-z]:[\\/]/u.test(module)) return whole
    if (dot !== '') return ''
    return `import(${JSON.stringify(path.basename(module).replace(/\.[cm]?[jt]sx?$/u, ''))})`
  })
}

/** The type a declaration declares. */
export function typeOf(checker: ts.TypeChecker, node: ts.Node): ts.Type {
  const name = nameOf(node)
  const symbol = name && checker.getSymbolAtLocation(name)
  return symbol ? checker.getTypeOfSymbolAtLocation(symbol, node) : checker.getTypeAtLocation(node)
}

export function accessibility(node: ts.Node): string {
  const module = topLevel(node)
  if (module) {
    const declared = ts.isVariableDeclaration(node) ? node.parent.parent : node
    return hasModifier(declared, ts.SyntaxKind.ExportKeyword) ? 'Public' : 'Private'
  }
  const name = nameOf(node)
  if (name && ts.isPrivateIdentifier(name)) return 'Private'
  if (hasModifier(node, ts.SyntaxKind.PrivateKeyword)) return 'Private'
  if (hasModifier(node, ts.SyntaxKind.ProtectedKeyword)) return 'Protected'
  return 'Public'
}

/** The code a member runs: a function's body or a field's initializer. */
function codeIn(node: Member): ts.Node | undefined {
  if (
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return node.body
  }
  if (ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) return node.initializer
  return undefined
}

/** A member's declaration text, indentation removed, when it has code: methods, constructors, accessors, initialized fields. */
export function body(node: Member): string | undefined {
  if (!codeIn(node)) return undefined
  const source = node.getSourceFile()
  const indent = source.getLineAndCharacterOfPosition(node.getStart(source)).character
  return node
    .getText(source)
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line, index) => (index === 0 ? line : line.replace(new RegExp(`^[ \\t]{0,${indent}}`, 'u'), '')))
    .join('\n')
}

/** Where a declaration starts and, for a member with code, ends: a renderer reads its text there. */
export function declaration(file: string, node: ts.Node, withEnd = false): Evidence[] {
  const source = node.getSourceFile()
  const start = source.getLineAndCharacterOfPosition(node.getStart(source))
  const end = source.getLineAndCharacterOfPosition(node.getEnd())
  return [
    {kind: 'declaration', source: file, location: {line: start.line + 1, column: start.character + 1}},
    ...(withEnd ? [{kind: 'declaration-end', source: file, location: {line: end.line + 1, column: end.character + 1}}] : []),
  ]
}

export function digest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, sourceHashLength)
}

/** A file's top-level function, or a variable holding one, named as a component is and returning JSX. */
export function isReactComponent(node: ts.Node): node is ts.FunctionDeclaration | ts.VariableDeclaration {
  if (!topLevel(node)) return false
  const name = memberName(node)
  if (!name || !/^[A-Z]/u.test(name)) return false
  const code = ts.isFunctionDeclaration(node) ? node.body : heldFunction(node)
  if (!code) return false
  let found = false
  const visit = (child: ts.Node): void => {
    if (found) return
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
      found = true
      return
    }
    ts.forEachChild(child, visit)
  }
  visit(code)
  return found
}
