// The pages a component is shown at, from the program's route tables: arrays of the objects routers take,
// `{path: 'orders', component: OrdersComponent, children: […]}`, in Angular's `Routes`, Vue Router's `routes` and React
// Router's route objects. A component is named directly, by a lazy import (`() => import('./Orders.vue')`,
// `loadComponent: () => import('./orders').then(m => m.OrdersComponent)`) or as JSX (`element: <Orders />`); children
// are a table inline, one named by a variable, or a lazy import of one (`loadChildren`). Each component's type (a
// class, or a module for a Vue or React component) gets its full paths as `data.routes`.
import ts from 'typescript'
import {lazy} from './lazy-imports.js'
import type {Model} from './model.js'
import {pathsOf, type Route} from './route-paths.js'
import {topLevel} from './syntax.js'

/** The properties that name the component a route shows. */
const COMPONENT_KEYS = new Set(['component', 'loadComponent', 'element', 'Component', 'lazy'])

/** The properties that name a route's children. */
const CHILDREN_KEYS = new Set(['children', 'loadChildren'])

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
}

/** The routes of an array that is a route table: its objects with a string `path`, one at least showing something. */
function tableOf(model: Model, node: Table, checker: ts.TypeChecker): Route<Table>[] | undefined {
  const objects = node.elements.filter(ts.isObjectLiteralExpression)
  const found = objects.flatMap(object => {
    const value = property(object, 'path')
    if (!value || !ts.isStringLiteralLike(value)) return []
    const route: Route<Table> = {path: value.text, components: [], children: []}
    for (const element of object.properties) {
      if (!ts.isPropertyAssignment(element) || !ts.isIdentifier(element.name)) continue
      const key = element.name.text
      if (COMPONENT_KEYS.has(key)) route.components.push(...componentsOf(model, element.initializer, checker))
      if (CHILDREN_KEYS.has(key)) route.children.push(...tablesOf(model, element.initializer, checker))
    }
    return [route]
  })
  return found.some(route => route.components.length || route.children.length) ? found : undefined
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
