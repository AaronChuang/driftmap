// Route tables written other than as an array: React Router's `<Routes>` of `<Route path element>`s, nested, and the
// routes an Angular module registers with `RouterModule.forChild(…)` (or `forRoot`), which a lazy `loadChildren` loads.
import ts from 'typescript'
import type {Model} from './model.js'
import type {Route} from './route-paths.js'
import {componentsOf} from './route-targets.js'

/** The `<Route>` elements directly inside `node`. */
function routeChildren(node: ts.Node): (ts.JsxElement | ts.JsxSelfClosingElement)[] {
  if (!ts.isJsxElement(node)) return []
  return node.children.filter(
    (child): child is ts.JsxElement | ts.JsxSelfClosingElement =>
      (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) && tagOf(child) === 'Route',
  )
}

function tagOf(node: ts.JsxElement | ts.JsxSelfClosingElement): string {
  return (ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName).getText()
}

/** An attribute's value: its string, or the expression in its braces; true for one written bare (`index`). */
function attribute(node: ts.JsxElement | ts.JsxSelfClosingElement, name: string): ts.Expression | true | undefined {
  const attributes = ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes
  for (const each of attributes.properties) {
    if (!ts.isJsxAttribute(each) || each.name.getText() !== name) continue
    if (!each.initializer) return true
    return ts.isJsxExpression(each.initializer) ? each.initializer.expression : each.initializer
  }
  return undefined
}

/**
 * The routes of a JSX element holding `<Route>`s (a `<Routes>`, or a `<Route>` nesting others): each one's path (an
 * index route's is its parent's, a layout route without one too), the component its `element` or `Component` shows,
 * and itself as the table of the routes it nests.
 */
export function jsxTableOf(model: Model, node: ts.Node, checker: ts.TypeChecker): Route<ts.Node>[] | undefined {
  const found = routeChildren(node).map(route => {
    const path = attribute(route, 'path')
    const shown = [attribute(route, 'element'), attribute(route, 'Component')].filter(
      (each): each is ts.Expression => each !== undefined && each !== true,
    )
    return {
      path: path !== undefined && path !== true && ts.isStringLiteralLike(path) ? path.text : '',
      components: shown.flatMap(each => componentsOf(model, each, checker)),
      children: routeChildren(route).length ? [route] : [],
      guards: [],
    }
  })
  return found.some(route => route.components.length || route.children.length) ? found : undefined
}

/** The routes an Angular module registers: the argument of each `RouterModule.forChild(…)` or `forRoot(…)` it imports. */
export function routerModuleTables(node: ts.ClassDeclaration): ts.Expression[] {
  const found: ts.Expression[] = []
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression)) {
      const {expression, name} = child.expression
      const [routes] = child.arguments
      if (ts.isIdentifier(expression) && expression.text === 'RouterModule' && (name.text === 'forChild' || name.text === 'forRoot') && routes) {
        found.push(routes)
      }
    }
    ts.forEachChild(child, visit)
  }
  for (const decorator of ts.getDecorators(node) ?? []) visit(decorator)
  return found
}
