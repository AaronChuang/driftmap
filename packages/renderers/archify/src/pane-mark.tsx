// A frame around the card the reader is looking for, apart from the selection: it shows where a type is drawn without
// picking it, and brings it into view.
import {useLayoutEffect, useRef, useState, type RefObject} from 'react'
import type {Rendered} from './archify/render.js'
import {t} from './words.js'

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** Where the marked card is in the diagram's coordinates; none while no card is marked or drawn. */
function useMarkBox(stage: RefObject<HTMLDivElement | null>, mark: string | undefined, scale: number, rendered: Rendered): Box | null {
  const [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    const card = mark ? stage.current?.querySelector(`[data-node-id=${JSON.stringify(mark)}]`) : null
    if (!stage.current || !card) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the frame sits on the card, whose place only layout knows.
      setBox(null)
      return
    }
    const origin = stage.current.getBoundingClientRect()
    const at = card.getBoundingClientRect()
    setBox({left: at.left - origin.left, top: at.top - origin.top, width: at.width, height: at.height})
  }, [stage, mark, scale, rendered])
  return box
}

/** The frame on the marked card, scrolled into view each time another card is marked. */
export function MarkFrame({
  stage,
  mark,
  scale,
  rendered,
}: {
  stage: RefObject<HTMLDivElement | null>
  mark: string | undefined
  scale: number
  rendered: Rendered
}) {
  const box = useMarkBox(stage, mark, scale, rendered)
  const frame = useRef<HTMLDivElement>(null)
  const shown = box !== null
  useLayoutEffect(() => {
    if (shown) frame.current?.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'smooth'})
  }, [mark, shown])
  if (!box) return null
  return (
    <div
      ref={frame}
      className="ad-mark"
      aria-hidden="true"
      title={t('你在下方關係清單點的型別在這裡', 'The type picked in the relationships below is here')}
      style={{left: box.left, top: box.top, width: box.width, height: box.height}}
    />
  )
}
