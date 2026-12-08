// A TypeScript program's own classes, interfaces and members, and how they use each other (`code-model/v0`, see
// docs/models/code-model.md): calls in order, reads, writes and assignments between members, HTTP requests that leave
// the process, and, for Angular components, the members a template's events or the framework's lifecycle start from.
import {createHash} from 'node:crypto'
import path from 'node:path'
import ts from 'typescript'
import type {Entity, Evidence, Extraction, Json, Relationship} from '../types.js'
import {extraction, readSource} from '../shared.js'
import {native, slash, type Project} from '../typescript/model.js'
import {compareIds} from '../values.js'
import {eventBindings, handlerCalls} from './templates.js'

/** The vocabulary every extraction declares. */
export const VOCABULARY = 'code-model/v0'

/** Angular lifecycle hooks: the framework calls them, so a flow starts there. */
const LIFECYCLE = new Set(['ngOnInit', 'ngOnChanges', 'ngDoCheck', 'ngAfterContentInit', 'ngAfterViewInit', 'ngOnDestroy'])

/** `HttpClient` methods and the HTTP method each sends; `request` names its own. */
const HTTP_CLIENT: Record<string, string | null> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
  head: 'HEAD',
  options: 'OPTIONS',
  jsonp: 'GET',
  request: null,
}

type Data = Record<string, Json>

/** A request whose address holds some of the member's parameters: each `[name, position]`. */
interface Relay {
  method: string | null
  template: string
  parameters: (readonly [string, number])[]
}

/** A call to an own member, with what it passes. */
interface CallSite {
  caller: string
  target: string
  arguments: readonly ts.Expression[]
  checker: ts.TypeChecker
  /** The caller's own parameters, by position. */
  parameters: string[]
  order: number
}
type Member = ts.ClassElement | ts.TypeElement | ts.ParameterDeclaration | ts.FunctionDeclaration | ts.VariableDeclaration
type Declared = ts.ClassDeclaration | ts.InterfaceDeclaration | ts.EnumDeclaration

class Builder {
  readonly entities = new Map<string, Entity>()
  readonly relationships = new Map<string, Relationship>()

  entity(id: string, kind: string, label: string, data: Data, evidence: Evidence[] = []): void {
    if (this.entities.has(id)) return
    this.entities.set(id, {id, kind, label, data, ...(evidence.length ? {evidence} : {}), confidence: 'authoritative'})
  }

  link(kind: string, from: string, to: string, discriminator = '', data: Data = {}): void {
    if (from === to && (kind === 'calls' || kind === 'holds' || kind === 'uses')) return
    const id = `edge:${kind}:${JSON.stringify([from, to, discriminator])}`
    if (!this.relationships.has(id)) this.relationships.set(id, {id, kind, from, to, data, confidence: 'authoritative'})
  }
}

/** The code model of `project`'s own sources: its tsconfig's program, outside `node_modules`, without tests. */
export async function codeModel(project: Project): Promise<Extraction> {
  const own = new Set(
    project.sources
      .filter(({source}) => !source.isDeclarationFile && !/\.(spec|test)\.[cm]?[jt]sx?$/u.test(source.fileName))
      .map(({source}) => source.fileName),
  )
  const builder = new Builder()
  const model = new Model(project, own, builder)
  for (const {source, checker} of project.sources) {
    if (own.has(source.fileName)) model.declare(source, checker)
  }
  for (const {source, checker} of project.sources) {
    if (own.has(source.fileName)) await model.connect(source, checker)
  }
  model.relay()
  const byId = (a: {id: string}, b: {id: string}) => compareIds(a.id, b.id)
  const result = extraction(
    'architecture/v0',
    [...builder.entities.values()].toSorted(byId),
    [...builder.relationships.values()].toSorted(byId),
    {
      ecosystem: 'typescript',
    },
  )
  result.vocabularies = [VOCABULARY]
  return result
}

class Model {
  constructor(
    private readonly project: Project,
    private readonly own: Set<string>,
    private readonly builder: Builder,
  ) {}

  /** A declaration's file, repository-relative. */
  private file(node: ts.Node): string {
    return slash(path.relative(this.project.root, native(node.getSourceFile().fileName)))
  }

  private isOwn(node: ts.Node): boolean {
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
    const module = topLevel(node)
    if (module) {
      const moduleId = this.typeId(module)
      const name = memberName(node)
      if (!moduleId || name === undefined) return undefined
      return `ts:${memberKind(node) === 'method' ? 'M' : 'P'}:${moduleId.slice('ts:T:'.length)}#${name}`
    }
    if (!(ts.isClassElement(node) || ts.isTypeElement(node) || ts.isParameter(node))) return undefined
    const owner = ts.isParameter(node) ? node.parent.parent : node.parent
    const ownerId = owner && this.typeId(owner)
    if (!ownerId) return undefined
    const name = memberName(node)
    if (name === undefined) return undefined
    const letter = ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isConstructorDeclaration(node) ? 'M' : 'P'
    return `${ownerId.replace(/^ts:T:/u, `ts:${letter}:`)}.${name}`
  }

  /** Records the own types and members of `source`, with their containment and heritage. */
  declare(source: ts.SourceFile, checker: ts.TypeChecker): void {
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node)) this.type(node, checker)
      if (ts.isModuleDeclaration(node) || ts.isModuleBlock(node) || ts.isSourceFile(node)) ts.forEachChild(node, visit)
    }
    visit(source)
    this.module(source, checker)
  }

  /** A file's top-level functions and variables, as the members of a `module` type named for the file. */
  private module(source: ts.SourceFile, checker: ts.TypeChecker): void {
    const members = moduleMembers(source)
    const id = this.typeId(source)
    if (!id || !members.length) return
    const file = this.file(source)
    const name = path.posix.basename(file).replace(/\.[cm]?[jt]sx?$/u, '')
    this.builder.entity(id, 'type', name, {
      typeKind: 'module',
      namespace: file.replace(/\.[cm]?[jt]sx?$/u, ''),
      signature: name,
      accessibility: 'Public',
    })
    for (const member of members) this.member(member, id, checker)
  }

  private type(node: Declared, checker: ts.TypeChecker): void {
    const id = this.typeId(node)
    if (!id || !node.name) return
    const file = this.file(node)
    const data: Data = {
      typeKind: ts.isClassDeclaration(node) ? 'class' : ts.isInterfaceDeclaration(node) ? 'interface' : 'enum',
      namespace: file.replace(/\.[cm]?[jt]sx?$/u, ''),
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
    this.builder.entity(id, 'type', node.name.text, data, declaration(file, node))
    if (!ts.isEnumDeclaration(node)) this.heritage(node, id, data, checker)
    if (ts.isEnumDeclaration(node)) return
    for (const member of node.members) {
      this.member(member, id, checker)
      if (ts.isConstructorDeclaration(member)) {
        for (const parameter of member.parameters) {
          if (isParameterProperty(parameter)) this.member(parameter, id, checker)
        }
      }
    }
  }

  private heritage(node: ts.ClassDeclaration | ts.InterfaceDeclaration, id: string, data: Data, checker: ts.TypeChecker): void {
    const external: Record<string, string[]> = {base: [], interfaces: []}
    for (const clause of node.heritageClauses ?? []) {
      const extending = clause.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassDeclaration(node)
      for (const type of clause.types) {
        const target = this.typeId(declarationOf(checker, type.expression) ?? type)
        const kind = extending ? 'inherits' : 'implements'
        if (target) this.builder.link(kind, id, target, extending ? 'base' : 'interface')
        else (extending ? external.base : external.interfaces)?.push(type.expression.getText())
      }
    }
    if (external.base?.length) data.base = external.base[0] ?? null
    if (external.interfaces?.length) data.interfaces = external.interfaces
  }

  private member(node: Member, owner: string, checker: ts.TypeChecker): void {
    const id = this.memberId(node)
    const name = memberName(node)
    if (!id || name === undefined) return
    const file = this.file(node)
    const data: Data = {memberKind: memberKind(node), signature: signature(node, name, checker)}
    if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) {
      const callSignature = checker.getSignatureFromDeclaration(node)
      if (callSignature) data.returns = checker.typeToString(checker.getReturnTypeOfSignature(callSignature))
    } else if (!ts.isConstructorDeclaration(node)) {
      data.type = checker.typeToString(typeOf(checker, node))
    }
    data.accessibility = accessibility(node)
    if (hasModifier(node, ts.SyntaxKind.StaticKeyword)) data.static = true
    const text = body(node)
    if (text !== undefined) data.sourceHash = digest(text)
    this.builder.entity(id, 'member', name, data, text === undefined ? [] : declaration(file, node, true))
    this.builder.link('contains', owner, id, 'member')
    // A data member of an own type composes it; a parameter of an own type is a dependency.
    const callable =
      ts.isConstructorDeclaration(node) || ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || memberKind(node) === 'method'
    if (!callable) {
      for (const target of this.namedTypes(typeOf(checker, node))) this.builder.link('holds', owner, target, name, {member: id})
    }
    if (ts.isConstructorDeclaration(node) || ts.isMethodDeclaration(node)) {
      for (const parameter of node.parameters) {
        for (const target of this.namedTypes(typeOf(checker, parameter))) this.builder.link('uses', owner, target, 'parameter')
      }
    }
  }

  /** The own types `type` names: itself, its type arguments and array elements. */
  private namedTypes(type: ts.Type, depth = 0): string[] {
    if (depth > 3) return []
    const result: string[] = []
    const declared = type.aliasSymbol?.declarations?.[0] ?? type.getSymbol()?.declarations?.[0]
    const id = declared && this.typeId(declared)
    if (id) result.push(id)
    if (type.isUnion() || type.isIntersection()) for (const part of type.types) result.push(...this.namedTypes(part, depth + 1))
    for (const argument of (type as ts.TypeReference).typeArguments ?? []) result.push(...this.namedTypes(argument, depth + 1))
    return result
  }

  /** Records what each own member's body (or initializer) calls, reads, writes and assigns, and where Angular starts flows. */
  async connect(source: ts.SourceFile, checker: ts.TypeChecker): Promise<void> {
    const classes: ts.ClassDeclaration[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node)) classes.push(node)
      if (ts.isModuleDeclaration(node) || ts.isModuleBlock(node) || ts.isSourceFile(node)) ts.forEachChild(node, visit)
    }
    visit(source)
    for (const member of moduleMembers(source)) {
      const id = this.memberId(member)
      const code = ts.isFunctionDeclaration(member) ? member.body : member.initializer
      if (id && code) new Flow(this, checker, id, parameterNames(member)).walk(code)
    }
    for (const node of classes) {
      for (const member of node.members) {
        const id = this.memberId(member)
        const code = ts.isPropertyDeclaration(member)
          ? member.initializer
          : 'body' in member
            ? (member.body as ts.Node | undefined)
            : undefined
        if (id && code) new Flow(this, checker, id, parameterNames(member)).walk(code)
      }
      await this.entries(node)
    }
  }

  /** Marks the members a component's template events, its host listeners or Angular's lifecycle start a flow from. */
  private async entries(node: ts.ClassDeclaration): Promise<void> {
    const decorator = angularDecorator(node)
    if (!decorator || !['Component', 'Directive'].includes(decorator.name)) return
    const triggers = new Map<string, Set<string>>()
    const add = (name: string, trigger: string): void => {
      const set = triggers.get(name) ?? new Set<string>()
      set.add(trigger)
      triggers.set(name, set)
    }
    for (const template of await this.templates(node, decorator.options)) {
      for (const binding of eventBindings(template)) {
        for (const name of handlerCalls(binding.handler)) add(name, `(${binding.event}) <${binding.element}>`)
      }
    }
    for (const member of node.members) {
      const name = memberName(member)
      if (name === undefined || !ts.isMethodDeclaration(member)) continue
      if (LIFECYCLE.has(name)) add(name, name)
      for (const listener of decorators(member).filter(decorator => decorator.name === 'HostListener')) {
        const event = listener.arguments[0]
        add(name, `@HostListener(${event && ts.isStringLiteralLike(event) ? event.text : ''})`)
      }
    }
    for (const member of node.members) {
      const name = memberName(member)
      const id = this.memberId(member)
      const entity = id ? this.builder.entities.get(id) : undefined
      const found = name === undefined ? undefined : triggers.get(name)
      if (!entity || !found || !isCallable(member)) continue
      entity.data = {...entity.data, entry: 'ui', triggers: [...found].toSorted()}
    }
  }

  /** A component's inline template and the one its `templateUrl` names, when the repository has it. */
  private async templates(node: ts.ClassDeclaration, options: ts.ObjectLiteralExpression | undefined): Promise<string[]> {
    if (!options) return []
    const result: string[] = []
    const inline = stringProperty(options, 'template')
    if (inline !== undefined) result.push(inline)
    const url = stringProperty(options, 'templateUrl')
    if (url !== undefined) {
      const file = path.posix.normalize(path.posix.join(path.posix.dirname(this.file(node)), url))
      const text = await readSource(this.project.context, file).catch(() => undefined)
      if (text !== undefined) result.push(text)
    }
    return result
  }

  /** The own member a resolved declaration is, if it is one. */
  memberOf(node: ts.Node | undefined): string | undefined {
    if (!node) return undefined
    if (ts.isParameter(node) && !isParameterProperty(node)) return undefined
    return this.memberId(node)
  }

  /** The text a string expression has when the compiler can know it: literals, templates, concatenation and constants. */
  text(node: ts.Expression, checker: ts.TypeChecker, depth = 0): string {
    const known = this.constant(node, checker, depth)
    if (known !== undefined) return known
    if (ts.isTemplateExpression(node)) {
      return (
        node.head.text +
        node.templateSpans
          .map(span => (this.constant(span.expression, checker, depth + 1) ?? `{${span.expression.getText()}}`) + span.literal.text)
          .join('')
      )
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return this.text(node.left, checker, depth + 1) + this.text(node.right, checker, depth + 1)
    }
    if (ts.isParenthesizedExpression(node)) return this.text(node.expression, checker, depth + 1)
    return `{${node.getText()}}`
  }

  /** The text of a literal, or of a constant or member initialized to one, or `undefined`. */
  private constant(node: ts.Expression, checker: ts.TypeChecker, depth: number): string | undefined {
    if (depth > 4) return undefined
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text
    // `new URL('api', document.baseURI).pathname`: a path relative to where the page is served.
    if (
      ts.isPropertyAccessExpression(node) &&
      ['pathname', 'href'].includes(node.name.text) &&
      ts.isNewExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'URL' &&
      node.expression.arguments?.[0]
    ) {
      return this.constant(node.expression.arguments[0], checker, depth + 1)
    }
    if (!(ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) return undefined
    const declared = declarationOf(checker, node)
    if (!declared || !this.isOwn(declared)) return undefined
    const constant =
      (ts.isVariableDeclaration(declared) && ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const) || ts.isPropertyDeclaration(declared)
    const initializer = constant ? (declared as {initializer?: ts.Expression}).initializer : undefined
    return initializer ? this.text(initializer, checker, depth + 1) : undefined
  }

  private readonly counts = new Map<string, Map<string, number>>()
  /** Members whose request address is made of their own parameters: `{method, template, parameter positions}`. */
  private readonly relays = new Map<string, Relay>()
  private readonly sites: CallSite[] = []

  /** Records an outgoing HTTP request of `member`, made through `via` when a caller supplied its address. */
  contact(member: string, method: string | null, target: string, via?: string): void {
    const verb = method ?? 'REQUEST'
    const label = `${verb} ${target}`
    const counts = this.counts.get(member) ?? new Map<string, number>()
    this.counts.set(member, counts)
    const nth = counts.get(label) ?? 0
    counts.set(label, nth + 1)
    const id = `${member}:external:http:${label}:${nth}`
    const data: Data = {category: 'http', method: verb, target, assembly: '@angular/common/http'}
    if (via) data.via = via
    this.builder.entity(id, 'external', label, data)
    this.builder.link('contacts', member, id)
  }

  /** Notes that `member` sends a request whose address holds some of its parameters (`{path}`). */
  addRelay(member: string, relay: Relay): void {
    if (!this.relays.has(member)) this.relays.set(member, relay)
  }

  addSite(site: CallSite): void {
    this.sites.push(site)
  }

  /**
   * Fills a relay's parameters with what each caller passes, as SQL passed on to a helper is recorded where it is
   * written: a caller whose arguments are known sends the request, through the relay; one that passes its own
   * parameters on becomes a relay itself, for its callers in the next round.
   */
  relay(): void {
    const done = new Set<string>()
    for (let round = 0; round < 4; round++) {
      let added = false
      for (const site of this.sites) {
        const relay = this.relays.get(site.target)
        const key = `${site.caller}|${site.target}|${site.order}`
        if (!relay || done.has(key)) continue
        done.add(key)
        let template = relay.template
        for (const [name, position] of relay.parameters) {
          const argument = site.arguments[position]
          template = template.replaceAll(`{${name}}`, argument ? this.text(argument, site.checker) : `{${name}}`)
        }
        const passed = site.parameters.flatMap((name, position) =>
          name && template.includes(`{${name}}`) ? [[name, position] as const] : [],
        )
        if (passed.length) {
          if (!this.relays.has(site.caller)) {
            this.relays.set(site.caller, {method: relay.method, template, parameters: passed})
            added = true
          }
        } else {
          this.contact(site.caller, relay.method, template, site.target)
        }
      }
      if (!added) break
    }
  }

  get links(): Builder {
    return this.builder
  }
}

/** What one member's code does, in source order. */
class Flow {
  private order = 0

  constructor(
    private readonly model: Model,
    private readonly checker: ts.TypeChecker,
    private readonly member: string,
    /** The member's own parameters, by position. */
    private readonly parameters: string[],
  ) {}

  /** Records a request; one whose address holds the member's own parameters is also a relay for its callers. */
  private request(method: string | null, address: ts.Expression | undefined): void {
    const target = address ? this.model.text(address, this.checker) : '{}'
    this.model.contact(this.member, method, target)
    const used = this.parameters.flatMap((name, position) => (name && target.includes(`{${name}}`) ? [[name, position] as const] : []))
    if (used.length) this.model.addRelay(this.member, {method, template: target, parameters: used})
  }

  walk(node: ts.Node): void {
    // A nested class is its own type, with its own members.
    if (ts.isClassLike(node) && node.parent) return
    if (ts.isCallExpression(node)) this.call(node)
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) this.assignment(node)
    else if ((ts.isPropertyAccessExpression(node) || ts.isIdentifier(node)) && !isCallee(node)) this.access(node)
    ts.forEachChild(node, child => {
      this.walk(child)
    })
  }

  private call(node: ts.CallExpression): void {
    const callee = node.expression
    if (ts.isPropertyAccessExpression(callee) && callee.name.text in HTTP_CLIENT && this.isHttpClient(callee.expression)) {
      const named = HTTP_CLIENT[callee.name.text] ?? null
      const method = named ?? (node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) ? node.arguments[0].text.toUpperCase() : null)
      this.request(method, node.arguments[named === null ? 1 : 0])
      return
    }
    if (ts.isIdentifier(callee) && callee.text === 'fetch' && !this.model.memberOf(declarationOf(this.checker, callee))) {
      this.request(fetchMethod(node.arguments[1]), node.arguments[0])
      return
    }
    const target = this.model.memberOf(declarationOf(this.checker, callee))
    if (!target) return
    this.model.addSite({
      caller: this.member,
      target,
      arguments: node.arguments,
      checker: this.checker,
      parameters: this.parameters,
      order: this.order,
    })
    this.model.links.link('calls', this.member, target, String(this.order), {order: this.order++})
  }

  private assignment(node: ts.BinaryExpression): void {
    const target = this.model.memberOf(declarationOf(this.checker, node.left))
    if (!target) return
    const value = skipParentheses(node.right)
    const source = this.model.memberOf(declarationOf(this.checker, value))
    if (source && !ts.isCallExpression(value)) {
      this.model.links.link('assigns', source, target, this.member, {in: this.member})
    } else if (isConstant(value)) {
      this.model.links.link('sets', this.member, target, value.getText(), {value: value.getText()})
    }
  }

  private access(node: ts.PropertyAccessExpression | ts.Identifier): void {
    // The name of a property access is resolved with it, not on its own.
    if (ts.isIdentifier(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) return
    const target = this.model.memberOf(declarationOf(this.checker, node))
    if (!target) return
    // A method passed on (`subscribe(this.load)`) is called from here.
    if (target.startsWith('ts:M:')) {
      this.model.links.link('calls', this.member, target, String(this.order), {order: this.order++})
      return
    }
    const written = ts.isBinaryExpression(node.parent) && node.parent.left === node && isAssignment(node.parent.operatorToken.kind)
    this.model.links.link(written ? 'writes' : 'reads', this.member, target)
  }

  /** Whether `node` is an Angular `HttpClient`: by its type, or, when the packages aren't installed, as declared. */
  private isHttpClient(node: ts.Expression): boolean {
    if (this.checker.getTypeAtLocation(node).getSymbol()?.getName() === 'HttpClient') return true
    const declared = declarationOf(this.checker, node)
    if (!declared) return false
    const type = 'type' in declared ? (declared.type as ts.TypeNode | undefined) : undefined
    const initializer = 'initializer' in declared ? (declared.initializer as ts.Expression | undefined) : undefined
    return type?.getText() === 'HttpClient' || /^inject\(\s*HttpClient\b/u.test(initializer?.getText() ?? '')
  }
}

/** Whether a constructor parameter declares a data member (`private api: Api`). */
function isParameterProperty(node: ts.Node): boolean {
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
function declarationOf(checker: ts.TypeChecker, node: ts.Node): ts.Declaration | undefined {
  const named = ts.isCallExpression(node) ? node.expression : node
  const target = ts.isPropertyAccessExpression(named) ? named.name : ts.isExpressionWithTypeArguments(named) ? named.expression : named
  let symbol = checker.getSymbolAtLocation(target)
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  return symbol?.valueDeclaration ?? symbol?.declarations?.[0]
}

function memberName(node: ts.Node): string | undefined {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  const name = (node as {name?: ts.Node}).name
  if (!name) return undefined
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return undefined
}

/** The names of a member's own parameters, by position: a function's, a method's, or a function a variable holds. */
function parameterNames(node: ts.Node): string[] {
  const callable =
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
      ? node
      : (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
          node.initializer &&
          (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
        ? node.initializer
        : undefined
  return (callable?.parameters ?? []).map(parameter => (ts.isIdentifier(parameter.name) ? parameter.name.text : ''))
}

/** The file a top-level function or variable belongs to. */
function topLevel(node: ts.Node): ts.SourceFile | undefined {
  if (ts.isFunctionDeclaration(node)) return ts.isSourceFile(node.parent) ? node.parent : undefined
  if (ts.isVariableDeclaration(node)) {
    const statement = node.parent.parent
    return ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent) ? statement.parent : undefined
  }
  return undefined
}

/** A file's top-level named functions and variables. */
function moduleMembers(source: ts.SourceFile): (ts.FunctionDeclaration | ts.VariableDeclaration)[] {
  return source.statements.flatMap((statement): (ts.FunctionDeclaration | ts.VariableDeclaration)[] => {
    if (ts.isFunctionDeclaration(statement)) return statement.name && statement.body ? [statement] : []
    if (ts.isVariableStatement(statement))
      return statement.declarationList.declarations.filter(declaration => ts.isIdentifier(declaration.name))
    return []
  })
}

/** A variable holding a function: called like a method. */
function holdsFunction(node: ts.Node): boolean {
  const initializer = ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) ? node.initializer : undefined
  return initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
}

function memberKind(node: ts.Node): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) return 'method'
  if (ts.isVariableDeclaration(node) && holdsFunction(node)) return 'method'
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isPropertySignature(node)) return 'property'
  return 'field'
}

function signature(node: Member, name: string, checker: ts.TypeChecker): string {
  const callable =
    ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isConstructorDeclaration(node) || ts.isFunctionDeclaration(node)
      ? node
      : ts.isVariableDeclaration(node) &&
          node.initializer &&
          (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
        ? node.initializer
        : undefined
  if (callable) {
    const parameters = callable.parameters.map(parameter =>
      parameter.getText().replace(/^(?:(?:public|private|protected|readonly)\s+)+/u, ''),
    )
    return `${name}(${parameters.join(', ')})`
  }
  return `${name}: ${checker.typeToString(typeOf(checker, node))}`
}

/** The type a declaration declares. */
function typeOf(checker: ts.TypeChecker, node: ts.Node): ts.Type {
  const name = (node as {name?: ts.Node}).name
  const symbol = name && checker.getSymbolAtLocation(name)
  return symbol ? checker.getTypeOfSymbolAtLocation(symbol, node) : checker.getTypeAtLocation(node)
}

function accessibility(node: ts.Node): string {
  const module = topLevel(node)
  if (module) {
    const declared = ts.isVariableDeclaration(node) ? node.parent.parent : node
    return hasModifier(declared, ts.SyntaxKind.ExportKeyword) ? 'Public' : 'Private'
  }
  const name = (node as {name?: ts.Node}).name
  if (name && ts.isPrivateIdentifier(name)) return 'Private'
  if (hasModifier(node, ts.SyntaxKind.PrivateKeyword)) return 'Private'
  if (hasModifier(node, ts.SyntaxKind.ProtectedKeyword)) return 'Protected'
  return 'Public'
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(modifier => modifier.kind === kind) ?? false)
}

function typeParameters(parameters: ts.NodeArray<ts.TypeParameterDeclaration> | undefined): string {
  return parameters?.length ? `<${parameters.map(parameter => parameter.name.text).join(', ')}>` : ''
}

/** A member's declaration text, indentation removed, when it has code: methods, constructors, accessors, initialized fields. */
function body(node: Member): string | undefined {
  const hasCode =
    ((ts.isMethodDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)) &&
      node.body) ||
    ((ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node)) && node.initializer)
  if (!hasCode) return undefined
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
function declaration(file: string, node: ts.Node, withEnd = false): Evidence[] {
  const source = node.getSourceFile()
  const start = source.getLineAndCharacterOfPosition(node.getStart(source))
  const end = source.getLineAndCharacterOfPosition(node.getEnd())
  return [
    {kind: 'declaration', source: file, location: {line: start.line + 1, column: start.character + 1}},
    ...(withEnd ? [{kind: 'declaration-end', source: file, location: {line: end.line + 1, column: end.character + 1}}] : []),
  ]
}

function digest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)
}

interface Decorator {
  name: string
  arguments: readonly ts.Expression[]
  options: ts.ObjectLiteralExpression | undefined
}

function decorators(node: ts.Node): Decorator[] {
  if (!ts.canHaveDecorators(node)) return []
  return (ts.getDecorators(node) ?? []).flatMap(decorator => {
    const call = decorator.expression
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return []
    const [first] = call.arguments
    return [
      {name: call.expression.text, arguments: call.arguments, options: first && ts.isObjectLiteralExpression(first) ? first : undefined},
    ]
  })
}

/** The Angular decorator that makes a class a component, directive, service, pipe or module. */
function angularDecorator(node: ts.ClassDeclaration): Decorator | undefined {
  return decorators(node).find(decorator => ['Component', 'Directive', 'Injectable', 'Pipe', 'NgModule'].includes(decorator.name))
}

function stringProperty(options: ts.ObjectLiteralExpression, name: string): string | undefined {
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) || memberName(property) !== name) continue
    if (ts.isStringLiteralLike(property.initializer)) return property.initializer.text
  }
  return undefined
}

function fetchMethod(options: ts.Expression | undefined): string {
  if (options && ts.isObjectLiteralExpression(options)) {
    const method = stringProperty(options, 'method')
    if (method) return method.toUpperCase()
  }
  return 'GET'
}

/** A method, or a field holding a function: what a template event can call. */
function isCallable(node: ts.ClassElement): boolean {
  return ts.isMethodDeclaration(node) || holdsFunction(node)
}

function isCallee(node: ts.Node): boolean {
  const parent = node.parent
  return ts.isCallExpression(parent) && parent.expression === node
}

function isAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
}

function isConstant(node: ts.Expression): boolean {
  return (
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))
  )
}

function skipParentheses(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? skipParentheses(node.expression) : node
}
