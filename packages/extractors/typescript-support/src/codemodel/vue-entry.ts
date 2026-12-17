// Where a Vue component starts flows: its setup, which runs the script's top-level code and renders the own components
// its template names, and the functions its template's events call.
import path from 'node:path'
import ts from 'typescript'
import {native} from '../typescript/model.js'
import {eventName} from './events.js'
import {Flow} from './flow.js'
import {VUE_HOOKS} from './frameworks.js'
import type {Model} from './model.js'
import {holdsFunction, memberName, moduleMembers, setupId} from './syntax.js'
import {controlLabel, triggerOf} from './labels.js'
import {addTrigger, type Triggers} from './triggers.js'
import {pascal, VIRTUAL, vueBindings, vueExpressions, vueHandlerCalls, vueNames, vueTags, vueTemplate} from './vue.js'

/** The Vue lifecycle hooks and watchers a statement registers. */
function vueHooks(statement: ts.Statement, triggers: Set<string>): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && VUE_HOOKS.has(node.expression.text)) {
      triggers.add(node.expression.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(statement)
}

/**
 * A Vue component: its setup runs its script's top-level code (registering lifecycle hooks and watchers, calling
 * composables), renders the own components its template names and calls or reads what its bindings use; its template's
 * events call its functions.
 */
export function vueComponent(model: Model, source: ts.SourceFile, checker: ts.TypeChecker): void {
  const moduleId = model.typeId(source)
  if (!moduleId) return
  const setup = setupId(moduleId)
  const flow = new Flow(model, checker, setup, [])
  const triggers = new Set(['setup'])
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) || ts.isImportDeclaration(statement)) continue
    if (ts.isVariableStatement(statement) && statement.declarationList.declarations.every(holdsFunction)) continue
    flow.walk(statement)
    vueHooks(statement, triggers)
  }
  const text = model.project.texts.get(native(source.fileName).slice(0, -VIRTUAL.length)) ?? ''
  const template = vueTemplate(text)
  const imported = importedComponents(model, source)
  for (const tag of vueTags(template)) {
    const child = imported.get(tag.includes('-') ? pascal(tag) : tag)
    if (child && child !== setup) flow.callsTo(child)
  }
  templateReferences(model, source, setup, flow, template)
  model.builder.mark(setup, {entry: 'ui', triggers: [...triggers].toSorted()})
  const handlers: Triggers = new Map()
  const functions = functionsOf(model, source)
  for (const binding of vueBindings(template)) {
    const label = controlLabel(binding.following, binding.element, binding.attributes)
    const trigger = triggerOf(`(@${binding.event})`, binding.element, label)
    const names = vueHandlerCalls(binding.handler)
    for (const name of names) addTrigger(handlers, name, trigger)
    for (const raised of binding.handler.matchAll(/\$emit\(\s*['"]([\w:-]+)['"]/gu)) {
      if (raised[1]) model.events.raisedBy(`${setup}|${eventName(raised[1])}`, trigger)
    }
    // An event a child component raises calls the handlers bound to it.
    const child = imported.get(binding.written.includes('-') ? pascal(binding.written) : binding.written)
    const called = names.flatMap(name => functions.get(name) ?? [])
    if (!child) continue
    model.events.listen({
      element: binding.element,
      attributes: '',
      event: binding.event,
      handlers: called,
      key: `${child}|${eventName(binding.event)}`,
    })
  }
  for (const member of moduleMembers(source)) {
    const name = memberName(member)
    const found = name === undefined ? undefined : handlers.get(name)
    if (!found || !(ts.isFunctionDeclaration(member) || holdsFunction(member))) continue
    model.builder.mark(model.memberId(member), {entry: 'ui', triggers: [...found].toSorted()})
  }
}

/** The own Vue components a script imports, by the name it imports each as, to each one's setup. */
function importedComponents(model: Model, source: ts.SourceFile): Map<string, string> {
  const result = new Map<string, string>()
  const program = model.project.programs.find(candidate => candidate.getSourceFile(source.fileName))
  const host: ts.ModuleResolutionHost = {
    fileExists: file => model.project.texts.has(native(file)),
    readFile: file => model.project.texts.get(native(file)),
  }
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    const specifier = statement.moduleSpecifier.text
    if (!specifier.endsWith('.vue')) continue
    const resolved = program
      ? ts.resolveModuleName(specifier, source.fileName, program.getCompilerOptions(), host).resolvedModule?.resolvedFileName
      : undefined
    const target = resolved ?? path.posix.join(path.posix.dirname(source.fileName), `${specifier}${VIRTUAL}`)
    if (!model.own.has(target)) continue
    const names = [statement.importClause?.name?.text]
    const bindings = statement.importClause?.namedBindings
    if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map(element => element.name.text))
    for (const name of names) if (name) result.set(name, setupId(`ts:T:${model.fileOf(target)}`))
  }
  return result
}

/**
 * What a template's bindings and interpolations use of the script: a function it calls (`:class="statusClass(item)"`)
 * is called by setup, which renders the template; a value it shows is read by it.
 */
function templateReferences(model: Model, source: ts.SourceFile, setup: string, flow: Flow, template: string): void {
  const referenced = new Set(vueExpressions(template).flatMap(vueNames))
  for (const member of moduleMembers(source)) {
    const name = memberName(member)
    const id = model.memberId(member)
    if (name === undefined || id === undefined || !referenced.has(name)) continue
    if (ts.isFunctionDeclaration(member) || holdsFunction(member)) flow.callsTo(id)
    else model.builder.link('reads', setup, id)
  }
}

/** The functions a Vue script declares at its top level, by name, to their IDs. */
function functionsOf(model: Model, source: ts.SourceFile): Map<string, string> {
  return new Map(
    moduleMembers(source).flatMap(member => {
      const name = memberName(member)
      const id = model.memberId(member)
      return name !== undefined && id !== undefined && (ts.isFunctionDeclaration(member) || holdsFunction(member))
        ? [[name, id] as const]
        : []
    }),
  )
}
