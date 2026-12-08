import {useEffect, useMemo, useState, type CSSProperties} from 'react'
import {useFrameSizing, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {lineDiff} from './diff.js'
import {
  buildGraph,
  changedMembers,
  dataGroups,
  declarationText,
  effects,
  entriesOf,
  entrySlice,
  flowTree,
  slices,
  type Graph,
  type Item,
  type Node,
  type Row,
  type Slice,
} from './slice.js'

/** Changed data members by the type that declares them, for the unreached slice. */
function byType(graph: Graph, ids: readonly string[]) {
  const groups = new Map<string, {label: string; members: Node[]}>()
  for (const id of ids) {
    const node = graph.nodes.get(id)
    if (!node) continue
    const type = (graph.incoming.get(id) ?? []).find(edge => edge.kind === 'contains')?.from ?? ''
    const group = groups.get(type) ?? {label: graph.nodes.get(type)?.label ?? '其他', members: []}
    group.members.push(node)
    groups.set(type, group)
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
}

type Style = CSSProperties & Record<`--${string}`, string | number>

interface Presented {
  id: string
  status: string
  before?: {id: string; kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
  after?: {id: string; kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
}

/** Model rows as slice rows: each item's After version, else its Before one, its ends as presented row IDs. */
function rowsOf(rows: readonly Presented[], ends: {before: ReadonlyMap<string, string>; after: ReadonlyMap<string, string>}): Row[] {
  const result: Row[] = []
  for (const row of rows) {
    const side = row.after ? 'after' : 'before'
    const source = row.after ?? row.before
    if (!source) continue
    const item: Item = {
      id: row.id,
      kind: source.kind,
      label: source.label ?? '',
      data: source.data && typeof source.data === 'object' ? (source.data as Record<string, unknown>) : {},
    }
    if (row.after && row.before?.data && typeof row.before.data === 'object') item.previous = row.before.data as Record<string, unknown>
    if (source.evidence !== undefined) item.evidence = source.evidence
    if (row.after && row.before?.evidence !== undefined) item.previousEvidence = row.before.evidence
    if (source.from !== undefined) item.from = ends[side].get(source.from) ?? source.from
    if (source.to !== undefined) item.to = ends[side].get(source.to) ?? source.to
    result.push({id: row.id, status: row.status, item})
  }
  return result
}

const changeOf = (status: string) => (status === 'unchanged' ? undefined : status)

const categoryWords: Record<string, string> = {http: 'HTTP', mail: '郵件', package: '套件'}

const statusWords: Record<string, string> = {added: '新增', removed: '移除', modified: '修改'}

function Badge({status}: {status: string}) {
  const word = statusWords[status]
  return word ? (
    <span className="fs-badge" data-change-hue={status}>
      {word}
    </span>
  ) : null
}

export function FeatureSliceView(props: RendererProps<typeof accepts>) {
  const {model, comparing, selectedId, viewport} = props
  const sizing = useFrameSizing()
  // Each column scrolls on its own, so the view has a fixed height: the frame's, or the window's when the host sizes
  // the frame to its content.
  const height = sizing === 'content' ? (viewport ? `${viewport.height}px` : '80vh') : '100vh'
  const graph: Graph = useMemo(
    () =>
      buildGraph(
        rowsOf(model.entities as unknown as Presented[], model.entityRow),
        rowsOf(model.relationships as unknown as Presented[], model.entityRow),
      ),
    [model],
  )
  const changed = useMemo(() => (comparing ? changedMembers(graph) : new Set<string>()), [graph, comparing])
  // A comparison without changes has no slices; every entry with nothing changed would only be noise.
  const all = useMemo(() => (comparing && !changed.size ? [] : slices(graph, changed)), [graph, changed, comparing])
  const entries = useMemo(() => entriesOf(graph), [graph])
  // In a comparison, the list is the affected entries or, to follow any flow, every entry.
  const [scope, setScope] = useState<'affected' | 'all'>('affected')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const affectedCount = useMemo(
    () => new Map(all.flatMap(item => (item.entry ? [[item.entry, item.changed.size + item.data.length] as const] : []))),
    [all],
  )
  const items: ListItem[] = useMemo(() => {
    const listed: ListItem[] =
      comparing && scope === 'affected'
        ? all.map(item => {
            const entry = item.entry ? graph.nodes.get(item.entry) : undefined
            return {
              key: item.entry ?? item.kind,
              kind: entry ? entryKind(entry) : item.kind === 'shared' ? '共用' : '其他',
              label: entry
                ? entry.name
                : item.kind === 'shared'
                  ? `共用變更（${item.reachers?.length ?? item.entries} 個入口會走到）`
                  : '未連到入口的變更',
              detail: entryDetail(entry),
              count: item.changed.size + item.data.length,
              slice: item,
            }
          })
        : entries.map(entry => ({
            key: entry.id,
            kind: entryKind(entry),
            label: entry.name,
            detail: entryDetail(entry),
            count: affectedCount.get(entry.id),
            entry: entry.id,
          }))
    const words = query.trim().toLowerCase()
    if (!words) return listed
    // A search also finds the entries listed only under the shared changes.
    const own = new Set(listed.flatMap(each => (each.entry ? [each.entry] : each.slice?.entry ? [each.slice.entry] : [])))
    const hidden =
      comparing && scope === 'affected'
        ? (all.find(each => each.kind === 'shared')?.reachers ?? [])
            .filter(id => !own.has(id))
            .flatMap(id => {
              const entry = graph.nodes.get(id)
              return entry
                ? [{key: id, kind: entryKind(entry), label: entry.name, detail: '只走到共用變更', count: undefined, entry: id}]
                : []
            })
        : []
    return [...listed, ...hidden].filter(item => `${item.label} ${item.detail ?? ''}`.toLowerCase().includes(words))
  }, [comparing, scope, all, entries, affectedCount, graph, query])
  const item = items.find(each => each.key === chosen) ?? items[0]
  const slice = useMemo(
    () => (item ? (item.slice ?? (item.entry ? entrySlice(graph, item.entry, changed) : undefined)) : undefined),
    [item, graph, changed],
  )
  const steps = useMemo(() => (slice ? flowTree(graph, slice) : []), [graph, slice])
  const groups = useMemo(() => (slice ? dataGroups(graph, slice) : []), [graph, slice])
  const flows = useMemo(() => groups.flatMap(group => group.lines.map(line => line.flow)), [groups])
  const written = useMemo(() => (slice ? effects(graph, slice) : {tables: [], statements: [], externals: []}), [graph, slice])

  // What each shown item connects to, so selecting one lights up its partners in the other columns.
  const links = useMemo(() => {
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
    for (const external of written.externals) tie(external.id, external.by)
    return map
  }, [flows, written])
  const lit = (id: string) => selectedId !== null && (id === selectedId || (links.get(selectedId)?.has(id) ?? false))

  const name = (id: string | null) => (id ? (graph.nodes.get(id)?.name ?? id) : '')
  const selected = selectedId ? graph.nodes.get(selectedId) : undefined

  const empty = comparing
    ? changed.size
      ? '這次的變更沒有落在任何流程上。'
      : '這兩個版本的 .NET 程式模型沒有差異：這次的修改可能只在前端、設定檔或註解。'
    : '找不到入口：沒有 Controller action、背景服務或畫面事件。'
  if (!entries.length && !all.length) {
    return (
      <div className="fs-empty" data-projections-content="">
        {empty}
      </div>
    )
  }

  return (
    <div className="fs-view" style={{height}}>
      <nav className="fs-entries" aria-label="入口">
        <div className="fs-heading">
          {comparing ? (
            <div className="fs-scope" role="group" aria-label="列出哪些入口">
              <button type="button" aria-pressed={scope === 'affected'} onClick={() => setScope('affected')}>
                受影響（{all.filter(each => each.kind === 'entry').length}）
              </button>
              <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
                全部（{entries.length}）
              </button>
            </div>
          ) : (
            <p>入口（{entries.length}）</p>
          )}
          <input
            className="fs-search"
            type="search"
            placeholder="搜尋入口"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
        {items.length ? (
          <ul>
            {items.map(each => (
              <li key={each.key}>
                <button
                  type="button"
                  className="fs-entry"
                  aria-pressed={each === item}
                  title={each.detail}
                  onClick={() => {
                    setChosen(each.key)
                    // The code panel shows the selection of the slice it was made in.
                    props.onSelect(null)
                  }}
                >
                  <span className="fs-entry-kind">{each.kind}</span>
                  <span className="fs-entry-name">
                    {each.label}
                    {each.detail === '只走到共用變更' ? <span className="fs-entry-note">只走到共用變更</span> : null}
                  </span>
                  {comparing && each.count ? <span className="fs-entry-count">{each.count}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fs-none">{query ? '沒有符合的入口。' : empty}</p>
        )}
      </nav>

      {slice ? (
        <div className="fs-columns" data-projections-content="">
          <section className="fs-column" aria-label="流程">
            <p className="fs-heading">流程</p>
            {slice.reachers?.length ? (
              <details className="fs-reachers">
                <summary>{slice.reachers.length} 個入口會走到這些變更</summary>
                <ul>
                  {slice.reachers.map(id => (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => {
                          setScope('all')
                          setQuery('')
                          setChosen(id)
                          props.onSelect(null)
                        }}
                      >
                        <span className="fs-entry-kind">{graph.nodes.get(id) ? entryKind(graph.nodes.get(id) as Node) : ''}</span>
                        {name(id)}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <ol className="fs-flow">
              {steps.map(step => {
                const node = graph.nodes.get(step.id)
                if (!node) return null
                const style: Style = {'--fs-depth': step.depth}
                return (
                  <li
                    key={step.key}
                    className="fs-step"
                    style={style}
                    data-entity-id={step.id}
                    data-change={changeOf(node.status)}
                    data-touched={slice.changed.has(step.id) ? '' : undefined}
                    data-lit={lit(step.id) ? '' : undefined}
                  >
                    {step.via === 'dispatches' ? (
                      <span className="fs-via">實作</span>
                    ) : step.via === 'requests' ? (
                      <span className="fs-via">HTTP</span>
                    ) : step.via === 'reads' ? (
                      <span className="fs-via">讀取</span>
                    ) : null}
                    <span className="fs-name" title={typeof node.data.signature === 'string' ? node.data.signature : node.name}>
                      {node.name}
                    </span>
                    {step.count > 1 ? <span className="fs-count">×{step.count}</span> : null}
                    {step.repeat ? <span className="fs-repeat">（同上）</span> : null}
                    <Badge status={node.status} />
                    {step.via !== 'root' && step.edgeStatus !== 'unchanged' && node.status === 'unchanged' ? (
                      <span className="fs-badge" data-change-hue={step.edgeStatus}>
                        {step.edgeStatus === 'added' ? '新呼叫' : '移除的呼叫'}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ol>
            {slice.data.length ? (
              <div className="fs-unused">
                <p className="fs-heading">只改了資料成員</p>
                <p className="fs-none">這些欄位、屬性沒有被任何入口流程上的方法用到，例如只由設定檔或序列化填值。</p>
                {byType(graph, slice.data).map(group => (
                  <p key={group.label} className="fs-data-group">
                    <span className="fs-name">{group.label}</span>
                    {group.members.map(member => (
                      <span key={member.id} className="fs-badge" data-entity-id={member.id} data-change-hue={changeOf(member.status)}>
                        {member.label}
                      </span>
                    ))}
                  </p>
                ))}
              </div>
            ) : null}
          </section>

          <section className="fs-column" aria-label="資料對應">
            <p className="fs-heading">資料對應</p>
            {groups.length ? (
              groups.map(group => (
                <div
                  key={group.type ?? 'other'}
                  className="fs-table"
                  data-entity-id={group.type ?? undefined}
                  data-lit={group.type && lit(group.type) ? '' : undefined}
                >
                  <p className="fs-table-name">
                    {group.label}
                    {group.tables.length ? <span className="fs-where-inline">→ 表 {group.tables.join('、')}</span> : null}
                  </p>
                  <ul className="fs-list">
                    {group.lines.map(({flow, member}) => (
                      <li
                        key={flow.id}
                        className="fs-assign"
                        data-entity-id={flow.id}
                        data-change={changeOf(flow.status)}
                        data-lit={lit(flow.id) ? '' : undefined}
                      >
                        <span className="fs-name">{member}</span>
                        <span className="fs-name">
                          {flow.kind === 'assigns' ? `← ${name(flow.source)}` : `= ${shortValue(flow.value)}`}
                        </span>
                        <span className="fs-where-inline" title={name(flow.in)}>
                          （{graph.nodes.get(flow.in)?.label ?? name(flow.in)}）
                        </span>
                        <Badge status={flow.status} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <p className="fs-none">這條流程沒有成員之間的賦值。</p>
            )}
          </section>

          <section className="fs-column" aria-label="資料庫與外部服務">
            <p className="fs-heading">資料庫與外部服務</p>
            {written.tables.map(table => (
              <div
                key={table.table}
                className="fs-table"
                data-entity-id={table.table}
                data-change={changeOf(table.status)}
                data-lit={lit(table.table) ? '' : undefined}
              >
                <p className="fs-table-name">
                  {table.label}
                  <Badge status={table.status} />
                </p>
                {table.operations.length ? (
                  <p className="fs-operations">
                    {table.operations.map(operation => (
                      <span
                        key={`${operation.name}-${operation.by}`}
                        className="fs-operation"
                        data-change-hue={changeOf(operation.status)}
                        title={`在 ${name(operation.by)}`}
                      >
                        {operation.name}
                      </span>
                    ))}
                  </p>
                ) : null}
                <ul className="fs-list">
                  {table.columns.map(column => (
                    <li
                      key={column.id}
                      className="fs-column-item"
                      data-entity-id={column.id}
                      data-change={changeOf(column.status)}
                      data-lit={lit(column.id) ? '' : undefined}
                    >
                      <span className="fs-name" title={`寫入者：${column.by.map(name).join('、')}`}>
                        {column.label}
                      </span>
                      <Badge status={column.status} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {written.statements.length ? (
              <div className="fs-table">
                <p className="fs-table-name">原生 SQL</p>
                <ul className="fs-list">
                  {written.statements.map(statement => (
                    <li
                      key={statement.id}
                      className="fs-column-item"
                      data-entity-id={statement.id}
                      data-change={changeOf(statement.status)}
                      data-lit={lit(statement.id) ? '' : undefined}
                    >
                      <span className="fs-name" title={statement.label}>
                        {statement.tables.length ? statement.tables.join('、') : '（表名未知）'}
                      </span>
                      {statement.candidate ? <span className="fs-via">其中之一</span> : null}
                      <Badge status={statement.status} />
                      <span className="fs-where">在 {name(statement.by)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {written.externals.length ? (
              <div className="fs-table">
                <p className="fs-table-name">外部呼叫</p>
                <ul className="fs-list">
                  {written.externals.map(external => (
                    <li
                      key={`${external.id}-${external.by}`}
                      className="fs-column-item"
                      data-entity-id={external.id}
                      data-change={changeOf(external.status)}
                      data-lit={lit(external.id) ? '' : undefined}
                    >
                      <span className="fs-entry-kind">{categoryWords[external.category] ?? external.category}</span>
                      <span className="fs-name" title={external.label}>
                        {external.label}
                      </span>
                      <Badge status={external.status} />
                      <span className="fs-where">在 {name(external.by)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!written.tables.length && !written.statements.length && !written.externals.length ? (
              <p className="fs-none">這條流程沒有寫入資料庫，也沒有呼叫外部服務。</p>
            ) : null}
          </section>
          {selected ? <SourcePanel node={selected} requestSource={props.requestSource} /> : null}
        </div>
      ) : (
        <div className="fs-empty" data-projections-content="">
          {empty}
        </div>
      )}
    </div>
  )
}

interface ListItem {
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

const entryKinds: Record<string, string> = {http: 'HTTP', background: '背景', ui: '畫面'}
const entryKind = (entry: Node) => entryKinds[String(entry.data.entry)] ?? String(entry.data.entry)

/** What starts a UI entry (`(click) <button>`, `ngOnInit`), for its tooltip and the search. */
const entryDetail = (entry: Node | undefined) =>
  Array.isArray(entry?.data.triggers) ? entry.data.triggers.filter(trigger => typeof trigger === 'string').join('、') : undefined

/** `Type.Member` of a constant or enum value: the member is enough beside the target it is set to. */
const shortValue = (value: string | null) => (value ? (value.split('.').pop() ?? value) : '常數')

/** The selected member's declaration, as a line diff when the versions differ; a statement's SQL; a call's target. */
function SourcePanel({node, requestSource}: {node: Node; requestSource: RendererProps<typeof accepts>['requestSource']}) {
  const text = useDeclarationText(node, requestSource)
  if (node.kind === 'sql' || node.kind === 'external') {
    const text =
      node.kind === 'sql'
        ? typeof node.data.text === 'string'
          ? node.data.text
          : '這段 SQL 的文字在編譯期無法得知（例如由執行期的值組成）。'
        : [node.label, typeof node.data.assembly === 'string' ? `套件：${node.data.assembly}` : ''].filter(Boolean).join('\n')
    return (
      <section className="fs-source" aria-label="程式碼">
        <p className="fs-heading">
          {node.kind === 'sql' ? '原生 SQL' : '外部呼叫'}
          {node.data.candidate === true ? '（其中之一：實際執行哪一段，要看執行時的值）' : ''}
        </p>
        <pre className="fs-code">{text}</pre>
      </section>
    )
  }
  if (!text) {
    return (
      <section className="fs-source" aria-label="程式碼">
        <p className="fs-heading">{node.name}</p>
        <p className="fs-none">讀取程式碼中…</p>
      </section>
    )
  }
  const {before, after} = text
  if (text.error) {
    return (
      <section className="fs-source" aria-label="程式碼">
        <p className="fs-heading">{node.name}</p>
        <p className="fs-none">讀不到程式碼：{text.error}</p>
      </section>
    )
  }
  if (before === null && after === null) {
    return (
      <section className="fs-source" aria-label="程式碼">
        <p className="fs-heading">{node.name}</p>
        <p className="fs-none">
          {node.kind === 'member' ? '這個成員沒有可顯示的程式碼（欄位、或來自其他專案）。' : '選取流程裡的方法，這裡會顯示它的程式碼。'}
        </p>
      </section>
    )
  }
  const lines = lineDiff(before, after)
  return (
    <section className="fs-source" aria-label="程式碼">
      <p className="fs-heading">
        {node.name}
        {before === after ? '' : before === null ? '（新增）' : after === null ? '（移除）' : '（前後差異）'}
      </p>
      {before === after && node.status === 'modified' ? (
        <p className="fs-none">程式碼文字沒有變；改變的是它讀取或呼叫的對象，例如讀取的欄位改成了屬性。</p>
      ) : null}
      <pre className="fs-code">
        {lines.map((line, index) => (
          <span key={index} className="fs-code-line" data-line={line.kind}>
            {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
            {line.text}
            {'\n'}
          </span>
        ))}
      </pre>
    </section>
  )
}

interface DeclarationText {
  id: string
  before: string | null
  after: string | null
  error?: string
}

/**
 * A member's declaration in each version, read from the host by the range its evidence names (or kept in its data,
 * from older extractions); null while it loads. Equal digests read the text once.
 */
function useDeclarationText(node: Node, requestSource: RendererProps<typeof accepts>['requestSource']): DeclarationText | null {
  const [state, setState] = useState<DeclarationText | null>(null)
  useEffect(() => {
    let live = true
    const read = (side: 'before' | 'after'): Promise<string | null> => {
      const kept = node.source[side]
      if (kept !== null) return Promise.resolve(kept)
      const declared = node.declared[side]
      if (!declared) return Promise.resolve(null)
      return requestSource({side, path: declared.path, from: declared.from, to: declared.to}).then(lines =>
        declarationText(lines, declared.column),
      )
    }
    const after = read('after')
    const same = node.hash.before !== null && node.hash.before === node.hash.after
    const before = same ? after : read('before')
    Promise.all([before, after]).then(
      ([before, after]) => {
        if (live) setState({id: node.id, before, after})
      },
      (error: unknown) => {
        if (live) setState({id: node.id, before: null, after: null, error: error instanceof Error ? error.message : String(error)})
      },
    )
    return () => {
      live = false
    }
  }, [node, requestSource])
  return state?.id === node.id ? state : null
}
