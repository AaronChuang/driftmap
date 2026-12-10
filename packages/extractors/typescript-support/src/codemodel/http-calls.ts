// The HTTP requests a call sends: Angular's `HttpClient`, `fetch` and axios.
import ts from 'typescript'
import {fetchMethod} from './decorators.js'
import {propertyValue} from './expressions.js'
import {AXIOS, HTTP_CLIENT} from './frameworks.js'
import {baseUrlOf, isAxios, isHttpClient} from './http.js'
import type {Model} from './model.js'
import {declarationOf} from './syntax.js'

/** A request a call sends: its method, the expression of its address, the library, and the address it leads with. */
export interface Sent {
  method: string | null
  address: ts.Expression | undefined
  assembly: string
  base: string
}

/** The request a call sends, if it sends one. */
export function httpRequest(model: Model, checker: ts.TypeChecker, node: ts.CallExpression): Sent | undefined {
  return httpClient(checker, node) ?? fetched(model, checker, node) ?? axios(model, checker, node)
}

/** An Angular `HttpClient` request: `http.get(url)`, `http.request('POST', url)`. */
function httpClient(checker: ts.TypeChecker, node: ts.CallExpression): Sent | undefined {
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || !(callee.name.text in HTTP_CLIENT) || !isHttpClient(checker, callee.expression)) {
    return undefined
  }
  const named = HTTP_CLIENT[callee.name.text] ?? null
  const [first] = node.arguments
  const method = named ?? (first && ts.isStringLiteralLike(first) ? first.text.toUpperCase() : null)
  return {method, address: node.arguments[named === null ? 1 : 0], assembly: '@angular/common/http', base: ''}
}

/** A `fetch` that isn't an own function. */
function fetched(model: Model, checker: ts.TypeChecker, node: ts.CallExpression): Sent | undefined {
  const callee = node.expression
  if (!ts.isIdentifier(callee) || callee.text !== 'fetch' || model.memberOf(declarationOf(checker, callee))) return undefined
  return {method: fetchMethod(node.arguments[1]), address: node.arguments[0], assembly: 'fetch', base: ''}
}

/**
 * An axios request: `axios.get(url)`, `api.post(url, body)` on an instance `axios.create({baseURL})` made, whose base
 * address leads the request's; `axios(config)` and `request(config)` name theirs in the config.
 */
function axios(model: Model, checker: ts.TypeChecker, node: ts.CallExpression): Sent | undefined {
  const callee = node.expression
  if (ts.isPropertyAccessExpression(callee) && callee.name.text in AXIOS && isAxios(checker, callee.expression)) {
    const named = AXIOS[callee.name.text] ?? null
    const base = baseUrl(model, checker, callee.expression)
    const config = named === null ? node.arguments[0] : undefined
    if (config && ts.isObjectLiteralExpression(config)) {
      return {method: fetchMethod(config), address: propertyValue(config, 'url'), assembly: 'axios', base}
    }
    return {method: named, address: node.arguments[0], assembly: 'axios', base}
  }
  if (!ts.isIdentifier(callee) || !isAxios(checker, callee)) return undefined
  const base = baseUrl(model, checker, callee)
  const [first, second] = node.arguments
  if (first && ts.isObjectLiteralExpression(first)) {
    return {method: fetchMethod(first), address: propertyValue(first, 'url'), assembly: 'axios', base}
  }
  return {method: second && ts.isObjectLiteralExpression(second) ? fetchMethod(second) : 'GET', address: first, assembly: 'axios', base}
}

/** The base address of an axios instance `axios.create({baseURL})` made. */
function baseUrl(model: Model, checker: ts.TypeChecker, node: ts.Expression): string {
  const base = baseUrlOf(checker, node)
  return base ? model.text(base, checker).replace(/\/$/u, '') : ''
}
