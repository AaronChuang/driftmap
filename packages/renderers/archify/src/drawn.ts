import type {DrawnSize} from '@githubnext/projections-renderer-sdk/protocol'

/** A box a diagram draws: its ID and, in a comparison, how it changed. */
interface Box {
  id: string
  change?: string | undefined
}

/** A line a diagram draws between two boxes, and how it changed. */
interface Line {
  from: string
  to: string
  change?: string | undefined
}

/**
 * What a diagram draws, as its host counts it (`drawn`): each box once, and as a change the boxes drawn changed or
 * joined by a changed line, which is read at the boxes it joins. Lines themselves aren't counted.
 */
export function drawnSize(boxes: readonly Box[], lines: readonly Line[] = []): DrawnSize {
  const joined = new Set(lines.flatMap(line => (line.change ? [line.from, line.to] : [])))
  return {items: boxes.length, changes: boxes.filter(box => (box.change ?? '') !== '' || joined.has(box.id)).length}
}
