// What an architecture diagram's lines count: every call, request, statement, entity write and outside contact.
import type {Row} from './model.js'
import {t} from './words.js'

export interface Link {
  from: string
  to: string
  kind: 'calls' | 'requests' | 'database' | 'external'
  status: string
}

/** Every call, request, statement, entity write and outside contact. A contact a request stands for is that request. */
export function linksOf(byId: ReadonlyMap<string, Row>, relationships: readonly Row[]): Link[] {
  const requested = new Set<string>()
  for (const row of relationships) if (row.kind === 'requests' && typeof row.data.external === 'string') requested.add(row.data.external)
  const links: Link[] = []
  for (const row of relationships) {
    const {from, to} = row
    if (!from || !to) continue
    if (row.kind === 'calls' || row.kind === 'requests') links.push({from, to, kind: row.kind, status: row.status})
    else if (row.kind === 'runs' || row.kind === 'persists') links.push({from, to: 'database', kind: 'database', status: row.status})
    else if (row.kind === 'contacts' && !requested.has(to)) {
      links.push({from, to: `external:${externalName(byId.get(to))}`, kind: 'external', status: row.status})
    }
  }
  return links
}

/** An outside service by its package, or as outside HTTP. */
function externalName(external: Row | undefined): string {
  return external?.data.category === 'package' && typeof external.data.assembly === 'string'
    ? external.data.assembly
    : t('外部 HTTP', 'Outside HTTP')
}
