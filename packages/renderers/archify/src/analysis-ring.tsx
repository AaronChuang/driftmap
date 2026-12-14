// A small cycle drawn as a ring: its nodes around it, an arrow for each step with how many relationships it comes
// from, the step shown in the accent and the thinnest dashed. The steps' list beside it says the same in words, so
// the drawing is for the eye only.
import {
  analysisRingBend,
  analysisRingCharWidth,
  analysisRingHeight,
  analysisRingLabelChars,
  analysisRingMargin,
  analysisRingNodeHeight,
  analysisRingNodePadding,
  analysisRingPairGap,
  analysisRingPairHeight,
  analysisRingRadiusX,
  analysisRingRadiusY,
} from './constants.js'

interface Point {
  x: number
  y: number
}

interface Props {
  names: readonly string[]
  /** How many relationships each step (node i to node i + 1) comes from; none for a level whose steps have none. */
  counts: readonly number[] | undefined
  shown: number | undefined
  thinnest: number | undefined
}

/** A name short enough for its box. */
const clipped = (name: string) => (name.length > analysisRingLabelChars ? `${name.slice(0, analysisRingLabelChars - 1)}…` : name)

/** The drawing's height: two nodes side by side need only a band; more go around an ellipse. */
const heightOf = (count: number) => (count === 2 ? analysisRingPairHeight : analysisRingHeight)

/**
 * How far across from the centre the nodes sit, and the drawing's width: as wide as its nodes need, so a narrow column
 * scales it down only as far as it must, its names staying legible. Two nodes sit a gap apart; more, around an ellipse.
 */
function spanOf(count: number, widest: number): {radius: number; width: number} {
  const radius = count === 2 ? widest + analysisRingPairGap / 2 : analysisRingRadiusX
  return {radius, width: 2 * (radius + widest + analysisRingMargin)}
}

/** Where each node sits: two side by side, more around an ellipse from the top. */
function placesOf(count: number, radius: number, width: number): Point[] {
  const centre = {x: width / 2, y: heightOf(count) / 2}
  return Array.from({length: count}, (_, index) => {
    const angle = count === 2 ? Math.PI * (1 - index) : -Math.PI / 2 + (2 * Math.PI * index) / count
    return {x: centre.x + radius * Math.cos(angle), y: centre.y + analysisRingRadiusY * Math.sin(angle)}
  })
}

/** Where a line from a box's centre towards `toward` leaves the box. */
function edgeOfBox(centre: Point, halfWidth: number, toward: Point): Point {
  const dx = toward.x - centre.x
  const dy = toward.y - centre.y
  const halfHeight = analysisRingNodeHeight / 2
  const scale = Math.min(dx ? halfWidth / Math.abs(dx) : Infinity, dy ? halfHeight / Math.abs(dy) : Infinity)
  return {x: centre.x + dx * scale, y: centre.y + dy * scale}
}

/** A box's half width, from its label. */
const halfWidthOf = (label: string) => (label.length * analysisRingCharWidth + 2 * analysisRingNodePadding) / 2

/** The arrow of a step: bent to its right, so a step and its way back between the same two nodes stay apart. */
function arrowOf(from: Point, to: Point, fromHalf: number, toHalf: number) {
  const mid = {x: (from.x + to.x) / 2, y: (from.y + to.y) / 2}
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  const bend = {x: mid.x - ((to.y - from.y) / length) * analysisRingBend, y: mid.y + ((to.x - from.x) / length) * analysisRingBend}
  const start = edgeOfBox(from, fromHalf, bend)
  const end = edgeOfBox(to, toHalf, bend)
  // The curve's middle, where its count sits: a quadratic's point halfway along.
  const label = {x: ((start.x + end.x) / 2 + bend.x) / 2, y: ((start.y + end.y) / 2 + bend.y) / 2}
  return {d: `M ${start.x} ${start.y} Q ${bend.x} ${bend.y} ${end.x} ${end.y}`, label}
}

/** The state of a step's arrow, for its style. */
function stepState(index: number, shown: number | undefined, thinnest: number | undefined): string | undefined {
  if (index === shown) return 'shown'
  return index === thinnest ? 'thinnest' : undefined
}

export function CycleRing({names, counts, shown, thinnest}: Props) {
  const labels = names.map(clipped)
  const halves = labels.map(halfWidthOf)
  const {radius, width} = spanOf(names.length, Math.max(...halves))
  const places = placesOf(names.length, radius, width)
  const height = heightOf(names.length)
  return (
    <svg className="ad-ring" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <defs>
        <marker id="ad-ring-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M 0 0 L 8 4 L 0 8 z" className="ad-ring-head" />
        </marker>
        <marker id="ad-ring-head-shown" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M 0 0 L 8 4 L 0 8 z" className="ad-ring-head" data-shown="" />
        </marker>
      </defs>
      {places.map((from, index) => {
        const next = (index + 1) % places.length
        const to = places[next] ?? from
        const arrow = arrowOf(from, to, halves[index] ?? 0, halves[next] ?? 0)
        const count = counts?.[index]
        return (
          <g key={`step-${String(index)}`} className="ad-ring-step" data-state={stepState(index, shown, thinnest)}>
            <path d={arrow.d} markerEnd={index === shown ? 'url(#ad-ring-head-shown)' : 'url(#ad-ring-head)'} />
            {count === undefined ? null : (
              <text x={arrow.label.x} y={arrow.label.y} dominantBaseline="middle" textAnchor="middle">
                {count}
              </text>
            )}
          </g>
        )
      })}
      {places.map((place, index) => {
        const half = halves[index] ?? 0
        return (
          <g key={`node-${String(index)}`} className="ad-ring-node">
            <rect x={place.x - half} y={place.y - analysisRingNodeHeight / 2} width={half * 2} height={analysisRingNodeHeight} rx="4" />
            <text x={place.x} y={place.y} dominantBaseline="middle" textAnchor="middle">
              {labels[index]}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
