// The feature slices as a tab of the view: they keep their own selection, which a click on an item they draw makes, as
// a host's frame would for them.
import {useEffect, useRef, useState} from 'react'
import type {RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from '../accepts.js'
import {FeatureSliceView} from './view.js'

/** The controls a click on an item leaves to themselves. */
const controls = 'button, a[href], input, select, textarea, summary, label'

/** What the tab shows: the view's model and comparison, and the members its scope holds. */
type Props = Pick<RendererProps<typeof accepts>, 'model' | 'comparing' | 'requestSource'> & {
  inside?: ((member: string) => boolean) | undefined
}

export function SlicesPane({model, comparing, requestSource, inside}: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // An item's element selects it, or clears it when it is selected; the background clears the selection.
  useEffect(() => {
    const element = box.current
    if (!element) return undefined
    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest(controls)) return
      const id = event.target.closest('[data-entity-id]')?.getAttribute('data-entity-id') ?? null
      setSelected(current => (id !== null && current === id ? null : id))
    }
    element.addEventListener('click', click)
    return () => element.removeEventListener('click', click)
  }, [])
  return (
    <div className="ad-slices" ref={box}>
      <FeatureSliceView
        model={model}
        comparing={comparing}
        selectedId={selected}
        onSelect={setSelected}
        requestSource={requestSource}
        inside={inside}
      />
    </div>
  )
}
