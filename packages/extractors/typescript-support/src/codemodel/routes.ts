// The pages a component is shown at, from the program's route tables: arrays of the objects routers take,
// `{path: 'orders', component: OrdersComponent, children: […]}`, in Angular's `Routes`, Vue Router's `routes` and React
// Router's route objects. A component is named directly, by a lazy import (`() => import('./Orders.vue')`,
// `loadComponent: () => import('./orders').then(m => m.OrdersComponent)`) or as JSX (`element: <Orders />`); children
// are a table inline, one named by a variable, or a lazy import of one (`loadChildren`). Each component's type (a
// class, or a module for a Vue or React component) gets its full paths as `data.routes`. Angular's guards and resolvers
// (`canActivate: [AuthGuard]`, `canMatch: [adminGuard]`, `resolve: {user: UserResolver}`) run when a route is navigated
// to, so each is an entry, started by its key and the route's path.
import ts from 'typescript'
import {lazy} from './lazy-imports.js'
import type {Model} from './model.js'
import {guardTriggers, pathsOf, type Route} from './route-paths.js'
import {memberName, topLevel} from './syntax.js'

/** The properties that name the component a route shows. */
const COMPONENT_KEYS = new Set(['component', 'loadComponent', 'element', 'Component', 'lazy'])

/** The properties that name a route's children. */
const CHILDREN_KEYS = new Set(['children', 'loadChildren'])

/** The properties that name what a router runs before showing a route; a class guard's method is named as its key. */
const GUARD_KEYS = new Set(['canActivate', 'canActivateChild', 'canDeactivate', 'canMatch', 'canLoad', 'resolve'])

type Table = ts.ArrayLiteralExpression

/** Records `data.routes` on each component the program's route tables show. */
export function routes(model: Model): void {
  const tables = new Map<Table, Route<Table>[]>()
  for (const {source, checker} of model.project.sources) {
    if (!model.own.has(source.fileName)) continue
    const visit = (node: ts.Node): void => {
      if (ts.isArrayLiteralExpression(node)) {
        const found = tableOf(model, node, checker)
        if (found) tables.set(node, found)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  for (const [component, paths] of pathsOf(tables)) model.builder.mark(component, {routes: paths})
  for (const [member, triggers] of guardTriggers(tables)) {
    const marked = model.builder.entities.get(member)?.data?.triggers
    const before = Array.isArray(marked) ? marked.filter(each => typeof each === 'string') : []
    model.builder.mark(member, {entry: 'ui', triggers: [...new Set([...before, ...triggers])].toSorted()})
  }
}

/** The routes of an array that is a route table: its objects with a string `path`, one at least showing something. */
function tableOf(model: Model, node: Table, checker: ts.TypeChecker): Route<Table>[] | undefined {
  const objects = node.elements.filter(ts.isObjectLiteralExpression)
  const found = objects.flatMap(object => {
    const value = property(object, 'path')
    if (!value || !ts.isStringLiteralLike(value)) return []
    const route: Route<Table> = {path: value.text, components: [], children: [], guards: []}
    for (const element of object.properties) {
      if (!ts.isPropertyAssignment(element) || !ts.isIdentifier(element.name)) continue
      const key = element.name.text
      if (COMPONENT_KEYS.has(key)) route.components.push(...componentsOf(model, element.initializer, checker))
      if (CHILDREN_KEYS.has(key)) route.children.push(...tablesOf(model, element.initializer, checker))
      if (GUARD_KEYS.has(key)) route.guards.push(...guardsOf(model, key, element.initializer, checker).map(member => ({key, member})))
    }
    return [route]
  })
  return found.some(route => route.components.length || route.children.length || route.guards.length) ? found : undefined
}

function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const element of object.properties) {
    if (ts.isPropertyAssignment(element) && ts.isIdentifier(element.name) && element.name.text === name) return element.initializer
  }
  return undefined
}

/** The declarations an expression names, through imports, lazy imports and arrow functions. */
function declarationsOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): ts.Node[] {
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const body = ts.isBlock(node.body) ? returned(node.body) : node.body
    return body ? declarationsOf(model, body, checker) : []
  }
  if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) return declarationsOf(model, node.expression, checker)
  if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
    const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName
    return ts.isIdentifier(tag) ? declarationsOf(model, tag, checker) : []
  }
  if (ts.isCallExpression(node)) return lazy(model, node)
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    let symbol = checker.getSymbolAtLocation(node)
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
    return symbol?.declarations ?? []
  }
  return []
}

function returned(block: ts.Block): ts.Expression | undefined {
  const statement = block.statements.find(ts.isReturnStatement)
  return statement?.expression
}

/** The own types a route shows: a class, or the module of a Vue or React component. */
function componentsOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): string[] {
  return declarationsOf(model, node, checker).flatMap(declaration => {
    const owner = ts.isClassDeclaration(declaration) || ts.isSourceFile(declaration) ? declaration : topLevel(declaration)
    const id = owner ? model.typeId(owner) : undefined
    return id ? [id] : []
  })
}

/** The route tables a route's children name: inline, by a variable, or by a lazy import of one. */
function tablesOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): Table[] {
  if (ts.isArrayLiteralExpression(node)) return [node]
  return declarationsOf(model, node, checker).flatMap(declaration =>
    ts.isVariableDeclaration(declaration) && declaration.initializer && ts.isArrayLiteralExpression(declaration.initializer)
      ? [declaration.initializer]
      : [],
  )
}

/**
 * The own members a guard key names: a class's method of the key's name (`AuthGuard`'s `canActivate`), a function
 * (`adminGuard`), or the function a factory call is (`roleGuard('admin')`); in a list, or a resolver object's values.
 * A function written inline runs no member of its own and is left out.
 */
function guardsOf(model: Model, key: string, node: ts.Expression, checker: ts.TypeChecker): string[] {
  return listed(node).flatMap(each => {
    const callee = ts.isCallExpression(each) ? each.expression : each
    if (!ts.isIdentifier(callee) && !ts.isPropertyAccessExpression(callee)) return []
    return declarationsOf(model, callee, checker).flatMap(declaration => {
      const method = ts.isClassDeclaration(declaration) ? declaration.members.find(member => memberName(member) === key) : declaration
      const id = method ? model.memberId(method) : undefined
      return id === undefined ? [] : [id]
    })
  })
}

/** The guards a key lists: an array's elements, a resolver object's values, or the one expression. */
function listed(node: ts.Expression): readonly ts.Expression[] {
  if (ts.isArrayLiteralExpression(node)) return node.elements
  if (ts.isObjectLiteralExpression(node)) return node.properties.flatMap(each => (ts.isPropertyAssignment(each) ? [each.initializer] : []))
  return [node]
}
