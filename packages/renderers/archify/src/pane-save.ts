// Saving an Archify diagram as an image: the whole diagram, at twice its size, on the view's background.
import {use, useEffect, useState, type RefObject} from 'react'
import {saveFailedShownMs} from './constants.js'
import {SavingContext, backgroundOf, diagramPng, fileName} from './export.js'

export type SaveState = 'saving' | 'failed' | undefined

/** How the pane saves its diagram, where the host can save files: what it is doing, and starting it. */
export function useSavePng(
  stage: RefObject<HTMLDivElement | null>,
  scroller: RefObject<HTMLDivElement | null>,
  size: {width: number; height: number} | undefined,
): {state: SaveState; save: () => void} | undefined {
  const saving = use(SavingContext)
  const [state, setState] = useState<SaveState>()
  useEffect(() => {
    if (state !== 'failed') return undefined
    const timer = setTimeout(() => setState(undefined), saveFailedShownMs)
    return () => clearTimeout(timer)
  }, [state])
  if (!saving || !size) return undefined
  const save = () => {
    const svg = stage.current?.querySelector('.ad-canvas svg')
    if (!(svg instanceof SVGSVGElement)) return
    setState('saving')
    diagramPng(svg, size.width, size.height, backgroundOf(scroller.current ?? svg))
      .then(bytes => saving.save(fileName([saving.name], 'png'), bytes))
      // The page saves it and says how that went (a download, or the desktop app's note).
      .then(
        () => setState(undefined),
        () => setState('failed'),
      )
  }
  return {state, save}
}
