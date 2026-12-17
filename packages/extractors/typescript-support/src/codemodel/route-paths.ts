// The full paths a router shows each component at, from its route tables: a child's path is its parent's and its own
// joined, unless it starts with `/` (Vue Router's absolute child), and a table no other names is mounted at the root.

/** One route of a table: its own path, the components it shows, the tables of its children, and its guards. */
export interface Route<Table> {
  path: string
  components: string[]
  children: Table[]
  /** The members a router runs before showing it (Angular's `canActivate`, `resolve`, …), each with its key. */
  guards: {key: string; member: string}[]
}

/** `child` under `parent`: `orders` under `/admin` is `/admin/orders`; an absolute child stays as it is. */
export function joinPath(parent: string, child: string): string {
  const joined = child.startsWith('/') ? child : `${parent}/${child}`
  const cleaned = joined.replaceAll(/\/{2,}/gu, '/').replace(/(?<=.)\/$/u, '')
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`
}

/** Visits every route of `tables` with its full path, from the tables no other names. */
function eachRoute<Table>(tables: ReadonlyMap<Table, readonly Route<Table>[]>, visit: (route: Route<Table>, path: string) => void): void {
  // A table another names is mounted under it; one only naming itself is still a root.
  const named = new Set([...tables].flatMap(([table, routes]) => routes.flatMap(route => route.children.filter(child => child !== table))))
  const walk = (table: Table, prefix: string, seen: ReadonlySet<Table>) => {
    for (const route of tables.get(table) ?? []) {
      const path = joinPath(prefix, route.path)
      visit(route, path)
      for (const child of route.children) if (!seen.has(child)) walk(child, path, new Set([...seen, child]))
    }
  }
  for (const table of tables.keys()) if (!named.has(table)) walk(table, '', new Set([table]))
}

/** Adds `value` to the set under `key`. */
function add(found: Map<string, Set<string>>, key: string, value: string): void {
  found.set(key, new Set([...(found.get(key) ?? []), value]))
}

const sorted = (found: Map<string, Set<string>>) => new Map([...found].map(([key, values]) => [key, [...values].toSorted()]))

/** The paths each component is shown at, by its ID, sorted, from `tables` (each table's routes, by the table). */
export function pathsOf<Table>(tables: ReadonlyMap<Table, readonly Route<Table>[]>): Map<string, string[]> {
  const found = new Map<string, Set<string>>()
  eachRoute(tables, (route, path) => {
    for (const component of route.components) add(found, component, path)
  })
  return sorted(found)
}

/** What starts each guard, by its member's ID, sorted: its key and the route's full path, `canActivate /admin`. */
export function guardTriggers<Table>(tables: ReadonlyMap<Table, readonly Route<Table>[]>): Map<string, string[]> {
  const found = new Map<string, Set<string>>()
  eachRoute(tables, (route, path) => {
    for (const {key, member} of route.guards) add(found, member, `${key} ${path}`)
  })
  return sorted(found)
}
