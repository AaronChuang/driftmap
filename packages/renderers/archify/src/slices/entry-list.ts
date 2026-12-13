// The entries column's list and what the columns tie together, apart from how they are drawn.
import {entryDetail, entryKind, onlyShared} from './labels.js'
import {entrySlice, type Effects, type Flow, type Graph, type Node, type Slice} from './slice.js'
import {t} from '../words.js'

/** One row of the entries column. */
export interface ListItem {
  key: string
  kind: string
  label: string
  /** What starts a UI entry, as its tooltip. */
  detail?: string | undefined
  /** The changes the item covers, when there are any. */
  count: number | undefined
  /** A computed slice (an affected entry, shared or unreached changes); else `entry`, whose whole flow is built on demand. */
  slice?: Slice
  entry?: string
}

/** What the entries column lists from. */
export interface ListSources {
  graph: Graph
  /** Whether the view compares two revisions and lists only the affected entries. */
  affected: boolean
  all: readonly Slice[]
  entries: readonly Node[]
  /** The changes each affected entry reaches. */
  affectedCount: ReadonlyMap<string, number>
  query: string
}

/**
 * The entries column: in a comparison, the affected entries, the shared changes and the unreached ones, else every
 * entry; filtered by the search, which also finds the entries listed only under the shared changes.
 */
export function listItems({graph, affected, all, entries, affectedCount, query}: ListSources): ListItem[] {
  const listed = affected ? all.map(item => sliceItem(graph, item)) : entries.map(entry => entryItem(entry, affectedCount.get(entry.id)))
  const words = query.trim().toLowerCase()
  if (!words) return listed
  const hidden = affected ? sharedOnly(graph, all, listed) : []
  return [...listed, ...hidden].filter(item => `${item.label} ${item.detail ?? ''}`.toLowerCase().includes(words))
}

function entryItem(entry: Node, count: number | undefined): ListItem {
  return {key: entry.id, kind: entryKind(entry), label: entry.name, detail: entryDetail(entry), count, entry: entry.id}
}

function sliceItem(graph: Graph, item: Slice): ListItem {
  const entry = item.entry ? graph.nodes.get(item.entry) : undefined
  return {
    key: item.entry ?? item.kind,
    kind: sliceKind(item, entry),
    label: sliceLabel(item, entry),
    detail: entryDetail(entry),
    count: item.changed.size + item.data.length,
    slice: item,
  }
}

function sliceKind(item: Slice, entry: Node | undefined): string {
  if (entry) return entryKind(entry)
  return item.kind === 'shared' ? t('共用', 'Shared') : t('其他', 'Other')
}

function sliceLabel(item: Slice, entry: Node | undefined): string {
  if (entry) return entry.name
  if (item.kind !== 'shared') return t('未連到入口的變更', 'Changes no entry reaches')
  const count = item.reachers?.length ?? item.entries
  return t(`共用變更（${count} 個入口會走到）`, `Shared changes (${count} entries reach them)`)
}

/** The entries that reach the shared changes and are not listed on their own. */
function sharedOnly(graph: Graph, all: readonly Slice[], listed: readonly ListItem[]): ListItem[] {
  const own = new Set(listed.flatMap(each => listedEntry(each)))
  return (all.find(each => each.kind === 'shared')?.reachers ?? [])
    .filter(id => !own.has(id))
    .flatMap(id => {
      const entry = graph.nodes.get(id)
      return entry ? [{...entryItem(entry, undefined), detail: onlyShared()}] : []
    })
}

function listedEntry(each: ListItem): string[] {
  const id = each.entry ?? each.slice?.entry
  return id ? [id] : []
}

/** The slice a list item shows: its own, or its entry's whole flow. */
export function sliceOf(item: ListItem | undefined, graph: Graph, changed: Set<string>): Slice | undefined {
  if (item?.slice) return item.slice
  return item?.entry ? entrySlice(graph, item.entry, changed) : undefined
}

/** What each shown item connects to, so selecting one lights up its partners in the other columns. */
export function linksOf(flows: readonly Flow[], written: Effects): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  const tie = (a: string, b: string) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = map.get(from) ?? new Set<string>()
      set.add(to)
      map.set(from, set)
    }
  }
  for (const flow of flows) {
    tie(flow.id, flow.in)
    tie(flow.id, flow.target)
    if (flow.source) tie(flow.id, flow.source)
  }
  for (const table of written.tables) {
    for (const column of table.columns) for (const by of column.by) tie(column.id, by)
    for (const operation of table.operations) tie(table.table, operation.by)
  }
  for (const statement of written.statements) tie(statement.id, statement.by)
  for (const external of written.externals) for (const by of external.by) tie(external.id, by)
  return map
}

/** What the view says when it has nothing to draw; `outside` when the scope leaves out everything it has. */
export function emptyText(comparing: boolean, changes: number, outside = false): string {
  if (outside) {
    return comparing
      ? t('這個範圍裡沒有受這次變更影響的入口。', 'No entry in this scope is affected by these changes.')
      : t('這個範圍裡沒有入口。', 'This scope holds no entries.')
  }
  if (!comparing) {
    return t(
      '找不到入口：沒有 Controller action、背景服務或畫面事件。',
      'No entries found: no controller actions, background services or UI events.',
    )
  }
  if (changes) return t('這次的變更沒有落在任何流程上。', 'No flow passes through these changes.')
  return t(
    '這兩個版本的 .NET 程式模型沒有差異：這次的修改可能只在前端、設定檔或註解。',
    "The two revisions' .NET code models are the same: the change may be only in the front end, configuration or comments.",
  )
}
