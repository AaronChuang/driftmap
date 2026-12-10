// The own types and members a source declares, with their containment, heritage and the own types they hold or use.
import path from 'node:path'
import ts from 'typescript'
import type {Data} from './builder.js'
import {angularDecorator, stringProperty} from './decorators.js'
import {declaration} from './declarations.js'
import {groupedFunctions} from './groups.js'
import {declareMember} from './members.js'
import type {Model} from './model.js'
import {declarationOf, hasModifier, isParameterProperty, moduleMembers, setupId, typeParameters, type Declared} from './syntax.js'
import {isVueScript} from './vue.js'

function typeKindOf(node: Declared): string {
  if (ts.isClassDeclaration(node)) return 'class'
  if (ts.isInterfaceDeclaration(node)) return 'interface'
  return 'enum'
}

export function declare(model: Model, source: ts.SourceFile, checker: ts.TypeChecker): void {
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node)) declaredType(model, node, checker)
    if (ts.isModuleDeclaration(node) || ts.isModuleBlock(node) || ts.isSourceFile(node)) ts.forEachChild(node, visit)
  }
  visit(source)
  moduleType(model, source, checker)
}

/** A file's top-level functions and variables, as the members of a `module` type named for the file. */
function moduleType(model: Model, source: ts.SourceFile, checker: ts.TypeChecker): void {
  const members = moduleMembers(source)
  const id = model.typeId(source)
  const vue = isVueScript(source.fileName)
  // A Vue component is a type even when its script declares nothing: its template renders it.
  if (!id || (!members.length && !vue)) return
  const file = model.file(source)
  const name = path.posix.basename(file).replace(/\.(?:[cm]?[jt]sx?|vue)$/u, '')
  const data: Data = {
    typeKind: 'module',
    namespace: file.replace(/\.(?:[cm]?[jt]sx?|vue)$/u, ''),
    signature: name,
    accessibility: 'Public',
  }
  if (vue) data.component = 'vue'
  model.builder.entity(id, 'type', name, data, vue ? declaration(file, source) : [])
  for (const member of members) declareMember(model, member, id, checker)
  if (vue) {
    const setup = setupId(id)
    model.builder.entity(setup, 'member', 'setup', {memberKind: 'method', signature: 'setup()', accessibility: 'Public'})
    model.builder.link('contains', id, setup, 'member')
  }
}

function declaredType(model: Model, node: Declared, checker: ts.TypeChecker): void {
  const id = model.typeId(node)
  if (!id || !node.name) return
  const file = model.file(node)
  const data: Data = {
    typeKind: typeKindOf(node),
    namespace: file.replace(/\.(?:[cm]?[jt]sx?|vue)$/u, ''),
    signature: node.name.text + (ts.isEnumDeclaration(node) ? '' : typeParameters(node.typeParameters)),
    accessibility: hasModifier(node, ts.SyntaxKind.ExportKeyword) ? 'Public' : 'Internal',
  }
  if (hasModifier(node, ts.SyntaxKind.AbstractKeyword)) data.abstract = true
  const decorator = ts.isClassDeclaration(node) ? angularDecorator(node) : undefined
  if (decorator) {
    data.decorator = decorator.name
    const selector = decorator.options && stringProperty(decorator.options, 'selector')
    if (selector) data.selector = selector
  }
  model.builder.entity(id, 'type', node.name.text, data, declaration(file, node))
  if (!ts.isEnumDeclaration(node)) heritage(model, node, id, data, checker)
  if (ts.isEnumDeclaration(node)) return
  for (const member of node.members) {
    declareMember(model, member, id, checker)
    for (const grouped of groupedFunctions(member)) declareMember(model, grouped, id, checker)
    if (ts.isConstructorDeclaration(member)) {
      for (const parameter of member.parameters) {
        if (isParameterProperty(parameter)) declareMember(model, parameter, id, checker)
      }
    }
  }
}

function heritage(
  model: Model,
  node: ts.ClassDeclaration | ts.InterfaceDeclaration,
  id: string,
  data: Data,
  checker: ts.TypeChecker,
): void {
  const external: Record<string, string[]> = {base: [], interfaces: []}
  for (const clause of node.heritageClauses ?? []) {
    const extending = clause.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassDeclaration(node)
    for (const type of clause.types) {
      const target = model.typeId(declarationOf(checker, type.expression) ?? type)
      const kind = extending ? 'inherits' : 'implements'
      if (target) model.builder.link(kind, id, target, extending ? 'base' : 'interface')
      else (extending ? external.base : external.interfaces)?.push(type.expression.getText())
    }
  }
  if (external.base && external.base.length > 0) data.base = external.base[0] ?? null
  if (external.interfaces && external.interfaces.length > 0) data.interfaces = external.interfaces
}
