// The feature slices as a tab of the view. A click on an item picks it there, where the flow shows it, and picks it in
// the view too: a member's type with the member, a table with the column, so the details beside show its code.
import {useEffect, useEffectEvent, useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from '../accepts.js'
import type {Models} from '../view-models.js'
import {picking, type Change} from '../view-state.js'
import {FeatureSliceView, type Picked} from './view.js'

/** The controls a click on an item leaves to themselves. */
const controls = 'button, a[href], input, select, textarea, summary, label'

/**
 * What picking a slice's item picks in the view: a type or table itself, a member's type with the member, a column's
 * table with the column; nothing for what the view doesn't know (an outside call), and the pick cleared for none.
 */
export function pickingItem(models: Pick<Models, 'code' | 'flows' | 'database'>, id: string | null): Change {
  return state => {
    if (id === null) return picking(null)(state)
    if (models.code.types.has(id) || models.database.tables.has(id)) return picking(id)(state)
    const owner = models.flows.owner.get(id)
    if (owner !== undefined && models.code.types.has(owner)) return {...picking(owner)(state), pickedMember: id}
    const table = models.database.tableOfColumn.get(id)
    return table === undefined ? {} : {...picking(table)(state), pickedColumn: id}
  }
}

/** What the tab shows: the view's model and comparison, the members its scope holds, and the way to pick in the view. */
type Props = Pick<RendererProps<typeof accepts>, 'model' | 'comparing'> & {
  inside?: ((member: string) => boolean) | undefined
  onPick: (id: string | null) => void
  /** The entry the view's list chose, which the slices follow, and the way to choose another. */
  entry: string | null
  onEntry: (id: string) => void
  /** The entries whose signature changed, which read re-signed rather than new. */
  resigned: ReadonlySet<string>
}

export function SlicesPane({model, comparing, inside, onPick, entry, onEntry, resigned}: Props) {
  const [selected, setSelected] = useState<Picked | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const pick = (picked: Picked | null) => {
    setSelected(picked)
    onPick(picked?.id ?? null)
  }
  // An item's element picks it where it is, or clears it when it is picked there; the background clears the pick.
  const onClick = useEffectEvent((event: MouseEvent) => {
    if (!(event.target instanceof Element) || event.target.closest(controls)) return
    const item = event.target.closest('[data-entity-id]')
    const id = item?.getAttribute('data-entity-id') ?? null
    const at = item?.getAttribute('data-occurrence') ?? null
    pick(id !== null && !(selected?.id === id && selected.at === at) ? {id, at} : null)
  })
  useEffect(() => {
    const element = box.current
    if (!element) return undefined
    const click = (event: MouseEvent) => onClick(event)
    element.addEventListener('click', click)
    return () => element.removeEventListener('click', click)
  }, [])
  return (
    <div className="ad-slices" ref={box}>
      <FeatureSliceView
        model={model}
        comparing={comparing}
        selected={selected}
        onSelect={pick}
        inside={inside}
        entry={entry}
        onEntry={onEntry}
        resigned={resigned}
      />
    </div>
  )
}
