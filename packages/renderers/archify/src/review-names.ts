// How 「先看這些」 names an item: its kind, what happened to it, how far it reaches, and what it is.
import {projectLabel, relativeNamespace} from './architecture-scope.js'
import type {QueueItem} from './review-queue.js'
import type {Models} from './view-models.js'
import {t} from './words.js'

export const kindLabels = (): Record<QueueItem['kind'], string> => ({
  route: t('HTTP 路由', 'HTTP route'),
  api: t('公開 API', 'Public API'),
  table: t('資料表', 'Table'),
  cycle: t('新的循環依賴', 'New cycle'),
  dependency: t('新的相依', 'New dependency'),
})

/** What happened to it, in words beside its mark. */
export function statusWords(item: QueueItem): string {
  if (item.status === 'removed') return t('移除', 'removed')
  if (item.status === 'added') return t('新增', 'added')
  return item.kind === 'route' || item.kind === 'api' ? t('簽章改變', 're-signed') : t('修改', 'modified')
}

/** How far it reaches: the entries passing it, or for a cycle how many it joins. */
export function reachWords(item: QueueItem): string {
  if (item.span !== undefined) return t(`${item.span} 個成員`, `${item.span} members`)
  if (item.reach === undefined) return ''
  if (item.kind === 'route') {
    return item.reach > 0
      ? t(`被 ${item.reach} 個入口呼叫`, `${item.reach} entries call it`)
      : t('沒有其他入口呼叫', 'No other entry calls it')
  }
  return item.reach > 0 ? t(`被 ${item.reach} 個入口經過`, `${item.reach} entries pass it`) : t('沒有入口經過', 'No entry passes it')
}

/** A namespace key (`project\nnamespace`) as a reader names it. */
function namespaceName(key: string): string {
  const [project = '', namespace = ''] = key.split('\n')
  return relativeNamespace(project, namespace) || namespace || projectLabel(project)
}

/** What an item is, by name. */
export function nameOf(item: QueueItem, models: Models): string {
  const label = (id: string) => models.labelOf.get(id) ?? id
  if (item.kind === 'table') return models.database.tables.get(item.subject)?.label ?? item.subject
  if (item.kind === 'dependency') {
    const [from = '', to = ''] = item.subject.split('\t')
    return `${namespaceName(from)} → ${namespaceName(to)}`
  }
  if (item.kind === 'cycle') return item.subject.includes('\n') ? namespaceName(item.subject) : label(item.subject)
  if (item.owner === undefined) return label(item.subject)
  // A type is named with where it is: two of one name (a TypeScript interface in two projects) tell apart.
  const place = models.structure.types.get(item.owner)
  const where = place ? `（${namespaceName(`${place.project}\n${place.namespace}`)}）` : ''
  return item.owner === item.subject ? `${label(item.subject)}${where}` : `${label(item.owner)}.${label(item.subject)}`
}
