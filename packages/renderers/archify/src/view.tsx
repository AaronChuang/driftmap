import {useMemo, useReducer, useState, type ReactNode} from 'react'
import {useDrawnPart, useFrameSizing, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {childrenOf} from './architecture.js'
import {ArchitectureList, ArchitecturePane, useArchitectureTab, type ArchitectureTab} from './architecture-tab.js'
import {ClassList, ClassPane, useClassTab, type ClassTab} from './class-tab.js'
import {DataflowPane, FlowList, useDataflowTab, type DataflowTab} from './dataflow-tab.js'
import {DiagramNav, diagrams} from './diagram-nav.js'
import {drawnSize} from './drawn.js'
import {ErdPane, TableList, useErdTab, type ErdTab} from './erd-tab.js'
import {SavingContext} from './export.js'
import {FailedParts, failedParts} from './failed.js'
import {Reveal, ResizeHandle, limits, usePanels, type Panels} from './panels.js'
import {EntryList, SequencePane, useSequenceTab, writesFilter, type SequenceTab} from './sequence-tab.js'
import {SideDetail} from './side-detail.js'
import {summarize} from './summary.js'
import {SummaryView} from './summary-view.js'
import {useModels, type Models} from './view-models.js'
import {describePlace, navChanges, summaryDrawn} from './view-places.js'
import {cardIn, typePlace, type Cards, type PaneCommon} from './view-shared.js'
import {comparingChange, filtering, initialView, picking, viewReducer, type Change, type ViewState} from './view-state.js'
import {speak, t} from './words.js'

/** Every tab's lists and diagram, worked out for the state shown. */
interface Tabs {
  classes: ClassTab
  sequence: SequenceTab
  architecture: ArchitectureTab
  erd: ErdTab
  dataflow: DataflowTab
}

/**
 * The view's height: each column scrolls on its own, so it has a fixed one, the frame's, or the window's when the host
 * sizes the frame to its content.
 */
function viewHeight(sizing: ReturnType<typeof useFrameSizing>, viewport: RendererProps<typeof accepts>['viewport']): string {
  if (sizing !== 'content') return '100vh'
  return viewport ? `${viewport.height}px` : '80vh'
}

/** What the shown tab draws, for the host: its boxes, and those drawn changed or joined by a changed line. */
function drawnOf(state: ViewState, tabs: Tabs, summary: ReturnType<typeof summarize> | undefined) {
  const {classes, sequence, architecture, erd, dataflow} = tabs
  switch (state.tab) {
    case 'summary':
      return summary ? summaryDrawn(summary) : undefined
    case 'class':
      return classes.drawn ? drawnSize(classes.drawn.diagram.types, classes.drawn.diagram.relationships) : undefined
    case 'sequence':
      return sequence.drawn ? drawnSize(sequence.drawn.diagram.participants) : undefined
    case 'architecture':
      return architecture.drawn ? drawnSize(architecture.drawn.diagram.components, architecture.drawn.diagram.connections) : undefined
    case 'erd':
      return erd.drawn?.drawn ? drawnSize(erd.drawn.drawn.diagram.entities, erd.drawn.drawn.diagram.relationships) : undefined
    case 'dataflow':
      break
  }
  return dataflow.made ? drawnSize(dataflow.made.diagram.nodes, dataflow.made.diagram.flows) : undefined
}

/** How a diagram's cards are picked and named: by the type or table each stands for. */
function cardsOf({code, database}: Models, state: ViewState, go: (change: Change) => void): Cards {
  const nameOf: Cards['nameOf'] = id => {
    const type = id ? code.types.get(id) : undefined
    if (type) {
      const namespace = typeof type.data.namespace === 'string' ? type.data.namespace : undefined
      return {name: type.label, detail: [namespace, typePlace(type)].filter(Boolean).join(' · ') || undefined}
    }
    const table = id ? database.tables.get(id) : undefined
    return table ? {name: table.label, detail: table.context || undefined} : undefined
  }
  return {
    select: cards => cardIn(cards, state.picked),
    pick: cards => card => {
      const subject = card ? cards.get(card) : undefined
      if (subject) go(picking(subject))
    },
    names: cards => card => nameOf(cards.get(card)),
    nameOf,
  }
}

/** The list beside the diagram, for the tab shown. */
function SideList({
  tabs,
  models,
  comparing,
  state,
  go,
}: {
  tabs: Tabs
  models: Models
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
}) {
  const filter = writesFilter(tabs.sequence, state, models.database.tables.size > 0, go)
  switch (state.tab) {
    case 'class':
      return <ClassList tab={tabs.classes} code={models.code} comparing={comparing} state={state} go={go} />
    case 'architecture':
      return <ArchitectureList tab={tabs.architecture} comparing={comparing} state={state} go={go} />
    case 'sequence':
      return <EntryList tab={tabs.sequence} entries={models.flows.entries} comparing={comparing} state={state} go={go} filter={filter} />
    case 'erd':
      return <TableList tab={tabs.erd} comparing={comparing} state={state} go={go} />
    case 'dataflow':
      return (
        <FlowList tab={tabs.dataflow} writers={tabs.sequence.tableWriters} comparing={comparing} state={state} go={go} filter={filter} />
      )
    case 'summary':
      return null
  }
}

/** The summary's links into the diagrams, each opening it on what changed. */
const summaryLinks = (go: (change: Change) => void) => ({
  architecture: () => go(state => ({tab: 'architecture', scope: {level: 'projects'}, ...filtering('children', {scope: 'changed'})(state)})),
  class: () => go(state => ({tab: 'class', ...filtering('types', {scope: 'changed'})(state)})),
  erd: () => go(state => ({tab: 'erd', tableChosen: null, ...filtering('tables', {scope: 'changed'})(state)})),
  entry: (id: string) => go(state => ({tab: 'sequence', entryChosen: id, ...filtering('entries', {scope: 'changed'})(state)})),
})

/** The diagram of the tab shown, or the summary. */
function DiagramArea({
  tabs,
  models,
  summary,
  state,
  go,
  common,
}: {
  tabs: Tabs
  models: Models
  summary: ReturnType<typeof summarize> | undefined
  state: ViewState
  go: (change: Change) => void
  common: PaneCommon
}) {
  switch (state.tab) {
    case 'summary':
      return summary ? <SummaryView summary={summary} back={common.back} links={summaryLinks(go)} /> : null
    case 'class':
      return <ClassPane tab={tabs.classes} state={state} go={go} {...common} />
    case 'sequence':
      return <SequencePane tab={tabs.sequence} state={state} go={go} {...common} />
    case 'architecture':
      return <ArchitecturePane tab={tabs.architecture} state={state} go={go} {...common} />
    case 'erd':
      return <ErdPane tab={tabs.erd} go={go} {...common} />
    case 'dataflow':
      return <DataflowPane tab={tabs.dataflow} models={models} go={go} {...common} />
  }
}

/** The grid's columns: the list, the diagram, and the details where there are any, each hidden to a sliver. */
function columnsOf(panels: Panels, detail: boolean): string {
  return [
    panels.side.hidden ? 'auto' : `${panels.side.width}px`,
    'minmax(0, 1fr)',
    ...(detail ? [panels.detail.hidden ? 'auto' : `${panels.detail.width}px`] : []),
  ].join(' ')
}

export function ArchifyView(props: RendererProps<typeof accepts>) {
  speak(props.environment.locale)
  const {comparing} = props
  const failed = useMemo(() => failedParts(props.init), [props.init])
  const height = viewHeight(useFrameSizing(), props.viewport)
  const models = useModels(props.model, comparing)
  const [state, dispatch] = useReducer(viewReducer, comparing, initialView)
  const go = (change: Change) => dispatch({type: 'change', change})
  // A comparison opens on its summary; the summary goes when the comparison does.
  const [comparedFor, setComparedFor] = useState(comparing)
  if (comparedFor !== comparing) {
    setComparedFor(comparing)
    dispatch({type: 'change', change: comparingChange(comparing)})
  }
  const [panels, setPanels] = usePanels()
  const setPanel = (name: 'side' | 'detail', change: Partial<{width: number; hidden: boolean}>) =>
    setPanels(current => ({...current, [name]: {...current[name], ...change}}))

  const classes = useClassTab(models.code, comparing, state)
  const sequence = useSequenceTab(models, comparing, state)
  const architecture = useArchitectureTab(models.structure, comparing, state)
  const erd = useErdTab(models.database, comparing, state)
  const dataflow = useDataflowTab(models, comparing, state, sequence.listed)
  const tabs: Tabs = {classes, sequence, architecture, erd, dataflow}
  const {structure, code, database, flows} = models
  const changedProjects = useMemo(
    () => (comparing ? childrenOf(structure, {level: 'projects'}, comparing).filter(child => child.changed).length : 0),
    [structure, comparing],
  )
  const showsSummary = state.tab === 'summary' && comparing
  const summary = useMemo(
    () => (showsSummary ? summarize(code, structure, database, flows) : undefined),
    [showsSummary, code, structure, database, flows],
  )
  // Nothing drawn yet (a tab still choosing, or with nothing to draw) is a picture of nothing.
  useDrawnPart(drawnOf(state, tabs, summary) ?? {items: 0, changes: 0})
  const diagramName = diagrams.find(item => item.tab === state.tab)?.label ?? state.tab
  const saving = useMemo(
    () => ({save: props.saveFile, name: `${props.init.projection.title} - ${diagramName}`}),
    [props.saveFile, props.init.projection.title, diagramName],
  )

  if (!classes.types.length) {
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
  const previous = state.history.at(-1)
  const back: ReactNode = previous ? (
    <button type="button" className="ad-back" onClick={() => dispatch({type: 'back'})} title={t('回到上一個畫面', 'Back')}>
      ← {describePlace(models, previous, diagrams.find(each => each.tab === previous.tab)?.label ?? '')}
    </button>
  ) : null
  const picksSomething = state.picked !== null && (code.types.has(state.picked) || database.tables.has(state.picked))
  const detail = picksSomething ? (
    <SideDetail
      models={models}
      comparing={comparing}
      state={state}
      shown={{focus: classes.focus, entry: sequence.entry, table: erd.focus}}
      go={go}
      requestSource={props.requestSource}
    />
  ) : null
  const changes = comparing
    ? navChanges({projects: changedProjects, types: classes.changed, entries: sequence.changed, tables: erd.changed})
    : undefined
  return (
    <SavingContext value={saving}>
      <div className="ad-view" style={{height, gridTemplateColumns: columnsOf(panels, detail !== null)}}>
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
          <DiagramNav tab={state.tab} setTab={tab => go(() => ({tab}))} changes={changes} database={database.tables.size > 0} />
          <SideList tabs={tabs} models={models} comparing={comparing} state={state} go={go} />
        </aside>
        <section className="ad-diagram" aria-label={diagramName} data-projections-content="">
          <DiagramArea
            tabs={tabs}
            models={models}
            summary={summary}
            state={state}
            go={go}
            common={{back, comparing, cards: cardsOf(models, state, go)}}
          />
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
