// The feature slices tab: the entries a change reaches, and from the one chosen, its flow, the data it fills and what it
// writes.
import {useMemo, useState} from 'react'
import {useDrawnPart, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from '../accepts.js'
import {DataColumn} from './data-column.js'
import {EffectsColumn} from './effects-column.js'
import {EntriesNav} from './entries-nav.js'
import {emptyText, linksOf, listItems, sliceOf} from './entry-list.js'
import {FlowColumn} from './flow-column.js'
import type {Mark} from './labels.js'
import {t} from '../words.js'
import {rowsOf} from './rows.js'
import {buildGraph, changedMembers, dataGroups, effects, entriesOf, flowTree, slices, slicesInside, type Graph} from './slice.js'
/** An item picked in the slices: its ID, and where the flow shows it when it shows it more than once (`Step.key`). */
export interface Picked {
  id: string
  at: string | null
}

/** What the slices read: the model and comparison the view presents, and the item picked in them. */
interface Props {
  model: RendererProps<typeof accepts>['model']
  comparing: boolean
  selected: Picked | null
  onSelect: (picked: Picked | null) => void
  /** Whether a member lies in the view's scope, when the scope leaves some out. */
  inside?: ((member: string) => boolean) | undefined
}

export function FeatureSliceView(props: Props) {
  const {model, comparing, selected, inside} = props
  const graph: Graph = useMemo(
    () => buildGraph(rowsOf(model.entities, model.entityRow), rowsOf(model.relationships, model.entityRow)),
    [model],
  )
  const changed = useMemo(() => (comparing ? changedMembers(graph) : new Set<string>()), [graph, comparing])
  // A comparison without changes has no slices; every entry with nothing changed would only be noise.
  const every = useMemo(() => (comparing && !changed.size ? [] : slices(graph, changed)), [graph, changed, comparing])
  const allEntries = useMemo(() => entriesOf(graph), [graph])
  const all = useMemo(() => (inside ? slicesInside(every, inside) : every), [every, inside])
  const entries = useMemo(() => (inside ? allEntries.filter(entry => inside(entry.id)) : allEntries), [allEntries, inside])
  // In a comparison, the list is the affected entries or, to follow any flow, every entry.
  const [scope, setScope] = useState<'affected' | 'all'>('affected')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  // The entries folded to a sliver, for the columns to have the room.
  const [entriesHidden, setEntriesHidden] = useState(false)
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
  // The item clicked stands out; the same member elsewhere in the flow, and what its data flows into or out of, less so.
  const mark = (id: string, at?: string): Mark | undefined => {
    if (!selected) return undefined
    if (id === selected.id) return (at ?? null) === selected.at ? 'picked' : 'same'
    return links.get(selected.id)?.has(id) ? 'linked' : undefined
  }
  const name = (id: string | null) => (id ? (graph.nodes.get(id)?.name ?? id) : '')
  const choose = (key: string) => {
    setChosen(key)
    // The code panel shows the selection of the slice it was made in.
    props.onSelect(null)
  }

  const outside = affected ? !all.length && every.length > 0 : !entries.length && allEntries.length > 0
  const empty = emptyText(comparing, changed.size, outside)
  if (!allEntries.length && !every.length) {
    return (
      <div className="fs-empty" data-projections-content="">
        {empty}
      </div>
    )
  }

  return (
    <div className="fs-view" data-entries={entriesHidden ? 'hidden' : undefined}>
      {entriesHidden ? (
        <button
          type="button"
          className="fs-entries-show"
          title={t('顯示入口清單', 'Show the entries')}
          aria-label={t('顯示入口清單', 'Show the entries')}
          onClick={() => setEntriesHidden(false)}
        >
          »
        </button>
      ) : (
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
          onHide={() => setEntriesHidden(true)}
        />
      )}
      {slice ? (
        <div className="fs-columns" data-projections-content="">
          <FlowColumn
            graph={graph}
            slice={slice}
            steps={steps}
            mark={mark}
            name={name}
            onReacher={id => {
              setScope('all')
              setQuery('')
              choose(id)
            }}
          />
          <DataColumn graph={graph} groups={groups} mark={mark} name={name} />
          <EffectsColumn written={written} mark={mark} name={name} />
        </div>
      ) : (
        <div className="fs-empty" data-projections-content="">
          {empty}
        </div>
      )}
    </div>
  )
}
