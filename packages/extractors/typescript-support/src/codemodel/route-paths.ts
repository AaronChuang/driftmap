// The full paths a router shows each component at, from its route tables: a child's path is its parent's and its own
// joined, unless it starts with `/` (Vue Router's absolute child), and a table no other names is mounted at the root.

/** One route of a table: its own path, the components it shows, and the tables of its children. */
export interface Route<Table> {
  path: string
  components: string[]
  children: Table[]
}

/** `child` under `parent`: `orders` under `/admin` is `/admin/orders`; an absolute child stays as it is. */
export function joinPath(parent: string, child: string): string {
  const joined = child.startsWith('/') ? child : `${parent}/${child}`
  const cleaned = joined.replaceAll(/\/{2,}/gu, '/').replace(/(?<=.)\/$/u, '')
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`
}

/** The paths each component is shown at, by its ID, sorted, from `tables` (each table's routes, by the table). */
export function pathsOf<Table>(tables: ReadonlyMap<Table, readonly Route<Table>[]>): Map<string, string[]> {
  // A table another names is mounted under it; one only naming itself is still a root.
  const named = new Set([...tables].flatMap(([table, routes]) => routes.flatMap(route => route.children.filter(child => child !== table))))
  const found = new Map<string, Set<string>>()
  const walk = (table: Table, prefix: string, seen: ReadonlySet<Table>) => {
    for (const route of tables.get(table) ?? []) {
      const path = joinPath(prefix, route.path)
      for (const component of route.components) {
        const paths = found.get(component) ?? new Set<string>()
        paths.add(path)
        found.set(component, paths)
      }
      for (const child of route.children) if (!seen.has(child)) walk(child, path, new Set([...seen, child]))
    }
  }
  for (const table of tables.keys()) if (!named.has(table)) walk(table, '', new Set([table]))
  return new Map([...found].map(([component, paths]) => [component, [...paths].toSorted()]))
}
