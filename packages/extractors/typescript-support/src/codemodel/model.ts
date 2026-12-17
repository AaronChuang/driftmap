// A TypeScript program's own classes, interfaces and members, and how they use each other (`code-model/v0`, see
// docs/models/code-model.md): calls in order, reads, writes and assignments between members, HTTP requests that leave
// the process, and, for Angular components, the members a template's events or the framework's lifecycle start from.
import path from 'node:path'
import ts from 'typescript'
import type {Extraction} from '../types.js'
import {extraction} from '../shared.js'
import {native, slash, type Project} from '../typescript/model.js'
import {compareIds} from '../values.js'
import {Builder, type Data} from './builder.js'
import {connect} from './connect.js'
import {declare} from './declare.js'
import {Events} from './events.js'
import {groupOf} from './groups.js'
import {Requests} from './requests.js'
import {routes} from './routes.js'
import {isParameterProperty, memberKind, memberName, topLevel} from './syntax.js'
import {textOf} from './texts.js'
import {isVueScript, VIRTUAL} from './vue.js'

/** The vocabulary every extraction declares. */
export const VOCABULARY = 'code-model/v0'

/** The code model of `project`'s own sources: its tsconfig's program, outside `node_modules`, without tests. */
export async function codeModel(project: Project): Promise<Extraction> {
  const own = new Set(
    project.sources
      .filter(({source}) => !source.isDeclarationFile && !/\.(?:spec|test)\.[cm]?[jt]sx?$/u.test(source.fileName))
      .map(({source}) => source.fileName),
  )
  const builder = new Builder()
  const model = new Model(project, own, builder)
  for (const {source, checker} of project.sources) {
    if (own.has(source.fileName)) declare(model, source, checker)
  }
  for (const {source, checker} of project.sources) {
    if (own.has(source.fileName)) await connect(model, source, checker)
  }
  routes(model)
  model.events.link(builder)
  model.requests.relay()
  const byId = (a: {id: string}, b: {id: string}) => compareIds(a.id, b.id)
  // A relationship whose end isn't recorded is left out and counted, so one the model got wrong costs that line, not
  // the whole extraction.
  const relationships = [...builder.relationships.values()]
  const kept = relationships.filter(item => builder.entities.has(item.from) && builder.entities.has(item.to))
  const metadata: Data = {ecosystem: 'typescript'}
  if (kept.length < relationships.length) metadata.danglingRelationships = relationships.length - kept.length
  const result = extraction('architecture/v0', [...builder.entities.values()].toSorted(byId), kept.toSorted(byId), metadata)
  result.vocabularies = [VOCABULARY]
  return result
}

export class Model {
  readonly project: Project
  /** The program's own source files, by name. */
  readonly own: Set<string>
  readonly builder: Builder
  readonly requests: Requests
  readonly events = new Events()

  constructor(project: Project, own: Set<string>, builder: Builder) {
    this.project = project
    this.own = own
    this.builder = builder
    this.requests = new Requests(builder, (node, checker) => this.text(node, checker))
  }

  /** The text a string expression has when the compiler can know it (`textOf`). */
  text(node: ts.Expression, checker: ts.TypeChecker): string {
    return textOf(node, checker, declared => this.isOwn(declared))
  }

  /** A declaration's file, repository-relative. */
  file(node: ts.Node): string {
    return this.fileOf(node.getSourceFile().fileName)
  }

  /** A source's file, repository-relative; a Vue component's script is its component's file. */
  fileOf(fileName: string): string {
    const relative = slash(path.relative(this.project.root, native(fileName)))
    return isVueScript(relative) ? relative.slice(0, -VIRTUAL.length) : relative
  }

  isOwn(node: ts.Node): boolean {
    return this.own.has(node.getSourceFile().fileName)
  }

  /**
   * The ID of an own class, interface or enum, its file and name, which stay put when lines move; or of an own module,
   * its file, which holds its top-level functions and variables.
   */
  typeId(node: ts.Node): string | undefined {
    if (ts.isSourceFile(node)) return this.own.has(node.fileName) ? `ts:T:${this.file(node)}` : undefined
    if (!(ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node)) || !node.name) return undefined
    return this.isOwn(node) ? `ts:T:${this.file(node)}#${node.name.text}` : undefined
  }

  /** The ID of an own type's member, `M` for methods and constructors, `P` for data members. */
  memberId(node: ts.Node): string | undefined {
    // A function declared without a body (`declare function`, an overload) is no member: nothing records it.
    if (ts.isFunctionDeclaration(node) && !node.body) return undefined
    const group = groupOf(node)
    if (group) {
      const groupId = this.memberId(group)
      const name = memberName(node)
      return groupId && name !== undefined ? `${groupId.replace(/^ts:P:/u, 'ts:M:')}.${name}` : undefined
    }
    const module = topLevel(node)
    if (module) {
      const moduleId = this.typeId(module)
      const name = memberName(node)
      if (!moduleId || name === undefined) return undefined
      return `ts:${memberKind(node) === 'method' ? 'M' : 'P'}:${moduleId.slice('ts:T:'.length)}#${name}`
    }
    if (!(ts.isClassElement(node) || ts.isTypeElement(node) || ts.isParameter(node))) return undefined
    const owner = ts.isParameter(node) ? node.parent.parent : node.parent
    const ownerId = this.typeId(owner)
    if (!ownerId) return undefined
    const name = memberName(node)
    if (name === undefined) return undefined
    const letter = ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isConstructorDeclaration(node) ? 'M' : 'P'
    return `${ownerId.replace(/^ts:T:/u, `ts:${letter}:`)}.${name}`
  }

  /** The own member a resolved declaration is, if it is one. */
  memberOf(node: ts.Node | undefined): string | undefined {
    if (!node) return undefined
    if (ts.isParameter(node) && !isParameterProperty(node)) return undefined
    return this.memberId(node)
  }
}
