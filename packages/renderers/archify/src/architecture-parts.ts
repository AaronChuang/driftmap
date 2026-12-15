// The pieces of an architecture diagram: the boxes that stand for the rest, each box's band and sublabel, and the lines.
import type {Band} from './architecture-layout.js'
import type {ArchitectureDiagram} from './architecture.js'
import type {Component, Scope} from './architecture-model.js'
import {emphasized, total, type Pair} from './architecture-pairs.js'
import {isInner, projectLabel} from './architecture-scope.js'
import {bracketed, nounCount, t} from './words.js'

export const restKey = 'rest'
export const elsewhereKey = 'elsewhere'

export const elsewhereComponent = (count: number): Component => ({
  key: elsewhereKey,
  type: 'external',
  label: t(`其他 ${count} 處`, `${count} elsewhere`),
  inner: false,
  changed: false,
  size: 0,
})

/** What the inner components of each scope are, in words. */
const levelWords: Record<Scope['level'], readonly [string, string]> = {
  projects: ['專案', 'projects'],
  project: ['命名空間', 'namespaces'],
  namespace: ['型別', 'types'],
}

export function restComponent(scope: Scope, rest: readonly Component[]): Component {
  const [chinese, english] = levelWords[scope.level]
  return {
    key: restKey,
    type: rest[0]?.type ?? 'backend',
    label: t(`其他 ${rest.length} 個${chinese}`, `${rest.length} other ${english}`),
    inner: true,
    changed: rest.some(each => each.changed),
    size: rest.reduce((sum, each) => sum + each.size, 0),
  }
}

/** An outer component stands above the inner ones when it mostly calls into them, else below; stores at the bottom. */
export function bandOf(scope: Scope, key: string, connections: readonly Pair[]): Band {
  if (isInner(scope, key)) return 'inner'
  if (key === 'database' || key.startsWith('external:') || key.startsWith('infra:') || key === elsewhereKey) return 'store'
  const calling = connections.filter(each => each.from === key).reduce((sum, each) => sum + total(each), 0)
  const called = connections.filter(each => each.to === key).reduce((sum, each) => sum + total(each), 0)
  return calling > called ? 'above' : 'below'
}

export function scopeTitle(scope: Scope): string {
  if (scope.level === 'projects') return scope.service ?? t('專案', 'Projects')
  if (scope.level === 'project') return projectLabel(scope.project)
  return scope.namespace
}

/** A component's sublabel: its own, or how many types an inner project or namespace holds. */
export function sublabelOf(component: Component): {sublabel?: string} {
  if (component.sublabel) return {sublabel: component.sublabel}
  if (component.inner && component.size && !component.key.startsWith('type:')) {
    return {sublabel: t(`${component.size} 個型別`, nounCount(component.size, 'type', 'types'))}
  }
  return {}
}

/** How many of `lines` end at each component without being drawn. */
export function hiddenEnds(lines: readonly Pair[], drawn: ReadonlySet<Pair>): Map<string, number> {
  const hidden = new Map<string, number>()
  for (const line of lines) {
    if (drawn.has(line)) continue
    for (const end of [line.from, line.to]) hidden.set(end, (hidden.get(end) ?? 0) + 1)
  }
  return hidden
}

/** A sublabel that also says how many of the component's lines are left out. */
export function withHidden({sublabel}: {sublabel?: string}, hidden: number): {sublabel?: string} {
  if (!hidden) return sublabel ? {sublabel} : {}
  const count = t(`另 ${hidden} 條線未畫`, `${hidden} more lines`)
  return {sublabel: sublabel ? `${sublabel} · ${count}` : count}
}

/** A pair's line: how many calls it carries, how many were added and removed, and how it is drawn. */
export function connectionOf(pair: Pair, comparing: boolean, id: (key: string) => string): ArchitectureDiagram['connections'][number] {
  const count = total(pair)
  const added = pair.statuses.get('added') ?? 0
  const removed = pair.statuses.get('removed') ?? 0
  const delta = [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ')
  const counted = comparing && (added || removed) ? `${count}${bracketed(delta)}` : String(count)
  const change = comparing ? lineChange(pair, count, added, removed) : undefined
  return {
    from: id(pair.from),
    to: id(pair.to),
    label: lineLabel(pair, count, counted),
    ...variantOf(pair),
    ...(change ? {change} : {}),
  }
}

/** How a deployment's protocols read on a line. */
const protocolNames: Record<string, string> = {
  grpc: 'gRPC',
  http: 'HTTP',
  websocket: 'WebSocket',
  postgresql: 'PostgreSQL',
  redis: 'Redis',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  amqp: 'AMQP',
  kafka: 'Kafka',
  nats: 'NATS',
  tcp: 'TCP',
}

/**
 * A line's label: how many calls it carries, after the protocols it goes by (a request across languages `HTTP`, a
 * deployment's connection its own); a connection that only waits for the other service says so.
 */
function lineLabel(pair: Pair, count: number, counted: string): string {
  const protocols = [...pair.protocols].map(protocol => protocolNames[protocol] ?? protocol)
  const names = [...new Set(pair.http ? ['HTTP', ...protocols] : protocols)].join(' · ')
  if (!count) return names || t('啟動依賴', 'Starts after')
  return names ? `${names} · ${counted}` : counted
}

function lineChange(pair: Pair, count: number, added: number, removed: number): string | undefined {
  if (!count) return pair.wired === 'unchanged' ? undefined : pair.wired
  if (added === count) return 'added'
  if (removed === count) return 'removed'
  return added || removed ? 'modified' : undefined
}

function variantOf(pair: Pair): {variant?: string} {
  if (emphasized(pair)) return {variant: 'emphasis'}
  return pair.to.startsWith('external:') ? {variant: 'dashed'} : {}
}
