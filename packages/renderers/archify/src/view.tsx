import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {useFrameSizing, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {buildModel, focusDiagram, typesOf, type Model, type Row, type Type} from './model.js'
import {buildSequenceModel, entriesThrough, sequenceDiagram, showsActors, type Entry, type Reached, type Role} from './sequence.js'
import {architectureDiagram, buildArchitectureModel, childrenOf, trailOf, type Drill, type Scope} from './architecture.js'
import {
  renderArchitectureDiagram,
  renderClassDiagram,
  renderDataflowDiagram,
  renderErdDiagram,
  renderSequenceDiagram,
} from './archify/render.js'
import {DiagramPane} from './pane.js'
import {FailedParts, failedParts} from './failed.js'
import {SavingContext} from './export.js'
import {TableDetail, TypeDetail} from './detail.js'
import {buildDatabaseModel, erdDiagram, tablesOf, type Table} from './database.js'
import {dataflowDiagram, entriesWriting, movementsOf, type DrawnDataflow} from './dataflow.js'

interface Presented {
  id: string
  status: string
  before?: {kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
  after?: {kind: string; label?: string; from?: string; to?: string; data?: unknown; evidence?: unknown} | undefined
}

/** Model rows as plain rows: each item's After version, else its Before one, its ends as presented row IDs. */
function rowsOf(rows: readonly Presented[], ends: {before: ReadonlyMap<string, string>; after: ReadonlyMap<string, string>}): Row[] {
  const result: Row[] = []
  for (const row of rows) {
    const side = row.after ? 'after' : 'before'
    const source = row.after ?? row.before
    if (!source) continue
    result.push({
      id: row.id,
      status: row.status,
      kind: source.kind,
      label: source.label ?? '',
      data: source.data && typeof source.data === 'object' ? (source.data as Record<string, unknown>) : {},
      from: source.from === undefined ? undefined : (ends[side].get(source.from) ?? source.from),
      to: source.to === undefined ? undefined : (ends[side].get(source.to) ?? source.to),
      evidence: source.evidence,
      before:
        row.after && row.before
          ? {
              data: row.before.data && typeof row.before.data === 'object' ? (row.before.data as Record<string, unknown>) : {},
              evidence: row.before.evidence,
            }
          : undefined,
    })
  }
  return result
}

const changeWords: Record<string, string> = {added: '新增', removed: '移除', modified: '修改'}
const entryWords: Record<Entry['kind'], string> = {http: 'HTTP', background: '背景', ui: '畫面'}

const changeKinds = [
  {change: 'added', label: '新增'},
  {change: 'modified', label: '修改'},
  {change: 'removed', label: '刪除'},
  {change: 'unchanged', label: '未變更'},
] as const

interface LineKind {
  kind: string
  label: string
  dashed: boolean
  head: 'triangle' | 'open'
  accent?: boolean
}

/** How the class diagram draws each relationship kind, in the order its legend names them. */
const classLines: readonly LineKind[] = [
  {kind: 'inheritance', label: '繼承', dashed: false, head: 'triangle'},
  {kind: 'realization', label: '實作', dashed: true, head: 'triangle'},
  {kind: 'association', label: '關聯', dashed: false, head: 'open'},
  {kind: 'dependency', label: '相依', dashed: true, head: 'open'},
]

/** How the sequence diagram draws each message variant. */
const sequenceLines: readonly LineKind[] = [
  {kind: 'default', label: '呼叫', dashed: false, head: 'open'},
  {kind: 'emphasis', label: 'HTTP 請求', dashed: false, head: 'open', accent: true},
  {kind: 'dashed', label: '外部服務', dashed: true, head: 'open'},
]

/** How the architecture diagram draws each line. */
const architectureLines: readonly LineKind[] = [
  {kind: 'default', label: '呼叫（次數）', dashed: false, head: 'open'},
  {kind: 'emphasis', label: 'HTTP 請求', dashed: false, head: 'open', accent: true},
  {kind: 'dashed', label: '外部服務', dashed: true, head: 'open'},
]

/** What the diagram's lines mean, for the kinds it draws, and in a comparison what its change colours mean. */
function Legend({lines, kinds, comparing}: {lines: readonly LineKind[]; kinds: ReadonlySet<string>; comparing: boolean}) {
  return (
    <ul className="ad-legend" aria-label="圖例">
      {lines
        .filter(({kind}) => kinds.has(kind))
        .map(({kind, label, dashed, head, accent}) => (
          <li key={kind}>
            <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" data-accent={accent ? '' : undefined}>
              <line x1="1" y1="5" x2={head === 'triangle' ? 19 : 25} y2="5" strokeDasharray={dashed ? '3 3' : undefined} />
              {head === 'triangle' ? (
                <path d="M 19 1 L 27 5 L 19 9 Z" className="ad-legend-hollow" />
              ) : (
                <path d="M 21 1 L 27 5 L 21 9" fill="none" />
              )}
            </svg>
            {label}
          </li>
        ))}
      {comparing
        ? changeKinds.map(({change, label}) => (
            <li key={change}>
              <span className="ad-legend-change" data-change={change} aria-hidden="true" />
              {label}
            </li>
          ))
        : null}
    </ul>
  )
}

/** How many of a type's members changed, or the type's own change. */
function changeNote(type: Type): string | undefined {
  if (type.status === 'added' || type.status === 'removed') return changeWords[type.status]
  const count = type.members.filter(member => member.status !== 'unchanged').length
  return count ? `${count} 個成員有變更` : undefined
}

/** Where a type is: the last part of its project or file. */
function placeOf(type: Type): string | undefined {
  const where = type.data.project ?? type.data.namespace
  return typeof where === 'string' ? where.split('/').filter(Boolean).at(-1) : undefined
}

/** A list's scope, search box and items: the changed ones or all of them in a comparison. */
function ListHeading({
  comparing,
  changed,
  total,
  noun,
  scope,
  setScope,
  query,
  setQuery,
}: {
  comparing: boolean
  changed: number
  total: number
  noun: string
  scope: 'changed' | 'all'
  setScope: (scope: 'changed' | 'all') => void
  query: string
  setQuery: (query: string) => void
}) {
  return (
    <div className="ad-heading">
      {comparing && changed ? (
        <div className="ad-scope" role="group" aria-label={`列出哪些${noun}`}>
          <button type="button" aria-pressed={scope === 'changed'} onClick={() => setScope('changed')}>
            有變更（{changed}）
          </button>
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
            全部（{total}）
          </button>
        </div>
      ) : (
        <p>
          {noun}（{total}）
        </p>
      )}
      <input
        className="ad-search"
        type="search"
        placeholder={`搜尋${noun}`}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
    </div>
  )
}

const roleWords: Partial<Record<Role, string>> = {data: '資料物件', utility: '工具類別', store: '資料庫', external: '外部服務'}

/**
 * The participants a flow reaches, each checked to draw it or unchecked to note it under the messages it takes part
 * in; the choice is the reader's, by participant, across entries.
 */
function ParticipantFilter({
  reached,
  overrides,
  setOverrides,
}: {
  reached: readonly Reached[]
  overrides: ReadonlyMap<string, boolean>
  setOverrides: (overrides: Map<string, boolean>) => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  const set = (key: string, shown: boolean) => setOverrides(new Map([...overrides, [key, shown]]))
  return (
    <div className="ad-filter" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        參與者（{reached.filter(each => each.shown).length}／{reached.length}）▾
      </button>
      {open ? (
        <div className="ad-filter-panel" role="group" aria-label="要畫出的參與者">
          <p className="ad-filter-hint">取消勾選的參與者寫成訊息下方的附註，它往下的呼叫改從呼叫它的參與者畫出。</p>
          <ul>
            {reached.map(each => (
              <li key={each.key}>
                <label>
                  <input type="checkbox" checked={each.shown} onChange={event => set(each.key, event.target.checked)} />
                  <span className="ad-filter-name" title={each.label}>
                    {each.label}
                  </span>
                  {roleWords[each.role] ? <span className="ad-filter-role">{roleWords[each.role]}</span> : null}
                </label>
              </li>
            ))}
          </ul>
          <div className="ad-filter-actions">
            <button type="button" onClick={() => setOverrides(new Map([...overrides, ...reached.map(each => [each.key, true] as const)]))}>
              全部顯示
            </button>
            <button type="button" onClick={() => setOverrides(new Map())} disabled={!overrides.size}>
              還原預設
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

type Tab = 'class' | 'sequence' | 'architecture' | 'erd' | 'dataflow'

/** What tells two places apart: the diagram and what it centres on. */
function keyOf(place: Place): string {
  const {tab} = place
  const centre =
    tab === 'class'
      ? place.chosen
      : tab === 'sequence' || tab === 'dataflow'
        ? place.entryChosen
        : tab === 'erd'
          ? place.tableChosen
          : place.scope
  // An ERD that has centred on nothing yet (`undefined`, its default) differs from the overview chosen (`null`).
  return JSON.stringify([tab, centre === undefined ? 'default' : centre])
}

/** A place the reader has been: the diagram, what each diagram centred on, and the type or table picked. */
interface Place {
  tab: Tab
  chosen: string | null
  entryChosen: string | null
  scope: Scope
  tableChosen: string | null | undefined
  picked: string | null
}

/** The card a diagram draws for `type`, by the type each card stands for. */
function cardIn(cards: ReadonlyMap<string, string>, type: string | null): string | undefined {
  if (!type) return undefined
  for (const [card, of] of cards) if (of === type) return card
  return undefined
}

const noChanges = '沒有變更'

/** The diagrams the side navigation offers, in its order, with what each shows. */
const diagrams: readonly {tab: Tab; label: string; detail: string}[] = [
  {tab: 'architecture', label: '架構圖', detail: '專案、命名空間、型別'},
  {tab: 'class', label: '類別圖', detail: '一個型別與它的關係'},
  {tab: 'sequence', label: '循序圖', detail: '從入口到資料庫的呼叫'},
  {tab: 'erd', label: 'ERD', detail: '資料表、欄位與關聯'},
  {tab: 'dataflow', label: '資料流', detail: '入口的資料寫到哪些欄位'},
]

/** The side navigation between diagrams; in a comparison each says how much of it changed. */
function DiagramNav({
  tab,
  setTab,
  changes,
  database,
}: {
  tab: Tab
  setTab: (tab: Tab) => void
  changes: Record<Tab, string> | undefined
  /** Whether the model has tables, which the ERD and data flows need. */
  database: boolean
}) {
  return (
    <div className="ad-nav" role="tablist" aria-label="圖" aria-orientation="vertical">
      {diagrams
        .filter(each => database || (each.tab !== 'erd' && each.tab !== 'dataflow'))
        .map(each => (
          <button key={each.tab} type="button" role="tab" aria-selected={tab === each.tab} onClick={() => setTab(each.tab)}>
            <span className="ad-nav-label">{each.label}</span>
            {changes ? (
              <span className="ad-nav-count" data-none={changes[each.tab] === noChanges ? '' : undefined}>
                {changes[each.tab]}
              </span>
            ) : null}
            <span className="ad-nav-detail">{each.detail}</span>
          </button>
        ))}
    </div>
  )
}

export function ArchifyView(props: RendererProps<typeof accepts>) {
  const {model, comparing, viewport} = props
  const failed = useMemo(() => failedParts(props.init), [props.init])
  const sizing = useFrameSizing()
  const height = sizing === 'content' ? (viewport ? `${viewport.height}px` : '80vh') : '100vh'
  const rows = useMemo(
    () => ({
      entities: rowsOf(model.entities as unknown as Presented[], model.entityRow),
      relationships: rowsOf(model.relationships as unknown as Presented[], model.entityRow),
    }),
    [model],
  )
  const code: Model = useMemo(() => buildModel(rows.entities, rows.relationships), [rows])
  const flows = useMemo(() => buildSequenceModel(rows.entities, rows.relationships, comparing), [rows, comparing])
  const database = useMemo(() => buildDatabaseModel(rows.entities, rows.relationships), [rows])
  const movements = useMemo(() => movementsOf(rows.relationships), [rows])
  const labelOf = useMemo(() => new Map(rows.entities.map(row => [row.id, row.label])), [rows])
  const [tab, setTab] = useState<Tab>('architecture')
  // The type picked in any diagram or list, shown beside the diagram and selected in every diagram that draws it.
  const [picked, setPicked] = useState<string | null>(null)
  const [pickedMember, setPickedMember] = useState<string | null>(null)
  const pick = (type: string | null) => {
    if (type === picked) return
    setPicked(type)
    setPickedMember(null)
    setPickedColumn(null)
  }

  // Class diagram: the focus chosen, and whether unchanged members show.
  const types = useMemo(() => typesOf(code, comparing), [code, comparing])
  const changedTypes = comparing ? types.filter(type => type.changed).length : 0
  const [typeScope, setTypeScope] = useState<'changed' | 'all'>('changed')
  const [typeQuery, setTypeQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const [allMembers, setAllMembers] = useState(false)
  const choose = (id: string) => {
    setChosen(id)
    setAllMembers(false)
    pick(id)
  }
  const listedTypes = useMemo(() => {
    const words = typeQuery.trim().toLowerCase()
    return types.filter(
      type =>
        (!changedTypes || typeScope === 'all' || type.changed) &&
        (!words || `${type.label} ${placeOf(type) ?? ''}`.toLowerCase().includes(words)),
    )
  }, [types, changedTypes, typeScope, typeQuery])
  const focus = (chosen && code.types.has(chosen) ? chosen : listedTypes[0]?.id) ?? null
  const classDrawn = useMemo(() => {
    if (tab !== 'class' || !focus) return undefined
    const made = focusDiagram(code, focus, {comparing, allMembers})
    return made ? {...made, rendered: renderClassDiagram(made.diagram)} : undefined
  }, [tab, code, focus, comparing, allMembers])
  const refocus = (id: string) => {
    if (!focus || id === focus) return
    setChosen(id)
    setAllMembers(false)
  }

  // Sequence diagram: the entry its flow starts from.
  const changedEntries = comparing ? flows.entries.filter(entry => entry.changed).length : 0
  const [entryScope, setEntryScope] = useState<'changed' | 'all'>('changed')
  const [entryQuery, setEntryQuery] = useState('')
  const [entryChosen, setEntryChosen] = useState<string | null>(null)
  // The reader's choice of participants to draw, by participant, over the default (`showsActors`).
  const [overrides, setOverrides] = useState<Map<string, boolean>>(() => new Map())
  const listedEntries = useMemo(() => {
    const words = entryQuery.trim().toLowerCase()
    return flows.entries.filter(
      entry =>
        (!changedEntries || entryScope === 'all' || entry.changed) &&
        (!words || `${entry.ownerLabel}.${entry.label} ${entry.detail ?? ''}`.toLowerCase().includes(words)),
    )
  }, [flows, changedEntries, entryScope, entryQuery])
  const entry = (entryChosen && flows.byId.has(entryChosen) ? entryChosen : listedEntries[0]?.id) ?? null
  const sequenceDrawn = useMemo(() => {
    if (tab !== 'sequence' || !entry) return undefined
    const shows = (key: string, role: Role) => overrides.get(key) ?? showsActors(key, role)
    const made = sequenceDiagram(flows, entry, {comparing, shows})
    return made && made.diagram.messages.length ? {...made, rendered: renderSequenceDiagram(made.diagram)} : made
  }, [tab, flows, entry, comparing, overrides])
  const showClass = (type: string) => {
    setTab('class')
    choose(type)
  }

  // Architecture diagram: the scope drilled into.
  const structure = useMemo(() => buildArchitectureModel(rows.entities, rows.relationships), [rows])
  const [scope, setScope] = useState<Scope>({level: 'projects'})
  const [childQuery, setChildQuery] = useState('')
  const [childScope, setChildScope] = useState<'changed' | 'all'>('changed')
  const children = useMemo(
    () => (tab === 'architecture' ? childrenOf(structure, scope, comparing) : []),
    [tab, structure, scope, comparing],
  )
  const changedChildren = comparing ? children.filter(child => child.changed).length : 0
  const listedChildren = useMemo(() => {
    const words = childQuery.trim().toLowerCase()
    return children.filter(
      child =>
        (!changedChildren || childScope === 'all' || child.changed) &&
        (!words || `${child.label} ${child.detail}`.toLowerCase().includes(words)),
    )
  }, [children, childQuery, changedChildren, childScope])
  const architectureDrawn = useMemo(() => {
    if (tab !== 'architecture') return undefined
    const first = architectureDiagram(structure, scope, {comparing})
    let last = first
    const made = renderArchitectureDiagram(
      spacing => (last = spacing === 1 ? first : architectureDiagram(structure, scope, {comparing, spacing})).diagram,
    )
    return {...last, ...made}
  }, [tab, structure, scope, comparing])
  const follow = (drill: Drill) => {
    if ('type' in drill) showClass(drill.type)
    else {
      setScope(drill.scope)
      setChildQuery('')
    }
  }
  const level = scope.level === 'projects' ? '專案' : scope.level === 'project' ? '命名空間' : '型別'

  // ERD: the table it centres on, or every table (null); by default the first changed table in a comparison.
  const tables = useMemo(() => tablesOf(database, comparing), [database, comparing])
  const changedTables = comparing ? tables.filter(table => table.changed).length : 0
  const [tableScope, setTableScope] = useState<'changed' | 'all'>('changed')
  const [tableQuery, setTableQuery] = useState('')
  const [tableChosen, setTableChosen] = useState<string | null | undefined>(undefined)
  const listedTables = useMemo(() => {
    const words = tableQuery.trim().toLowerCase()
    return tables.filter(
      table =>
        (!changedTables || tableScope === 'all' || table.changed) &&
        (!words || `${table.label} ${table.context}`.toLowerCase().includes(words)),
    )
  }, [tables, changedTables, tableScope, tableQuery])
  const erdFocus =
    tableChosen === undefined
      ? changedTables
        ? (tables.find(table => table.changed)?.id ?? null)
        : null
      : tableChosen && database.tables.has(tableChosen)
        ? tableChosen
        : null
  const erdDrawn = useMemo(() => {
    if (tab !== 'erd' || !database.tables.size) return undefined
    return renderErdDiagram(expanded => erdDiagram(database, erdFocus, {comparing, expanded})!)
  }, [tab, database, erdFocus, comparing])
  const erdTables = useMemo(() => erdDrawn?.drawn?.tableOf ?? new Map<string, string>(), [erdDrawn])

  // Data flows: every entry's, worked out when the tab first shows; the entry is the one the sequence diagram follows.
  const dataflows = useMemo(() => {
    if (tab !== 'dataflow') return undefined
    const label = (id: string) => labelOf.get(id) ?? id
    const status = (id: string) => code.types.get(id)?.status ?? 'unchanged'
    const made = new Map<string, DrawnDataflow>()
    for (const each of flows.entries) {
      const drawn = dataflowDiagram(flows, database, movements, label, status, each.id, {comparing})
      if (drawn) made.set(each.id, drawn)
    }
    return made
  }, [tab, flows, database, movements, labelOf, code, comparing])
  const flowEntries = useMemo(() => listedEntries.filter(each => dataflows?.has(each.id)), [listedEntries, dataflows])
  const flowEntry = entryChosen && dataflows?.has(entryChosen) ? entryChosen : (flowEntries[0]?.id ?? null)
  const flowMade = flowEntry ? dataflows?.get(flowEntry) : undefined
  const dataflowDrawn = useMemo(() => (flowMade ? renderDataflowDiagram(flowMade.diagram) : undefined), [flowMade])
  const writersOf = useMemo(() => {
    const byId = new Map(flows.entries.map(each => [each.id, each]))
    return (column: string) => entriesWriting(flows, database, movements, column).flatMap(id => byId.get(id) ?? [])
  }, [flows, database, movements])
  const showTable = (table: string) => {
    setTab('erd')
    setTableChosen(table)
  }
  const changedProjects = useMemo(
    () => (comparing ? childrenOf(structure, {level: 'projects'}, comparing).filter(child => child.changed).length : 0),
    [structure, comparing],
  )
  const changes: Record<Tab, string> | undefined = comparing
    ? {
        architecture: changedProjects ? `${changedProjects} 個專案` : noChanges,
        class: changedTypes ? `${changedTypes} 個型別` : noChanges,
        sequence: changedEntries ? `${changedEntries} 個入口` : noChanges,
        erd: changedTables ? `${changedTables} 張表` : noChanges,
        dataflow: changedEntries ? `${changedEntries} 個入口` : noChanges,
      }
    : undefined

  // The architecture diagram's type cards, by card.
  const architectureTypes = useMemo(
    () =>
      new Map(
        architectureDrawn
          ? [...architectureDrawn.drill].flatMap(([card, drill]) => ('type' in drill ? [[card, drill.type] as const] : []))
          : [],
      ),
    [architectureDrawn],
  )
  // Which entries pass through each type, worked out the first time a picked type asks.
  const through = useMemo(() => new WeakMap<object, Map<string, Entry[]>>(), [])
  const entriesOf = (type: string) => {
    let known = through.get(flows)
    if (!known) {
      known = entriesThrough(flows)
      through.set(flows, known)
    }
    return known.get(type) ?? []
  }
  const pickedType = picked ? code.types.get(picked) : undefined
  const pickedTable = picked ? database.tables.get(picked) : undefined
  const [pickedColumn, setPickedColumn] = useState<string | null>(null)
  const pickedPlace = picked ? structure.types.get(picked) : undefined
  const pickCard = (cards: ReadonlyMap<string, string>) => (card: string | null) => {
    const type = card ? cards.get(card) : undefined
    if (type) pick(type)
  }
  const detail = pickedType ? (
    <TypeDetail
      type={pickedType}
      comparing={comparing}
      place={
        [placeOf(pickedType), typeof pickedType.data.namespace === 'string' ? pickedType.data.namespace : ''].filter(Boolean).join(' · ') ||
        undefined
      }
      entries={entriesOf(pickedType.id)}
      member={pickedMember}
      onMember={setPickedMember}
      links={{
        focus:
          tab === 'class' && focus === pickedType.id
            ? undefined
            : () => {
                setTab('class')
                choose(pickedType.id)
              },
        place:
          pickedPlace &&
          !(
            tab === 'architecture' &&
            scope.level === 'namespace' &&
            scope.project === pickedPlace.project &&
            scope.namespace === pickedPlace.namespace
          )
            ? () => {
                setTab('architecture')
                follow({scope: {level: 'namespace', project: pickedPlace.project, namespace: pickedPlace.namespace}})
              }
            : undefined,
        entry: id => {
          setTab('sequence')
          setEntryChosen(id)
        },
        tables: [...(database.tablesOfType.get(pickedType.id) ?? [])].flatMap(id => {
          const table = database.tables.get(id)
          return table && !(tab === 'erd' && erdFocus === id) ? [{id, label: table.label, open: () => showTable(id)}] : []
        }),
      }}
      requestSource={props.requestSource}
      onClose={() => pick(null)}
    />
  ) : pickedTable ? (
    <TableDetail
      table={pickedTable}
      comparing={comparing}
      types={[...(database.typesOfTable.get(pickedTable.id) ?? [])].flatMap(id => {
        const type = code.types.get(id)
        return type
          ? [
              {
                id,
                label: type.label,
                open: () => {
                  setTab('class')
                  choose(id)
                },
              },
            ]
          : []
      })}
      focus={tab === 'erd' && erdFocus === pickedTable.id ? undefined : () => showTable(pickedTable.id)}
      column={pickedColumn}
      onColumn={setPickedColumn}
      writers={writersOf}
      properties={id => {
        const owner = flows.owner.get(id)
        return [owner ? labelOf.get(owner) : undefined, labelOf.get(id) ?? id].filter(Boolean).join('.')
      }}
      openFlow={id => {
        setTab('dataflow')
        setEntryChosen(id)
      }}
      onClose={() => pick(null)}
    />
  ) : null

  // Where the reader has been: each diagram and what it centred on, with the type picked there. Any change of diagram
  // or of what it centres on (a list, a link, a drill, "set as focus") is a step; picking a card is not.
  const place: Place = {tab, chosen, entryChosen, scope, tableChosen, picked}
  const placeKey = keyOf(place)
  const [history, setHistory] = useState<Place[]>([])
  const shown = useRef<{key: string; place: Place} | null>(null)
  const restoring = useRef(false)
  useLayoutEffect(() => {
    const previous = shown.current
    shown.current = {key: placeKey, place}
    if (!previous || previous.key === placeKey) return
    if (restoring.current) {
      restoring.current = false
      return
    }
    setHistory(list => [...list.slice(-49), previous.place])
  })
  const previousPlace = history.at(-1)
  const goBack = () => {
    if (!previousPlace) return
    // A place that looks the same as this one changes nothing to skip.
    restoring.current = keyOf(previousPlace) !== placeKey
    setHistory(list => list.slice(0, -1))
    setTab(previousPlace.tab)
    setChosen(previousPlace.chosen)
    setEntryChosen(previousPlace.entryChosen)
    setScope(previousPlace.scope)
    setTableChosen(previousPlace.tableChosen)
    setAllMembers(false)
    setPicked(previousPlace.picked)
    setPickedMember(null)
    setPickedColumn(null)
  }
  const describe = (where: Place) => {
    const diagram = diagrams.find(each => each.tab === where.tab)?.label ?? ''
    const entryName = (id: string | null) => {
      const found = id ? flows.entries.find(each => each.id === id) : undefined
      return found ? `${found.ownerLabel}.${found.label}` : undefined
    }
    const name =
      where.tab === 'class'
        ? where.chosen && code.types.get(where.chosen)?.label
        : where.tab === 'sequence' || where.tab === 'dataflow'
          ? entryName(where.entryChosen)
          : where.tab === 'erd'
            ? where.tableChosen === null
              ? '全部資料表'
              : where.tableChosen && database.tables.get(where.tableChosen)?.label
            : trailOf(where.scope).at(-1)?.label
    return name ? `${diagram}：${name}` : diagram
  }
  const backButton = previousPlace ? (
    <button type="button" className="ad-back" onClick={goBack} title="回到上一個畫面">
      ← {describe(previousPlace)}
    </button>
  ) : null

  if (!types.length) {
    return (
      <div className="ad-empty" data-projections-content="">
        這份抽取結果沒有型別：類別圖和循序圖需要 code model（code-model/v0）。
        <FailedParts parts={failed} />
      </div>
    )
  }
  const diagramName = diagrams.find(item => item.tab === tab)?.label ?? tab
  const saving = useMemo(
    () => ({save: props.saveFile, name: `${props.init.projection.title} - ${diagramName}`}),
    [props.saveFile, props.init.projection.title, diagramName],
  )
  return (
    <SavingContext value={saving}>
    <div className="ad-view" style={{height}} data-detail={detail ? '' : undefined}>
      <aside className="ad-side">
        <FailedParts parts={failed} />
        <DiagramNav tab={tab} setTab={setTab} changes={changes} database={database.tables.size > 0} />
        {tab === 'class' ? (
          <nav className="ad-types" aria-label="型別">
            <ListHeading
              comparing={comparing}
              changed={changedTypes}
              total={types.length}
              noun="型別"
              scope={typeScope}
              setScope={setTypeScope}
              query={typeQuery}
              setQuery={setTypeQuery}
            />
            {listedTypes.length ? (
              <ul>
                {listedTypes.map(type => (
                  <li key={type.id}>
                    <button
                      type="button"
                      className="ad-type"
                      aria-pressed={type.id === focus}
                      data-change={comparing && type.changed ? (type.status === 'unchanged' ? 'modified' : type.status) : undefined}
                      onClick={() => choose(type.id)}
                    >
                      <span className="ad-type-name" title={type.label}>
                        {type.label}
                      </span>
                      <span className="ad-type-place">
                        {[placeOf(type), comparing ? changeNote(type) : undefined].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ad-none">沒有符合的型別。</p>
            )}
          </nav>
        ) : tab === 'architecture' ? (
          <nav className="ad-types" aria-label={level}>
            <ol className="ad-trail" aria-label="位置">
              {trailOf(scope).map((step, index, all) => (
                <li key={step.label}>
                  {index < all.length - 1 ? (
                    <button type="button" onClick={() => follow({scope: step.scope})}>
                      {step.label}
                    </button>
                  ) : (
                    <span aria-current="location">{step.label}</span>
                  )}
                </li>
              ))}
            </ol>
            <ListHeading
              comparing={comparing}
              changed={changedChildren}
              total={children.length}
              noun={level}
              scope={childScope}
              setScope={setChildScope}
              query={childQuery}
              setQuery={setChildQuery}
            />
            <ul>
              {listedChildren.map(child => (
                <li key={child.key}>
                  <button
                    type="button"
                    className="ad-type"
                    data-change={comparing && child.changed ? 'modified' : undefined}
                    onClick={() => follow(child.drill)}
                  >
                    <span className="ad-type-name" title={child.label}>
                      {child.label}
                    </span>
                    <span className="ad-type-place" title={child.detail}>
                      {[
                        scope.level === 'namespace' ? child.detail : `${child.types} 個型別`,
                        'type' in child.drill ? '在類別圖查看' : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        ) : tab === 'sequence' ? (
          <nav className="ad-types" aria-label="入口">
            <ListHeading
              comparing={comparing}
              changed={changedEntries}
              total={flows.entries.length}
              noun="入口"
              scope={entryScope}
              setScope={setEntryScope}
              query={entryQuery}
              setQuery={setEntryQuery}
            />
            {listedEntries.length ? (
              <ul>
                {listedEntries.map(each => (
                  <li key={each.id}>
                    <button
                      type="button"
                      className="ad-type"
                      aria-pressed={each.id === entry}
                      data-change={each.changed ? 'modified' : undefined}
                      onClick={() => setEntryChosen(each.id)}
                    >
                      <span className="ad-type-name" title={`${each.ownerLabel}.${each.label}`}>
                        {each.ownerLabel}.{each.label}
                      </span>
                      <span className="ad-type-place" title={each.detail}>
                        {[entryWords[each.kind], each.detail].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ad-none">
                {flows.entries.length ? '沒有符合的入口。' : '這份抽取結果沒有入口：入口來自合併的 feature model。'}
              </p>
            )}
          </nav>
        ) : tab === 'erd' ? (
          <nav className="ad-types" aria-label="資料表">
            <button type="button" className="ad-type" aria-pressed={erdFocus === null} onClick={() => setTableChosen(null)}>
              <span className="ad-type-name">全部資料表</span>
              <span className="ad-type-place">只列鍵欄位{comparing ? '與有變更的欄位' : ''}</span>
            </button>
            <ListHeading
              comparing={comparing}
              changed={changedTables}
              total={tables.length}
              noun="資料表"
              scope={tableScope}
              setScope={setTableScope}
              query={tableQuery}
              setQuery={setTableQuery}
            />
            {listedTables.length ? (
              <ul>
                {listedTables.map((each: Table) => (
                  <li key={each.id}>
                    <button
                      type="button"
                      className="ad-type"
                      aria-pressed={each.id === erdFocus}
                      data-change={comparing && each.changed ? (each.status === 'unchanged' ? 'modified' : each.status) : undefined}
                      onClick={() => {
                        setTableChosen(each.id)
                        pick(each.id)
                      }}
                    >
                      <span className="ad-type-name" title={each.label}>
                        {each.label}
                      </span>
                      <span className="ad-type-place">
                        {[each.context.replace(/DbContext$/u, ''), `${each.columns.length} 個欄位`].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ad-none">沒有符合的資料表。</p>
            )}
          </nav>
        ) : (
          <nav className="ad-types" aria-label="寫入資料的入口">
            <ListHeading
              comparing={comparing}
              changed={comparing ? flowEntries.filter(each => each.changed).length : 0}
              total={dataflows?.size ?? 0}
              noun="寫入資料的入口"
              scope={entryScope}
              setScope={setEntryScope}
              query={entryQuery}
              setQuery={setEntryQuery}
            />
            {flowEntries.length ? (
              <ul>
                {flowEntries.map(each => (
                  <li key={each.id}>
                    <button
                      type="button"
                      className="ad-type"
                      aria-pressed={each.id === flowEntry}
                      data-change={each.changed ? 'modified' : undefined}
                      onClick={() => setEntryChosen(each.id)}
                    >
                      <span className="ad-type-name" title={`${each.ownerLabel}.${each.label}`}>
                        {each.ownerLabel}.{each.label}
                      </span>
                      <span className="ad-type-place" title={each.detail}>
                        {[entryWords[each.kind], each.detail].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ad-none">{dataflows?.size ? '沒有符合的入口。' : '沒有入口的流程把資料寫進資料表。'}</p>
            )}
          </nav>
        )}
      </aside>
      <section
        className="ad-diagram"
        aria-label={{class: '類別圖', sequence: '循序圖', architecture: '架構圖', erd: 'ERD', dataflow: '資料流'}[tab]}
        data-projections-content=""
      >
        {tab === 'class' && classDrawn ? (
          <DiagramPane
            back={backButton}
            rendered={classDrawn.rendered}
            edges={classDrawn.diagram.relationships}
            centre="t0"
            select={cardIn(classDrawn.typeOf, picked)}
            onPick={pickCard(classDrawn.typeOf)}
            controls={
              <>
                {classDrawn.hidden || allMembers ? (
                  <button type="button" aria-pressed={allMembers} onClick={() => setAllMembers(!allMembers)}>
                    {allMembers ? '只顯示變更的成員' : `顯示未變更的 ${classDrawn.hidden} 個成員`}
                  </button>
                ) : null}
              </>
            }
            hint="點卡片可以看它的關係，或切換成焦點"
            legend={
              <Legend lines={classLines} kinds={new Set(classDrawn.diagram.relationships.map(each => each.kind))} comparing={comparing} />
            }
            actions={card => {
              const type = classDrawn.typeOf.get(card)
              if (!type) return null
              return type === focus ? (
                <span className="ad-actions-note">目前的焦點</span>
              ) : (
                <button type="button" onClick={() => refocus(type)}>
                  設為焦點
                </button>
              )
            }}
          />
        ) : null}
        {tab === 'sequence' && sequenceDrawn && 'rendered' in sequenceDrawn ? (
          <DiagramPane
            back={backButton}
            rendered={sequenceDrawn.rendered}
            edges={sequenceDrawn.diagram.messages}
            select={cardIn(sequenceDrawn.typeOf, picked)}
            onPick={pickCard(sequenceDrawn.typeOf)}
            controls={
              <>
                {sequenceDrawn.reached.length ? (
                  <ParticipantFilter reached={sequenceDrawn.reached} overrides={overrides} setOverrides={setOverrides} />
                ) : null}
                {sequenceDrawn.truncated ? <span className="ad-note">只畫出前 {sequenceDrawn.diagram.messages.length} 則呼叫</span> : null}
              </>
            }
            hint="點參與者可以看它的呼叫，或到類別圖查看"
            legend={
              <Legend
                lines={sequenceLines}
                kinds={new Set(sequenceDrawn.diagram.messages.map(each => each.variant ?? 'default'))}
                comparing={comparing}
              />
            }
            actions={card => {
              const type = sequenceDrawn.typeOf.get(card)
              return type ? (
                <button type="button" onClick={() => showClass(type)}>
                  在類別圖查看
                </button>
              ) : null
            }}
          />
        ) : null}
        {tab === 'architecture' && architectureDrawn ? (
          <DiagramPane
            back={backButton}
            rendered={architectureDrawn.rendered}
            edges={architectureDrawn.diagram.connections}
            select={cardIn(architectureTypes, picked)}
            onPick={pickCard(architectureTypes)}
            controls={
              <>
                {scope.level !== 'projects' ? (
                  <button type="button" onClick={() => follow({scope: trailOf(scope).at(-2)!.scope})} title="回到上一層">
                    ← {trailOf(scope).at(-2)!.label}
                  </button>
                ) : null}
                {[
                  architectureDrawn.rest ? `${architectureDrawn.rest} 個${level}併成「其他」` : '',
                  architectureDrawn.thinned ? `省略 ${architectureDrawn.thinned} 條呼叫較少的線` : '',
                  architectureDrawn.omitted ? `${architectureDrawn.omitted} 條線放不下` : '',
                ]
                  .filter(Boolean)
                  .map(text => (
                    <span key={text} className="ad-note">
                      {text}
                    </span>
                  ))}
              </>
            }
            hint="點元件可以往下一層，或到類別圖查看"
            legend={
              <Legend
                lines={architectureLines}
                kinds={new Set(architectureDrawn.diagram.connections.map(each => each.variant ?? 'default'))}
                comparing={comparing}
              />
            }
            actions={card => {
              const drill = architectureDrawn.drill.get(card)
              if (!drill) return null
              return (
                <button type="button" onClick={() => follow(drill)}>
                  {'type' in drill ? '在類別圖查看' : '進入'}
                </button>
              )
            }}
          />
        ) : null}
        {tab === 'sequence' && sequenceDrawn && !('rendered' in sequenceDrawn) ? (
          <p className="ad-none">
            這個入口沒有呼叫其他型別、外部服務或資料庫。
            {sequenceDrawn.reached.some(each => !each.shown) ? (
              <button
                type="button"
                className="ad-inline"
                onClick={() => setOverrides(new Map([...overrides, ...sequenceDrawn.reached.map(each => [each.key, true] as const)]))}
              >
                顯示隱藏的參與者（{sequenceDrawn.reached.filter(each => !each.shown).length}）
              </button>
            ) : null}
          </p>
        ) : null}
        {tab === 'erd' && erdDrawn ? (
          <DiagramPane
            back={backButton}
            rendered={erdDrawn.rendered}
            edges={erdDrawn.drawn?.diagram.relationships ?? []}
            centre={erdFocus && erdDrawn.drawn ? cardIn(erdTables, erdFocus) : undefined}
            select={cardIn(erdTables, picked)}
            onPick={pickCard(erdTables)}
            controls={erdDrawn.drawn?.rest ? <span className="ad-note">另有 {erdDrawn.drawn.rest} 張相關的表沒有畫出</span> : null}
            hint="點資料表可以看它的欄位、寫入它的入口，或以它為中心"
            actions={card => {
              const table = erdTables.get(card)
              if (!table || table === erdFocus) return null
              return (
                <button type="button" onClick={() => setTableChosen(table)}>
                  以它為中心
                </button>
              )
            }}
          />
        ) : null}
        {tab === 'dataflow' && dataflowDrawn && flowMade ? (
          <DiagramPane
            back={backButton}
            rendered={dataflowDrawn.rendered}
            edges={flowMade.diagram.flows}
            select={cardIn(flowMade.subjectOf, picked)}
            onPick={pickCard(flowMade.subjectOf)}
            controls={
              <>
                {[
                  flowMade.folded ? `${flowMade.folded} 個型別或資料表併成「其他」` : '',
                  flowMade.backward ? `省略 ${flowMade.backward} 條往回的資料流（例如填回應）` : '',
                  dataflowDrawn.omitted ? `${dataflowDrawn.omitted} 條線放不下` : '',
                ]
                  .filter(Boolean)
                  .map(text => (
                    <span key={text} className="ad-note">
                      {text}
                    </span>
                  ))}
              </>
            }
            hint="線上是搬移的欄位，多個時寫數量；點型別或資料表看細節"
            actions={card => {
              const subject = flowMade.subjectOf.get(card)
              if (!subject) return null
              return database.tables.has(subject) ? (
                <button type="button" onClick={() => showTable(subject)}>
                  在 ERD 查看
                </button>
              ) : code.types.has(subject) ? (
                <button
                  type="button"
                  onClick={() => {
                    setTab('class')
                    choose(subject)
                  }}
                >
                  在類別圖查看
                </button>
              ) : null
            }}
          />
        ) : null}
        {tab === 'dataflow' && dataflows && !flowMade ? <p className="ad-none">選一個入口，這裡會畫出它的資料寫到哪些欄位。</p> : null}
      </section>
      {detail}
    </div>
    </SavingContext>
  )
}
