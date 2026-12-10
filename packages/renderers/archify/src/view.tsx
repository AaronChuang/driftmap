import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {useDrawnPart, useFrameSizing, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {buildModel, focusDiagram, placeOf as placeIn, typesOf, type Model, type Row, type Type} from './model.js'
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
import {Name} from './name.js'
import {Reveal, ResizeHandle, limits, usePanels} from './panels.js'
import {speak, t} from './words.js'
import {FailedParts, failedParts} from './failed.js'
import {SavingContext} from './export.js'
import {TableDetail, TypeDetail} from './detail.js'
import {buildDatabaseModel, erdDiagram, tablesOf, type Table} from './database.js'
import {dataflowDiagram, entriesWriting, entriesWritingTable, movementsOf, type DrawnDataflow} from './dataflow.js'
import {summarize} from './summary.js'
import {drawnSize} from './drawn.js'
import {SummaryView} from './summary-view.js'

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

const changeWords = (): Record<string, string> => ({
  added: t('新增', 'Added'),
  removed: t('移除', 'Removed'),
  modified: t('修改', 'Modified'),
})
const entryWords = (): Record<Entry['kind'], string> => ({http: 'HTTP', background: t('背景', 'Background'), ui: t('畫面', 'UI')})

const changeKinds = [
  {
    change: 'added',
    get label() {
      return t('新增', 'Added')
    },
  },
  {
    change: 'modified',
    get label() {
      return t('修改', 'Modified')
    },
  },
  {
    change: 'removed',
    get label() {
      return t('刪除', 'Removed')
    },
  },
  {
    change: 'unchanged',
    get label() {
      return t('未變更', 'Unchanged')
    },
  },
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
  {
    kind: 'inheritance',
    get label() {
      return t('繼承', 'Inheritance')
    },
    dashed: false,
    head: 'triangle',
  },
  {
    kind: 'realization',
    get label() {
      return t('實作', 'Realization')
    },
    dashed: true,
    head: 'triangle',
  },
  {
    kind: 'association',
    get label() {
      return t('關聯', 'Association')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'dependency',
    get label() {
      return t('相依', 'Dependency')
    },
    dashed: true,
    head: 'open',
  },
]

/** How the sequence diagram draws each message variant. */
const sequenceLines: readonly LineKind[] = [
  {
    kind: 'default',
    get label() {
      return t('呼叫', 'Call')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'emphasis',
    get label() {
      return t('HTTP 請求', 'HTTP request')
    },
    dashed: false,
    head: 'open',
    accent: true,
  },
  {
    kind: 'dashed',
    get label() {
      return t('外部服務', 'External service')
    },
    dashed: true,
    head: 'open',
  },
]

/** How the architecture diagram draws each line. */
const architectureLines: readonly LineKind[] = [
  {
    kind: 'default',
    get label() {
      return t('呼叫（次數）', 'Calls (count)')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'emphasis',
    get label() {
      return t('HTTP 請求', 'HTTP request')
    },
    dashed: false,
    head: 'open',
    accent: true,
  },
  {
    kind: 'dashed',
    get label() {
      return t('外部服務', 'External service')
    },
    dashed: true,
    head: 'open',
  },
]

/** What the diagram's lines mean, for the kinds it draws, and in a comparison what its change colours mean. */
function Legend({
  lines,
  kinds,
  comparing,
  dimmed = false,
}: {
  lines: readonly LineKind[]
  kinds: ReadonlySet<string>
  comparing: boolean
  dimmed?: boolean
}) {
  return (
    <ul className="ad-legend" aria-label={t('圖例', 'Legend')}>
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
      {dimmed ? (
        <li>
          <span className="ad-legend-dimmed" aria-hidden="true">
            Aa
          </span>
          {t('淡色：可能未使用', 'Faint: possibly unused')}
        </li>
      ) : null}
    </ul>
  )
}

/** How many of a type's members changed, or the type's own change. */
function changeNote(type: Type): string | undefined {
  if (type.status === 'added' || type.status === 'removed') return changeWords()[type.status]
  const count = type.members.filter(member => member.status !== 'unchanged').length
  return count ? t(`${count} 個成員有變更`, `${count} members changed`) : undefined
}

/** Where a type is: the last part of its project or file. */
function placeOf(type: Type): string | undefined {
  return placeIn(type.data)?.split('/').filter(Boolean).at(-1)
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
  children,
}: {
  comparing: boolean
  changed: number
  total: number
  noun: string
  scope: 'changed' | 'all'
  setScope: (scope: 'changed' | 'all') => void
  query: string
  setQuery: (query: string) => void
  /** More filters, under the search. */
  children?: ReactNode
}) {
  return (
    <div className="ad-heading">
      {comparing && changed ? (
        <div className="ad-scope" role="group" aria-label={t(`列出哪些${noun}`, `Which ${noun} to list`)}>
          <button type="button" aria-pressed={scope === 'changed'} onClick={() => setScope('changed')}>
            {t(`有變更（${changed}）`, `Changed (${changed})`)}
          </button>
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
            {t(`全部（${total}）`, `All (${total})`)}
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
        placeholder={t(`搜尋${noun}`, `Search ${noun}`)}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {children}
    </div>
  )
}

/** Narrows the entries to the ones whose flow writes a table, chosen from every table. */
function WritesFilter({
  tables,
  table,
  setTable,
  count,
}: {
  tables: readonly Table[]
  table: string | null
  setTable: (table: string | null) => void
  /** How many entries write the chosen table. */
  count: number | undefined
}) {
  return (
    <label className="ad-writes">
      <span>{t('寫入資料表', 'Writes to')}</span>
      <select value={table ?? ''} onChange={event => setTable(event.target.value || null)}>
        <option value="">{t('不限', 'Any table')}</option>
        {tables.map(each => (
          <option key={each.id} value={each.id}>
            {each.context ? `${each.label} · ${each.context}` : each.label}
          </option>
        ))}
      </select>
      {table && count !== undefined ? <span className="ad-writes-count">{t(`${count} 個入口`, `${count} entries`)}</span> : null}
    </label>
  )
}

const roleWords = (): Partial<Record<Role, string>> => ({
  data: t('資料物件', 'Data object'),
  utility: t('工具類別', 'Utility'),
  store: t('資料庫', 'Database'),
  external: t('外部服務', 'External service'),
})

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
        {t('參與者', 'Participants')} ({reached.filter(each => each.shown).length}/{reached.length}) ▾
      </button>
      {open ? (
        <div className="ad-filter-panel" role="group" aria-label={t('要畫出的參與者', 'Participants to draw')}>
          <p className="ad-filter-hint">
            {t(
              '取消勾選的參與者寫成訊息下方的附註，它往下的呼叫改從呼叫它的參與者畫出。',
              'An unchecked participant becomes a note under its message, and the calls it makes are drawn from its caller.',
            )}
          </p>
          <ul>
            {reached.map(each => (
              <li key={each.key}>
                <label>
                  <input type="checkbox" checked={each.shown} onChange={event => set(each.key, event.target.checked)} />
                  <span className="ad-filter-name" title={each.label}>
                    {each.label}
                  </span>
                  {roleWords()[each.role] ? <span className="ad-filter-role">{roleWords()[each.role]}</span> : null}
                </label>
              </li>
            ))}
          </ul>
          <div className="ad-filter-actions">
            <button type="button" onClick={() => setOverrides(new Map([...overrides, ...reached.map(each => [each.key, true] as const)]))}>
              {t('全部顯示', 'Show all')}
            </button>
            <button type="button" onClick={() => setOverrides(new Map())} disabled={!overrides.size}>
              {t('還原預設', 'Reset')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

type Tab = 'summary' | 'class' | 'sequence' | 'architecture' | 'erd' | 'dataflow'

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

const noChanges = () => t('沒有變更', 'No changes')

/** The diagrams the side navigation offers, in its order, with what each shows. */
const diagrams: readonly {tab: Tab; label: string; detail: string}[] = [
  {
    tab: 'summary',
    get label() {
      return t('變更摘要', 'Change summary')
    },
    get detail() {
      return t('各層改了多少、哪些入口受影響', 'What changed at each layer, and the entries it reaches')
    },
  },
  {
    tab: 'architecture',
    get label() {
      return t('架構圖', 'Architecture')
    },
    get detail() {
      return t('專案、命名空間、型別', 'Projects, namespaces, types')
    },
  },
  {
    tab: 'class',
    get label() {
      return t('類別圖', 'Class')
    },
    get detail() {
      return t('一個型別與它的關係', 'A type and its relationships')
    },
  },
  {
    tab: 'sequence',
    get label() {
      return t('循序圖', 'Sequence')
    },
    get detail() {
      return t('從入口到資料庫的呼叫', 'Calls from an entry to the database')
    },
  },
  {
    tab: 'erd',
    label: 'ERD',
    get detail() {
      return t('資料表、欄位與關聯', 'Tables, columns and relations')
    },
  },
  {
    tab: 'dataflow',
    get label() {
      return t('資料流', 'Data flow')
    },
    get detail() {
      return t('入口的資料寫到哪些欄位', 'Which columns an entry writes')
    },
  },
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
  /** In a comparison, how much of each diagram changed; the summary is offered only then. */
  changes: Partial<Record<Tab, string>> | undefined
  /** Whether the model has tables, which the ERD and data flows need. */
  database: boolean
}) {
  return (
    <div className="ad-nav" role="tablist" aria-label={t('圖', 'Diagrams')} aria-orientation="vertical">
      {diagrams
        .filter(each => (database || (each.tab !== 'erd' && each.tab !== 'dataflow')) && (changes || each.tab !== 'summary'))
        .map(each => (
          <button key={each.tab} type="button" role="tab" aria-selected={tab === each.tab} onClick={() => setTab(each.tab)}>
            <span className="ad-nav-label">{each.label}</span>
            {changes?.[each.tab] ? (
              <span
                className="ad-nav-count"
                data-none={changes[each.tab] === noChanges() ? '' : undefined}
                data-change-hue={changes[each.tab] === noChanges() ? undefined : 'modified'}
              >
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
  speak(props.environment.locale)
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
  // A comparison opens on its summary; the summary goes when the comparison does.
  const [tab, setTab] = useState<Tab>(comparing ? 'summary' : 'architecture')
  const [comparedFor, setComparedFor] = useState(comparing)
  if (comparedFor !== comparing) {
    setComparedFor(comparing)
    if (comparing) setTab('summary')
    else if (tab === 'summary') setTab('architecture')
  }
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
  const [onlyUnused, setOnlyUnused] = useState(false)
  const [panels, setPanels] = usePanels()
  const setPanel = (name: 'side' | 'detail', change: Partial<{width: number; hidden: boolean}>) =>
    setPanels(current => ({...current, [name]: {...current[name], ...change}}))
  const unusedTypes = useMemo(() => types.filter(type => code.unusedTypes.has(type.id)).length, [types, code])
  const [chosen, setChosen] = useState<string | null>(null)
  const [allMembers, setAllMembers] = useState(false)
  const [dimUnused, setDimUnused] = useState(true)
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
        (!onlyUnused || code.unusedTypes.has(type.id)) &&
        (!words || `${type.label} ${placeOf(type) ?? ''}`.toLowerCase().includes(words)),
    )
  }, [types, changedTypes, typeScope, typeQuery, onlyUnused, code])
  const focus = (chosen && code.types.has(chosen) ? chosen : listedTypes[0]?.id) ?? null
  const classDrawn = useMemo(() => {
    if (tab !== 'class' || !focus) return undefined
    const made = focusDiagram(code, focus, {comparing, allMembers, dimUnused})
    return made ? {...made, rendered: renderClassDiagram(made.diagram)} : undefined
  }, [tab, code, focus, comparing, allMembers, dimUnused])
  const unusedShown = (classDrawn?.unused ?? 0) > 0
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
  // The table the entry lists are narrowed to, by the entries whose flow writes it.
  const [writesTo, setWritesTo] = useState<string | null>(null)
  const tableWriters = useMemo(
    () => (writesTo && database.tables.has(writesTo) ? new Set(entriesWritingTable(flows, database, movements, writesTo)) : undefined),
    [writesTo, flows, database, movements],
  )
  const tablesByName = useMemo(
    () => [...database.tables.values()].sort((a, b) => a.label.localeCompare(b.label) || a.context.localeCompare(b.context)),
    [database],
  )
  const writesFilter = database.tables.size ? (
    <WritesFilter tables={tablesByName} table={tableWriters ? writesTo : null} setTable={setWritesTo} count={tableWriters?.size} />
  ) : null
  const listedEntries = useMemo(() => {
    const words = entryQuery.trim().toLowerCase()
    return flows.entries.filter(
      entry =>
        (!tableWriters || tableWriters.has(entry.id)) &&
        (!changedEntries || entryScope === 'all' || entry.changed) &&
        (!words || `${entry.ownerLabel}.${entry.label} ${entry.detail ?? ''}`.toLowerCase().includes(words)),
    )
  }, [flows, changedEntries, entryScope, entryQuery, tableWriters])
  const entry = (entryChosen && flows.byId.has(entryChosen) ? entryChosen : listedEntries[0]?.id) ?? null
  // A method the reader started the sequence diagram from rather than an entry, named by its type.
  const startedFrom =
    entry && !flows.entries.some(each => each.id === entry)
      ? {
          name: `${labelOf.get(flows.owner.get(entry) ?? '') ?? ''}.${labelOf.get(entry) ?? entry}`,
          changed: flows.byId.get(entry)?.status !== 'unchanged',
        }
      : undefined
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
  const level =
    scope.level === 'projects' ? t('專案', 'projects') : scope.level === 'project' ? t('命名空間', 'namespaces') : t('型別', 'types')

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
  const summary = useMemo(
    () => (tab === 'summary' && comparing ? summarize(code, structure, database, flows) : undefined),
    [tab, comparing, code, structure, database, flows],
  )
  const changes: Partial<Record<Tab, string>> | undefined = comparing
    ? {
        architecture: changedProjects ? t(`${changedProjects} 個專案`, `${changedProjects} projects`) : noChanges(),
        class: changedTypes ? t(`${changedTypes} 個型別`, `${changedTypes} types`) : noChanges(),
        sequence: changedEntries ? t(`${changedEntries} 個入口`, `${changedEntries} entries`) : noChanges(),
        erd: changedTables ? t(`${changedTables} 張表`, `${changedTables} tables`) : noChanges(),
        dataflow: changedEntries ? t(`${changedEntries} 個入口`, `${changedEntries} entries`) : noChanges(),
      }
    : undefined

  // What the shown tab draws, for the host: its boxes, and those drawn changed or joined by a changed line.
  const drawn = useMemo(() => {
    if (tab === 'summary') {
      if (!summary) return undefined
      const entries = Object.values(summary.entries).flat()
      const layers = [summary.projects, summary.namespaces, summary.types, summary.members, summary.tables, summary.columns]
      const cards = layers.filter(layer => layer !== undefined)
      const changed = cards.filter(layer => ('changed' in layer ? layer.changed : layer.added + layer.modified + layer.removed) > 0)
      return {items: cards.length + entries.length, changes: changed.length + entries.length}
    }
    if (tab === 'class') return classDrawn ? drawnSize(classDrawn.diagram.types, classDrawn.diagram.relationships) : undefined
    if (tab === 'sequence') return sequenceDrawn ? drawnSize(sequenceDrawn.diagram.participants) : undefined
    if (tab === 'architecture') {
      return architectureDrawn ? drawnSize(architectureDrawn.diagram.components, architectureDrawn.diagram.connections) : undefined
    }
    if (tab === 'erd') return erdDrawn?.drawn ? drawnSize(erdDrawn.drawn.diagram.entities, erdDrawn.drawn.diagram.relationships) : undefined
    return flowMade ? drawnSize(flowMade.diagram.nodes, flowMade.diagram.flows) : undefined
  }, [tab, summary, classDrawn, sequenceDrawn, architectureDrawn, erdDrawn, flowMade])
  // Nothing drawn yet (a tab still choosing, or with nothing to draw) is a picture of nothing.
  useDrawnPart(drawn ?? {items: 0, changes: 0})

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
  // A type's or table's whole name and where it is, floated over a diagram's card.
  const nameOfSubject = (id: string | undefined): {name: string; detail?: string | undefined} | undefined => {
    if (!id) return undefined
    const type = code.types.get(id)
    if (type) {
      const namespace = typeof type.data.namespace === 'string' ? type.data.namespace : undefined
      return {name: type.label, detail: [namespace, placeOf(type)].filter(Boolean).join(' · ') || undefined}
    }
    const table = database.tables.get(id)
    return table ? {name: table.label, detail: table.context || undefined} : undefined
  }
  const namesIn = (cards: ReadonlyMap<string, string>) => (card: string) => nameOfSubject(cards.get(card))
  const pickCard = (cards: ReadonlyMap<string, string>) => (card: string | null) => {
    const type = card ? cards.get(card) : undefined
    if (type) pick(type)
  }
  const detail = pickedType ? (
    <TypeDetail
      type={pickedType}
      comparing={comparing}
      place={
        [
          String(pickedType.data.project).endsWith('.csproj') ? placeOf(pickedType) : '',
          typeof pickedType.data.namespace === 'string' ? pickedType.data.namespace : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined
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
        sequence: member =>
          (flows.steps.has(member) || flows.dispatches.has(member)) && !(tab === 'sequence' && entry === member)
            ? () => {
                setTab('sequence')
                setEntryChosen(member)
              }
            : undefined,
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
      writersOfTable={() => {
        setTab('sequence')
        setEntryScope('all')
        setEntryQuery('')
        setWritesTo(pickedTable.id)
        setEntryChosen(null)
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
      if (found) return `${found.ownerLabel}.${found.label}`
      return id && labelOf.has(id) ? `${labelOf.get(flows.owner.get(id) ?? '') ?? ''}.${labelOf.get(id)}` : undefined
    }
    const name =
      where.tab === 'class'
        ? where.chosen && code.types.get(where.chosen)?.label
        : where.tab === 'sequence' || where.tab === 'dataflow'
          ? entryName(where.entryChosen)
          : where.tab === 'erd'
            ? where.tableChosen === null
              ? t('全部資料表', 'All tables')
              : where.tableChosen && database.tables.get(where.tableChosen)?.label
            : where.tab === 'architecture'
              ? trailOf(where.scope).at(-1)?.label
              : undefined
    return name ? t(`${diagram}：${name}`, `${diagram}: ${name}`) : diagram
  }
  const backButton = previousPlace ? (
    <button type="button" className="ad-back" onClick={goBack} title={t('回到上一個畫面', 'Back')}>
      ← {describe(previousPlace)}
    </button>
  ) : null

  if (!types.length) {
    return (
      <div className="ad-empty" data-projections-content="">
        {t(
          '這份抽取結果沒有型別：類別圖和循序圖需要 code model（code-model/v0）。',
          'This extraction has no types: the class and sequence diagrams need a code model (code-model/v0).',
        )}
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
      <div
        className="ad-view"
        style={{
          height,
          gridTemplateColumns: [
            panels.side.hidden ? 'auto' : `${panels.side.width}px`,
            'minmax(0, 1fr)',
            ...(detail ? [panels.detail.hidden ? 'auto' : `${panels.detail.width}px`] : []),
          ].join(' '),
        }}
      >
        {panels.side.hidden ? (
          <Reveal edge="start" label={t('顯示左側清單', 'Show the list')} onShow={() => setPanel('side', {hidden: false})} />
        ) : null}
        <aside className="ad-side" hidden={panels.side.hidden}>
          <ResizeHandle
            edge="end"
            label={t('左側清單的寬度', 'Width of the list')}
            width={panels.side.width}
            {...limits.side}
            onResize={width => setPanel('side', {width})}
          />
          <button
            type="button"
            className="ad-hide"
            data-edge="start"
            onClick={() => setPanel('side', {hidden: true})}
            title={t('隱藏左側清單', 'Hide the list')}
          >
            ‹ {t('隱藏', 'Hide')}
          </button>
          <FailedParts parts={failed} />
          <DiagramNav tab={tab} setTab={setTab} changes={changes} database={database.tables.size > 0} />
          {tab === 'class' ? (
            <nav className="ad-types" aria-label={t('型別', 'Types')}>
              <ListHeading
                comparing={comparing}
                changed={changedTypes}
                total={types.length}
                noun={t('型別', 'types')}
                scope={typeScope}
                setScope={setTypeScope}
                query={typeQuery}
                setQuery={setTypeQuery}
              />
              {unusedTypes ? (
                <button type="button" className="ad-unused-filter" aria-pressed={onlyUnused} onClick={() => setOnlyUnused(!onlyUnused)}>
                  {t(`只看可能未被引用的（${unusedTypes}）`, `Only possibly unreferenced (${unusedTypes})`)}
                </button>
              ) : null}
              {listedTypes.length ? (
                <ul>
                  {listedTypes.map(type => (
                    <li key={type.id}>
                      <button
                        type="button"
                        className="ad-type"
                        aria-pressed={type.id === focus}
                        data-change={comparing && type.changed ? (type.status === 'unchanged' ? 'modified' : type.status) : undefined}
                        data-unused={code.unusedTypes.has(type.id) ? '' : undefined}
                        onClick={() => choose(type.id)}
                      >
                        <span className="ad-type-name" title={type.label}>
                          <Name text={type.label} />
                          {code.unusedTypes.has(type.id) ? (
                            <span className="ad-unused-tag" title={t('沒有其他型別引用它', 'No other type refers to it')}>
                              {t('未被引用？', 'Unreferenced?')}
                            </span>
                          ) : null}
                        </span>
                        <span className="ad-type-place">
                          {[placeOf(type), comparing ? changeNote(type) : undefined].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ad-none">{t('沒有符合的型別。', 'No types match.')}</p>
              )}
            </nav>
          ) : tab === 'architecture' ? (
            <nav className="ad-types" aria-label={level}>
              <ol className="ad-trail" aria-label={t('位置', 'Location')}>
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
                        <Name text={child.label} />
                      </span>
                      <span className="ad-type-place" title={child.detail}>
                        {[
                          scope.level === 'namespace' ? child.detail : t(`${child.types} 個型別`, `${child.types} types`),
                          'type' in child.drill ? t('在類別圖查看', 'View in the class diagram') : undefined,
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
            <nav className="ad-types" aria-label={t('入口', 'Entries')}>
              <ListHeading
                comparing={comparing}
                changed={changedEntries}
                total={flows.entries.length}
                noun={t('入口', 'entries')}
                scope={entryScope}
                setScope={setEntryScope}
                query={entryQuery}
                setQuery={setEntryQuery}
              >
                {writesFilter}
              </ListHeading>
              {startedFrom ? (
                <div className="ad-started">
                  <p className="ad-detail-sub">{t('從這個方法開始', 'Started from this method')}</p>
                  <button
                    type="button"
                    className="ad-type"
                    aria-pressed="true"
                    data-change={comparing && startedFrom.changed ? 'modified' : undefined}
                  >
                    <span className="ad-type-name" title={startedFrom.name}>
                      <Name text={startedFrom.name} />
                    </span>
                  </button>
                  <button type="button" className="ad-inline" onClick={() => setEntryChosen(null)}>
                    {t('回到入口清單', 'Back to the entries')}
                  </button>
                </div>
              ) : null}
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
                          <Name text={`${each.ownerLabel}.${each.label}`} />
                        </span>
                        <span className="ad-type-place" title={each.detail}>
                          {[entryWords()[each.kind], each.detail].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ad-none">
                  {flows.entries.length
                    ? tableWriters?.size === 0
                      ? t('沒有入口的流程寫入這張表。', "No entry's flow writes this table.")
                      : t('沒有符合的入口。', 'No entries match.')
                    : t(
                        '這份抽取結果沒有入口：入口來自合併的 feature model。',
                        'This extraction has no entries: they come from a merged feature model.',
                      )}
                </p>
              )}
            </nav>
          ) : tab === 'erd' ? (
            <nav className="ad-types" aria-label={t('資料表', 'Tables')}>
              <button type="button" className="ad-type" aria-pressed={erdFocus === null} onClick={() => setTableChosen(null)}>
                <span className="ad-type-name">{t('全部資料表', 'All tables')}</span>
                <span className="ad-type-place">
                  {comparing ? t('只列鍵欄位與有變更的欄位', 'Key and changed columns only') : t('只列鍵欄位', 'Key columns only')}
                </span>
              </button>
              <ListHeading
                comparing={comparing}
                changed={changedTables}
                total={tables.length}
                noun={t('資料表', 'tables')}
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
                          <Name text={each.label} />
                        </span>
                        <span className="ad-type-place">
                          {[each.context.replace(/DbContext$/u, ''), t(`${each.columns.length} 個欄位`, `${each.columns.length} columns`)]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ad-none">{t('沒有符合的資料表。', 'No tables match.')}</p>
              )}
            </nav>
          ) : tab === 'dataflow' ? (
            <nav className="ad-types" aria-label={t('寫入資料的入口', 'Entries that write data')}>
              <ListHeading
                comparing={comparing}
                changed={comparing ? flowEntries.filter(each => each.changed).length : 0}
                total={dataflows?.size ?? 0}
                noun={t('寫入資料的入口', 'entries that write data')}
                scope={entryScope}
                setScope={setEntryScope}
                query={entryQuery}
                setQuery={setEntryQuery}
              >
                {writesFilter}
              </ListHeading>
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
                          <Name text={`${each.ownerLabel}.${each.label}`} />
                        </span>
                        <span className="ad-type-place" title={each.detail}>
                          {[entryWords()[each.kind], each.detail].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ad-none">
                  {dataflows?.size
                    ? tableWriters?.size === 0
                      ? t('沒有入口的流程寫入這張表。', "No entry's flow writes this table.")
                      : t('沒有符合的入口。', 'No entries match.')
                    : t('沒有入口的流程把資料寫進資料表。', "No entry's flow writes data to a table.")}
                </p>
              )}
            </nav>
          ) : null}
        </aside>
        <section className="ad-diagram" aria-label={diagrams.find(each => each.tab === tab)?.label} data-projections-content="">
          {tab === 'summary' && summary ? (
            <SummaryView
              summary={summary}
              back={backButton}
              links={{
                architecture: () => {
                  setTab('architecture')
                  setScope({level: 'projects'})
                  setChildScope('changed')
                },
                class: () => {
                  setTab('class')
                  setTypeScope('changed')
                },
                erd: () => {
                  setTab('erd')
                  setTableScope('changed')
                  setTableChosen(null)
                },
                entry: id => {
                  setTab('sequence')
                  setEntryScope('changed')
                  setEntryChosen(id)
                },
              }}
            />
          ) : null}
          {tab === 'class' && classDrawn ? (
            <DiagramPane
              back={backButton}
              rendered={classDrawn.rendered}
              edges={classDrawn.diagram.relationships}
              centre="t0"
              select={cardIn(classDrawn.typeOf, picked)}
              onPick={pickCard(classDrawn.typeOf)}
              nameOf={namesIn(classDrawn.typeOf)}
              controls={
                <>
                  {classDrawn.hidden || allMembers ? (
                    <button type="button" aria-pressed={allMembers} onClick={() => setAllMembers(!allMembers)}>
                      {allMembers
                        ? t('只顯示變更的成員', 'Show changed members only')
                        : t(`顯示未變更的 ${classDrawn.hidden} 個成員`, `Show ${classDrawn.hidden} unchanged members`)}
                    </button>
                  ) : null}
                  {unusedShown ? (
                    <button type="button" aria-pressed={dimUnused} onClick={() => setDimUnused(!dimUnused)}>
                      {t(`淡化 ${classDrawn.unused} 個可能未使用的成員`, `Dim ${classDrawn.unused} possibly unused members`)}
                    </button>
                  ) : null}
                </>
              }
              hint={t('點卡片可以看它的關係，或切換成焦點', 'Click a card to see its relationships, or to focus on it')}
              legend={
                <Legend
                  lines={classLines}
                  kinds={new Set(classDrawn.diagram.relationships.map(each => each.kind))}
                  comparing={comparing}
                  dimmed={dimUnused && unusedShown}
                />
              }
              actions={card => {
                const type = classDrawn.typeOf.get(card)
                if (!type) return null
                return type === focus ? (
                  <span className="ad-actions-note">{t('目前的焦點', 'In focus')}</span>
                ) : (
                  <button type="button" onClick={() => refocus(type)}>
                    {t('設為焦點', 'Focus on it')}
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
              nameOf={namesIn(sequenceDrawn.typeOf)}
              controls={
                <>
                  {sequenceDrawn.reached.length ? (
                    <ParticipantFilter reached={sequenceDrawn.reached} overrides={overrides} setOverrides={setOverrides} />
                  ) : null}
                  {sequenceDrawn.truncated ? (
                    <span className="ad-note">
                      {t(
                        `只畫出前 ${sequenceDrawn.diagram.messages.length} 則呼叫`,
                        `Only the first ${sequenceDrawn.diagram.messages.length} calls are drawn`,
                      )}
                    </span>
                  ) : null}
                </>
              }
              hint={t('點參與者可以看它的呼叫，或到類別圖查看', 'Click a participant to see its calls, or view it in the class diagram')}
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
                    {t('在類別圖查看', 'View in the class diagram')}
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
              nameOf={card => {
                const drill = architectureDrawn.drill.get(card)
                if (!drill) return undefined
                if ('type' in drill) return nameOfSubject(drill.type)
                return drill.scope.level === 'namespace'
                  ? {name: drill.scope.namespace, detail: drill.scope.project}
                  : drill.scope.level === 'project'
                    ? {name: drill.scope.project}
                    : undefined
              }}
              controls={
                <>
                  {scope.level !== 'projects' ? (
                    <button
                      type="button"
                      onClick={() => follow({scope: trailOf(scope).at(-2)!.scope})}
                      title={t('回到上一層', 'Up a level')}
                    >
                      ← {trailOf(scope).at(-2)!.label}
                    </button>
                  ) : null}
                  {[
                    architectureDrawn.rest
                      ? t(`${architectureDrawn.rest} 個${level}併成「其他」`, `${architectureDrawn.rest} ${level} merged into "Other"`)
                      : '',
                    architectureDrawn.thinned
                      ? t(
                          `省略 ${architectureDrawn.thinned} 條呼叫較少的線`,
                          `${architectureDrawn.thinned} lines with fewer calls left out`,
                        )
                      : '',
                    architectureDrawn.omitted
                      ? t(`${architectureDrawn.omitted} 條線放不下`, `${architectureDrawn.omitted} lines don't fit`)
                      : '',
                  ]
                    .filter(Boolean)
                    .map(text => (
                      <span key={text} className="ad-note">
                        {text}
                      </span>
                    ))}
                </>
              }
              hint={t('點元件可以往下一層，或到類別圖查看', 'Click a component to go a level down, or view it in the class diagram')}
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
                    {'type' in drill ? t('在類別圖查看', 'View in the class diagram') : t('進入', 'Open')}
                  </button>
                )
              }}
            />
          ) : null}
          {tab === 'sequence' && sequenceDrawn && !('rendered' in sequenceDrawn) ? (
            <p className="ad-none">
              {t(
                '從這裡出發沒有呼叫其他型別、外部服務或資料庫。',
                'Nothing from here calls another type, an outside service or the database.',
              )}
              {sequenceDrawn.reached.some(each => !each.shown) ? (
                <button
                  type="button"
                  className="ad-inline"
                  onClick={() => setOverrides(new Map([...overrides, ...sequenceDrawn.reached.map(each => [each.key, true] as const)]))}
                >
                  {t('顯示隱藏的參與者', 'Show hidden participants')} ({sequenceDrawn.reached.filter(each => !each.shown).length})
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
              nameOf={namesIn(erdTables)}
              controls={
                erdDrawn.drawn?.rest ? (
                  <span className="ad-note">
                    {t(`另有 ${erdDrawn.drawn.rest} 張相關的表沒有畫出`, `${erdDrawn.drawn.rest} related tables not drawn`)}
                  </span>
                ) : null
              }
              hint={t(
                '點資料表可以看它的欄位、寫入它的入口，或以它為中心',
                'Click a table to see its columns and the entries that write it, or to center on it',
              )}
              actions={card => {
                const table = erdTables.get(card)
                if (!table || table === erdFocus) return null
                return (
                  <button type="button" onClick={() => setTableChosen(table)}>
                    {t('以它為中心', 'Center on it')}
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
              nameOf={namesIn(flowMade.subjectOf)}
              controls={
                <>
                  {[
                    flowMade.folded
                      ? t(`${flowMade.folded} 個型別或資料表併成「其他」`, `${flowMade.folded} types or tables merged into "Other"`)
                      : '',
                    flowMade.backward
                      ? t(
                          `省略 ${flowMade.backward} 條往回的資料流（例如填回應）`,
                          `${flowMade.backward} backward flows left out (filling a response, for example)`,
                        )
                      : '',
                    dataflowDrawn.omitted ? t(`${dataflowDrawn.omitted} 條線放不下`, `${dataflowDrawn.omitted} lines don't fit`) : '',
                  ]
                    .filter(Boolean)
                    .map(text => (
                      <span key={text} className="ad-note">
                        {text}
                      </span>
                    ))}
                </>
              }
              hint={t(
                '線上是搬移的欄位，多個時寫數量；點型別或資料表看細節',
                'Lines name the columns moved, or their count; click a type or table for details',
              )}
              actions={card => {
                const subject = flowMade.subjectOf.get(card)
                if (!subject) return null
                return database.tables.has(subject) ? (
                  <button type="button" onClick={() => showTable(subject)}>
                    {t('在 ERD 查看', 'View in the ERD')}
                  </button>
                ) : code.types.has(subject) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTab('class')
                      choose(subject)
                    }}
                  >
                    {t('在類別圖查看', 'View in the class diagram')}
                  </button>
                ) : null
              }}
            />
          ) : null}
          {tab === 'dataflow' && dataflows && !flowMade ? (
            <p className="ad-none">
              {t('選一個入口，這裡會畫出它的資料寫到哪些欄位。', 'Choose an entry to draw which columns its data is written to.')}
            </p>
          ) : null}
        </section>
        {detail && panels.detail.hidden ? (
          <Reveal edge="end" label={t('顯示細節', 'Show the details')} onShow={() => setPanel('detail', {hidden: false})} />
        ) : null}
        {detail && !panels.detail.hidden ? (
          <div className="ad-detail-wrap">
            <ResizeHandle
              edge="start"
              label={t('細節欄的寬度', 'Width of the details')}
              width={panels.detail.width}
              {...limits.detail}
              onResize={width => setPanel('detail', {width})}
            />
            <button
              type="button"
              className="ad-hide"
              data-edge="end"
              onClick={() => setPanel('detail', {hidden: true})}
              title={t('隱藏細節，選取保留', 'Hide the details; the selection stays')}
            >
              {t('隱藏', 'Hide')} ›
            </button>
            {detail}
          </div>
        ) : null}
      </div>
    </SavingContext>
  )
}
