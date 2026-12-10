import {useMemo, useState} from 'react'
import {useDrawnPart, useFrameSizing, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import {DataColumn} from './data-column.js'
import {EffectsColumn} from './effects-column.js'
import {EntriesNav} from './entries-nav.js'
import {emptyText, linksOf, listItems, sliceOf} from './entry-list.js'
import {FlowColumn} from './flow-column.js'
import {rowsOf, type Presented} from './rows.js'
import {SourcePanel} from './source-panel.js'
import {buildGraph, changedMembers, dataGroups, effects, entriesOf, flowTree, slices, type Graph} from './slice.js'
import {speak} from './words.js'

type Props = RendererProps<typeof accepts>

/**
 * The view's height: each column scrolls on its own, so it has a fixed one, the frame's, or the window's when the host
 * sizes the frame to its content.
 */
function viewHeight(sizing: ReturnType<typeof useFrameSizing>, viewport: Props['viewport']): string {
  if (sizing !== 'content') return '100vh'
  return viewport ? `${viewport.height}px` : '80vh'
}

export function FeatureSliceView(props: Props) {
  speak(props.environment.locale)
  const {model, comparing, selectedId, viewport} = props
  const height = viewHeight(useFrameSizing(), viewport)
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
  const affected = comparing && scope === 'affected'
  const items = useMemo(
    () => listItems({graph, affected, all, entries, affectedCount, query}),
    [graph, affected, all, entries, affectedCount, query],
  )
  const item = items.find(each => each.key === chosen) ?? items[0]
  const slice = useMemo(() => sliceOf(item, graph, changed), [item, graph, changed])
  // What the slice draws, for the host: each member and unused changed data once, the changed ones as changes.
  useDrawnPart(
    slice ? {items: slice.members.size + slice.data.length, changes: slice.changed.size + slice.data.length} : {items: 0, changes: 0},
  )
  const steps = useMemo(() => (slice ? flowTree(graph, slice) : []), [graph, slice])
  const groups = useMemo(() => (slice ? dataGroups(graph, slice) : []), [graph, slice])
  const written = useMemo(() => (slice ? effects(graph, slice) : {tables: [], statements: [], externals: []}), [graph, slice])
  const links = useMemo(
    () =>
      linksOf(
        groups.flatMap(group => group.lines.map(line => line.flow)),
        written,
      ),
    [groups, written],
  )
  const lit = (id: string) => selectedId !== null && (id === selectedId || (links.get(selectedId)?.has(id) ?? false))
  const name = (id: string | null) => (id ? (graph.nodes.get(id)?.name ?? id) : '')
  const selected = selectedId ? graph.nodes.get(selectedId) : undefined
  const choose = (key: string) => {
    setChosen(key)
    // The code panel shows the selection of the slice it was made in.
    props.onSelect(null)
  }

  const empty = emptyText(comparing, changed.size)
  if (!entries.length && !all.length) {
    return (
      <div className="fs-empty" data-projections-content="">
        {empty}
      </div>
    )
  }

  return (
    <div className="fs-view" style={{height}}>
      <EntriesNav
        comparing={comparing}
        scope={scope}
        affected={all.filter(each => each.kind === 'entry').length}
        total={entries.length}
        query={query}
        items={items}
        item={item}
        empty={empty}
        onScope={setScope}
        onQuery={setQuery}
        onChoose={choose}
      />
      {slice ? (
        <div className="fs-columns" data-projections-content="">
          <FlowColumn
            graph={graph}
            slice={slice}
            steps={steps}
            lit={lit}
            name={name}
            onReacher={id => {
              setScope('all')
              setQuery('')
              choose(id)
            }}
          />
          <DataColumn graph={graph} groups={groups} lit={lit} name={name} />
          <EffectsColumn written={written} lit={lit} name={name} />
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
