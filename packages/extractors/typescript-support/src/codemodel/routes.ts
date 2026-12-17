// The pages a component is shown at, from the program's route tables: arrays of the objects routers take,
// `{path: 'orders', component: OrdersComponent, children: […]}`, in Angular's `Routes`, Vue Router's `routes` and React
// Router's route objects. A component is named directly, by a lazy import (`() => import('./Orders.vue')`,
// `loadComponent: () => import('./orders').then(m => m.OrdersComponent)`) or as JSX (`element: <Orders />`); children
// are a table inline, one named by a variable, or a lazy import of one (`loadChildren`). Each component's type (a
// class, or a module for a Vue or React component) gets its full paths as `data.routes`. Angular's guards and resolvers
// (`canActivate: [AuthGuard]`, `canMatch: [adminGuard]`, `resolve: {user: UserResolver}`) run when a route is navigated
// to, so each is an entry, started by its key and the route's path.
import ts from 'typescript'
import type {Model} from './model.js'
import {guardsOf} from './route-guards.js'
import {jsxTableOf, routerModuleTables} from './route-jsx.js'
import {guardTriggers, pathsOf, type Route} from './route-paths.js'
import {componentsOf, declarationsOf} from './route-targets.js'
import {markTriggers} from './triggers.js'

/** The properties that name the component a route shows. */
const COMPONENT_KEYS = new Set(['component', 'loadComponent', 'element', 'Component', 'lazy'])

/** The properties that name a route's children. */
const CHILDREN_KEYS = new Set(['children', 'loadChildren'])

/** The properties that name what a router runs before showing a route; a class guard's method is named as its key. */
const GUARD_KEYS = new Set(['canActivate', 'canActivateChild', 'canDeactivate', 'canMatch', 'canLoad', 'resolve'])

/** A route table: an array of route objects, or a JSX element holding `<Route>`s. */
type Table = ts.Node

/** Records `data.routes` on each component the program's route tables show. */
export function routes(model: Model): void {
  const tables = new Map<Table, Route<Table>[]>()
  for (const {source, checker} of model.project.sources) {
    if (!model.own.has(source.fileName)) continue
    const visit = (node: ts.Node): void => {
      const found = ts.isArrayLiteralExpression(node) ? tableOf(model, node, checker) : jsxTableOf(model, node, checker)
      if (found) tables.set(node, found)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  for (const [component, paths] of pathsOf(tables)) model.builder.mark(component, {routes: paths})
  for (const [member, triggers] of guardTriggers(tables)) markTriggers(model.builder, member, triggers)
}

/** The routes of an array that is a route table: its objects with a string `path`, one at least showing something. */
function tableOf(model: Model, node: ts.ArrayLiteralExpression, checker: ts.TypeChecker): Route<Table>[] | undefined {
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

/**
 * The route tables a route's children name: inline, by a variable, by a lazy import of one, or by a lazy import of an
 * Angular module whose `RouterModule.forChild(…)` holds them.
 */
function tablesOf(model: Model, node: ts.Expression, checker: ts.TypeChecker): Table[] {
  if (ts.isArrayLiteralExpression(node)) return [node]
  return declarationsOf(model, node, checker).flatMap(declaration => {
    if (ts.isClassDeclaration(declaration)) return routerModuleTables(declaration).flatMap(each => tablesOf(model, each, checker))
    return ts.isVariableDeclaration(declaration) && declaration.initializer && ts.isArrayLiteralExpression(declaration.initializer)
      ? [declaration.initializer]
      : []
  })
}
