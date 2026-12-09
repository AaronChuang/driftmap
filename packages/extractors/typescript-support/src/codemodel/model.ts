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
import {isVueScript, pascal, VIRTUAL, vueBindings, vueHandlerCalls, vueTags, vueTemplate} from './vue.js'

/** The vocabulary every extraction declares. */
export const VOCABULARY = 'code-model/v0'

/** Vue's lifecycle and watcher functions: a component's setup registering one runs code later, on Vue's call. */
const VUE_HOOKS = new Set([
  'onMounted',
  'onBeforeMount',
  'onUpdated',
  'onUnmounted',
  'onBeforeUnmount',
  'onActivated',
  'watch',
  'watchEffect',
])

/** React's effect hooks: a component's effects run after it renders. */
const REACT_EFFECTS = new Set(['useEffect', 'useLayoutEffect'])

/** axios's methods and the HTTP method each sends; `request` names its own in its config. */
const AXIOS: Record<string, string | null> = {
  get: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  delete: 'DELETE',
  head: 'HEAD',
  options: 'OPTIONS',
  request: null,
}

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
  /** The package sending it. */
  assembly: string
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
type Member =
  | ts.ClassElement
  | ts.TypeElement
  | ts.ParameterDeclaration
  | ts.FunctionDeclaration
  | ts.VariableDeclaration
  | ts.PropertyAssignment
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

class Model {
  constructor(
    private readonly project: Project,
    private readonly own: Set<string>,
    private readonly builder: Builder,
  ) {}

  /** A declaration's file, repository-relative. */
  private file(node: ts.Node): string {
    return this.fileOf(node.getSourceFile().fileName)
  }

  /** A source's file, repository-relative; a Vue component's script is its component's file. */
  private fileOf(fileName: string): string {
    const relative = slash(path.relative(this.project.root, native(fileName)))
    return isVueScript(relative) ? relative.slice(0, -VIRTUAL.length) : relative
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
    const vue = isVueScript(source.fileName)
    // A Vue component is a type even when its script declares nothing: its template renders it.
    if (!id || (!members.length && !vue)) return
    const file = this.file(source)
    const name = path.posix.basename(file).replace(/\.(?:[cm]?[jt]sx?|vue)$/u, '')
    const data: Data = {
      typeKind: 'module',
      namespace: file.replace(/\.(?:[cm]?[jt]sx?|vue)$/u, ''),
      signature: name,
      accessibility: 'Public',
    }
    if (vue) data.component = 'vue'
    this.builder.entity(id, 'type', name, data, vue ? declaration(file, source) : [])
    for (const member of members) this.member(member, id, checker)
    if (vue) {
      const setup = setupId(id)
      this.builder.entity(setup, 'member', 'setup', {memberKind: 'method', signature: 'setup()', accessibility: 'Public'})
      this.builder.link('contains', id, setup, 'member')
    }
  }

  private type(node: Declared, checker: ts.TypeChecker): void {
    const id = this.typeId(node)
    if (!id || !node.name) return
    const file = this.file(node)
    const data: Data = {
      typeKind: ts.isClassDeclaration(node) ? 'class' : ts.isInterfaceDeclaration(node) ? 'interface' : 'enum',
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
    this.builder.entity(id, 'type', node.name.text, data, declaration(file, node))
    if (!ts.isEnumDeclaration(node)) this.heritage(node, id, data, checker)
    if (ts.isEnumDeclaration(node)) return
    for (const member of node.members) {
      this.member(member, id, checker)
      for (const grouped of groupedFunctions(member)) this.member(grouped, id, checker)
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
    const group = groupOf(node)
    const own = memberName(node)
    // A function of a group (`articles = {getArticles: () => …}`) is named with it: `articles.getArticles`.
    const name = own !== undefined && group ? `${memberName(group)}.${own}` : own
    if (!id || name === undefined) return
    const file = this.file(node)
    const data: Data = {memberKind: memberKind(node), signature: signature(node, name, checker)}
    if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) {
      const callSignature = checker.getSignatureFromDeclaration(node)
      if (callSignature) data.returns = typeText(checker, checker.getReturnTypeOfSignature(callSignature))
    } else if (!ts.isConstructorDeclaration(node)) {
      data.type = typeText(checker, typeOf(checker, node))
    }
    data.accessibility = accessibility(node)
    if (hasModifier(node, ts.SyntaxKind.StaticKeyword)) data.static = true
    const annotations = decoratorNames(node)
    if (annotations.length) data.annotations = annotations
    if (isReactComponent(node)) data.component = 'react'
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
    const vue = isVueScript(source.fileName)
    for (const member of moduleMembers(source)) {
      const id = this.memberId(member)
      // A Vue component's setup runs its variables' initializers: `const {data} = useArticles()` is the component's.
      if (vue && !ts.isFunctionDeclaration(member) && !holdsFunction(member)) continue
      const code = ts.isFunctionDeclaration(member) ? member.body : member.initializer
      if (id && code) new Flow(this, checker, id, parameterNames(member)).walk(code)
      if (id && isReactComponent(member)) this.reactEntry(member, id)
    }
    if (vue) this.vueComponent(source, checker)
    for (const node of classes) {
      for (const member of node.members) {
        for (const grouped of groupedFunctions(member)) {
          const groupedId = this.memberId(grouped)
          if (groupedId) new Flow(this, checker, groupedId, parameterNames(grouped)).walk(grouped.initializer)
        }
        // A group's functions are members of their own; its initializer is nothing else.
        if (groupedFunctions(member).length) continue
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

  /**
   * A React component's entry: the events its JSX binds (`onClick` on a `<button>`) and its effects, which start flows
   * through the handlers and effects it declares inside itself.
   */
  private reactEntry(member: ts.FunctionDeclaration | ts.VariableDeclaration, id: string): void {
    const triggers = new Set<string>()
    const visit = (node: ts.Node): void => {
      if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && /^on[A-Z]/u.test(node.name.text)) {
        const element = node.parent.parent
        const tag = ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element) ? element.tagName.getText() : ''
        triggers.add(`(${node.name.text}) <${tag}>`)
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && REACT_EFFECTS.has(node.expression.text)) {
        triggers.add(node.expression.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(member)
    const entity = this.builder.entities.get(id)
    if (entity && triggers.size) entity.data = {...entity.data, entry: 'ui', triggers: [...triggers].toSorted()}
  }

  /**
   * A Vue component: its setup runs its script's top-level code (registering lifecycle hooks and watchers, calling
   * composables) and renders the own components its template names; its template's events call its functions.
   */
  private vueComponent(source: ts.SourceFile, checker: ts.TypeChecker): void {
    const moduleId = this.typeId(source)
    if (!moduleId) return
    const setup = setupId(moduleId)
    const flow = new Flow(this, checker, setup, [])
    const triggers = new Set(['setup'])
    for (const statement of source.statements) {
      if (ts.isFunctionDeclaration(statement) || ts.isImportDeclaration(statement)) continue
      if (ts.isVariableStatement(statement) && statement.declarationList.declarations.every(holdsFunction)) continue
      flow.walk(statement)
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && VUE_HOOKS.has(node.expression.text)) {
          triggers.add(node.expression.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(statement)
    }
    const text = this.project.texts.get(native(source.fileName).slice(0, -VIRTUAL.length)) ?? ''
    const template = vueTemplate(text)
    const imported = this.importedComponents(source)
    for (const tag of vueTags(template)) {
      const child = imported.get(tag.includes('-') ? pascal(tag) : tag)
      if (child && child !== setup) flow.callsTo(child)
    }
    const setupEntity = this.builder.entities.get(setup)
    if (setupEntity) setupEntity.data = {...setupEntity.data, entry: 'ui', triggers: [...triggers].toSorted()}
    const handlers = new Map<string, Set<string>>()
    for (const binding of vueBindings(template)) {
      for (const name of vueHandlerCalls(binding.handler)) {
        const set = handlers.get(name) ?? new Set<string>()
        set.add(`(@${binding.event}) <${binding.element}>`)
        handlers.set(name, set)
      }
    }
    for (const member of moduleMembers(source)) {
      const name = memberName(member)
      const id = this.memberId(member)
      const found = name === undefined ? undefined : handlers.get(name)
      const entity = id ? this.builder.entities.get(id) : undefined
      if (!entity || !found || !(ts.isFunctionDeclaration(member) || holdsFunction(member))) continue
      entity.data = {...entity.data, entry: 'ui', triggers: [...found].toSorted()}
    }
  }

  /** The own Vue components a script imports, by the name it imports each as, to each one's setup. */
  private importedComponents(source: ts.SourceFile): Map<string, string> {
    const result = new Map<string, string>()
    const program = this.project.programs.find(candidate => candidate.getSourceFile(source.fileName))
    const host: ts.ModuleResolutionHost = {
      fileExists: file => this.project.texts.has(native(file)),
      readFile: file => this.project.texts.get(native(file)),
    }
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      const specifier = statement.moduleSpecifier.text
      if (!specifier.endsWith('.vue')) continue
      const resolved = program
        ? ts.resolveModuleName(specifier, source.fileName, program.getCompilerOptions(), host).resolvedModule?.resolvedFileName
        : undefined
      const target = resolved ?? path.posix.join(path.posix.dirname(source.fileName), `${specifier}${VIRTUAL}`)
      if (!this.own.has(target)) continue
      const names = [statement.importClause?.name?.text]
      const bindings = statement.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map(element => element.name.text))
      for (const name of names) if (name) result.set(name, setupId(`ts:T:${this.fileOf(target)}`))
    }
    return result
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
  contact(member: string, method: string | null, target: string, assembly: string, via?: string): void {
    const verb = method ?? 'REQUEST'
    const label = `${verb} ${target}`
    const counts = this.counts.get(member) ?? new Map<string, number>()
    this.counts.set(member, counts)
    const nth = counts.get(label) ?? 0
    counts.set(label, nth + 1)
    const id = `${member}:external:http:${label}:${nth}`
    const data: Data = {category: 'http', method: verb, target, assembly}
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
            this.relays.set(site.caller, {method: relay.method, assembly: relay.assembly, template, parameters: passed})
            added = true
          }
        } else {
          this.contact(site.caller, relay.method, template, relay.assembly, site.target)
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
  private request(method: string | null, address: ts.Expression | undefined, assembly: string, base = ''): void {
    const target = base + (address ? this.model.text(address, this.checker) : '{}')
    this.model.contact(this.member, method, target, assembly)
    const used = this.parameters.flatMap((name, position) => (name && target.includes(`{${name}}`) ? [[name, position] as const] : []))
    if (used.length) this.model.addRelay(this.member, {method, assembly, template: target, parameters: used})
  }

  /** Records a call of an own member from here, as rendering a child component calls its setup. */
  callsTo(target: string): void {
    this.model.links.link('calls', this.member, target, String(this.order), {order: this.order++})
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
      this.request(method, node.arguments[named === null ? 1 : 0], '@angular/common/http')
      return
    }
    if (ts.isIdentifier(callee) && callee.text === 'fetch' && !this.model.memberOf(declarationOf(this.checker, callee))) {
      this.request(fetchMethod(node.arguments[1]), node.arguments[0], 'fetch')
      return
    }
    if (this.axios(node)) return
    const target = this.model.memberOf(declarationOf(this.checker, callee))
    if (!target) return
    // A generated client's endpoint: `this.request({path: \`/articles/\${slug}\`, method: 'GET'})`.
    const [config] = node.arguments
    if (config && ts.isObjectLiteralExpression(config)) {
      const method = propertyValue(config, 'method')
      const address = propertyValue(config, 'path') ?? propertyValue(config, 'url')
      if (method && ts.isStringLiteralLike(method) && address) this.request(method.text.toUpperCase(), address, 'http')
    }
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

  /**
   * An axios request: `axios.get(url)`, `api.post(url, body)` on an instance `axios.create({baseURL})` made, whose base
   * address leads the request's; `axios(config)` and `request(config)` name theirs in the config.
   */
  private axios(node: ts.CallExpression): boolean {
    const callee = node.expression
    if (ts.isPropertyAccessExpression(callee) && callee.name.text in AXIOS && this.isAxios(callee.expression)) {
      const named = AXIOS[callee.name.text] ?? null
      const base = this.baseUrl(callee.expression)
      const config = named === null ? node.arguments[0] : undefined
      if (config && ts.isObjectLiteralExpression(config)) {
        this.request(fetchMethod(config), propertyValue(config, 'url'), 'axios', base)
      } else {
        this.request(named, node.arguments[0], 'axios', base)
      }
      return true
    }
    if (ts.isIdentifier(callee) && this.isAxios(callee)) {
      const [first, second] = node.arguments
      if (first && ts.isObjectLiteralExpression(first))
        this.request(fetchMethod(first), propertyValue(first, 'url'), 'axios', this.baseUrl(callee))
      else this.request(second && ts.isObjectLiteralExpression(second) ? fetchMethod(second) : 'GET', first, 'axios', this.baseUrl(callee))
      return true
    }
    return false
  }

  /** Whether `node` is axios or an instance of it: by its type, or, when the packages aren't installed, as declared. */
  private isAxios(node: ts.Expression): boolean {
    const type = this.checker.getTypeAtLocation(node)
    const name = type.aliasSymbol?.getName() ?? type.getSymbol()?.getName()
    if (name && ['AxiosInstance', 'AxiosStatic', 'Axios'].includes(name)) return true
    let symbol = this.checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node)
    const imported = symbol?.declarations?.[0]
    if (imported && (ts.isImportClause(imported) || ts.isImportSpecifier(imported) || ts.isNamespaceImport(imported))) {
      const declaration = ts.findAncestor(imported, ts.isImportDeclaration)
      if (declaration && ts.isStringLiteral(declaration.moduleSpecifier) && declaration.moduleSpecifier.text === 'axios') return true
    }
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = this.checker.getAliasedSymbol(symbol)
    const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
    if (!declared) return false
    const annotation = 'type' in declared ? (declared.type as ts.TypeNode | undefined)?.getText() : undefined
    const initializer = 'initializer' in declared ? (declared.initializer as ts.Expression | undefined)?.getText() : undefined
    return annotation === 'AxiosInstance' || /^axios\s*\.\s*create\s*\(/u.test(initializer ?? '')
  }

  /** The base address of an axios instance `axios.create({baseURL})` made. */
  private baseUrl(node: ts.Expression): string {
    const declared = declarationOf(this.checker, node)
    const initializer = declared && 'initializer' in declared ? (declared.initializer as ts.Expression | undefined) : undefined
    if (!initializer || !ts.isCallExpression(initializer)) return ''
    const [options] = initializer.arguments
    const base = options && ts.isObjectLiteralExpression(options) ? propertyValue(options, 'baseURL') : undefined
    return base ? this.model.text(base, this.checker).replace(/\/$/u, '') : ''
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
      : (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node)) &&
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
  const initializer =
    ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node) ? node.initializer : undefined
  return initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
}

function memberKind(node: ts.Node): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) return 'method'
  if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && holdsFunction(node)) return 'method'
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isPropertySignature(node)) return 'property'
  return 'field'
}

function signature(node: Member, name: string, checker: ts.TypeChecker): string {
  const callable =
    ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isConstructorDeclaration(node) || ts.isFunctionDeclaration(node)
      ? node
      : (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) &&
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
  return `${name}: ${typeText(checker, typeOf(checker, node))}`
}

/**
 * A type's text. A type from a module the file doesn't import is written with the module's absolute path
 * (`import("/home/amy/shop/src/user").User`): that path is left out (`User`), so the model names no host directory.
 */
function typeText(checker: ts.TypeChecker, type: ts.Type): string {
  return checker
    .typeToString(type)
    .replaceAll(/import\("([^"]+)"\)(\.?)/gu, (whole, module: string, dot: string) =>
      path.isAbsolute(module) || /^[A-Za-z]:[\\/]/u.test(module)
        ? dot
          ? ''
          : `import(${JSON.stringify(path.basename(module).replace(/\.[cm]?[jt]sx?$/u, ''))})`
        : whole,
    )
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
    ((ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer)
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

/** The names of a declaration's decorators, called or not (`Input` for `@Input()`): a renderer tells by them what a framework calls or fills. */
function decoratorNames(node: ts.Node): string[] {
  if (!ts.canHaveDecorators(node)) return []
  return (ts.getDecorators(node) ?? []).flatMap(decorator => {
    const callee = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined
    return name ? [name] : []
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

/** The ID of a Vue component's setup: the member that runs its script's top-level code. */
function setupId(moduleId: string): string {
  return `ts:M:${moduleId.slice('ts:T:'.length)}#setup`
}

/** The value of an object literal's property `name`. */
function propertyValue(options: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const property of options.properties) {
    if (ts.isPropertyAssignment(property) && memberName(property) === name) return property.initializer
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === name) return property.name
  }
  return undefined
}

/** A file's top-level function, or a variable holding one, named as a component is and returning JSX. */
function isReactComponent(node: ts.Node): node is ts.FunctionDeclaration | ts.VariableDeclaration {
  if (!topLevel(node)) return false
  const name = memberName(node)
  if (!name || !/^[A-Z]/u.test(name)) return false
  const code = ts.isFunctionDeclaration(node)
    ? node.body
    : ts.isVariableDeclaration(node) && holdsFunction(node)
      ? node.initializer
      : undefined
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

/**
 * The functions a class property groups in an object literal, as a generated API client's endpoints:
 * `articles = {getArticles: (query) => this.request({…})}`.
 */
function groupedFunctions(member: ts.Node): ts.PropertyAssignment[] {
  if (!ts.isPropertyDeclaration(member) || !member.initializer || !ts.isObjectLiteralExpression(member.initializer)) return []
  return member.initializer.properties.filter(
    (property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && holdsFunction(property),
  )
}

/** The class property whose object literal groups a function (see `groupedFunctions`). */
function groupOf(node: ts.Node): ts.PropertyDeclaration | undefined {
  if (!ts.isPropertyAssignment(node) || !holdsFunction(node)) return undefined
  const literal = node.parent
  const property = literal.parent
  return ts.isPropertyDeclaration(property) && property.initializer === literal && ts.isClassLike(property.parent) ? property : undefined
}
