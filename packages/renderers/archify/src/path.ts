// What a reader traces on a diagram: the shortest way along its lines from one card to another, and the cards near one.

/** A line between two cards, in the direction it is drawn. */
export interface Line {
  from: string
  to: string
}

/** A way from one card to another: its cards in order, and whether it follows the lines' direction. */
export interface Route {
  cards: string[]
  /** `forward` follows every line as drawn; `backward` follows them all from the end back; `either` mixes the two. */
  direction: 'forward' | 'backward' | 'either'
}

/** The shortest way from `from` to `to` over `next`, breadth first; undefined when there is none. */
function shortest(from: string, to: string, next: ReadonlyMap<string, readonly string[]>): string[] | undefined {
  const previous = new Map<string, string | null>([[from, null]])
  const queue = [from]
  for (let at = 0; at < queue.length; at++) {
    const card = queue[at]!
    if (card === to) {
      const cards = [card]
      for (let step = previous.get(card); step; step = previous.get(step)) cards.unshift(step)
      return cards
    }
    for (const following of next.get(card) ?? []) {
      if (previous.has(following)) continue
      previous.set(following, card)
      queue.push(following)
    }
  }
  return undefined
}

function adjacency(lines: readonly Line[], ways: (line: Line) => [string, string][]): Map<string, string[]> {
  const next = new Map<string, string[]>()
  for (const line of lines) {
    for (const [a, b] of ways(line)) {
      if (a === b) continue
      const list = next.get(a) ?? []
      if (!list.includes(b)) list.push(b)
      next.set(a, list)
    }
  }
  return next
}

/**
 * The shortest way from `from` to `to` along `lines`: following the lines as drawn if it can (a call chain from a
 * controller to a table), else from `to` back to `from` the same way (`from` is reached by `to`), else over the lines in
 * either direction (two cards that both use a third).
 */
export function routeBetween(from: string, to: string, lines: readonly Line[]): Route | undefined {
  if (from === to) return {cards: [from], direction: 'forward'}
  const forward = shortest(
    from,
    to,
    adjacency(lines, line => [[line.from, line.to]]),
  )
  if (forward) return {cards: forward, direction: 'forward'}
  const backward = shortest(
    to,
    from,
    adjacency(lines, line => [[line.from, line.to]]),
  )
  if (backward) return {cards: backward.toReversed(), direction: 'backward'}
  const either = shortest(
    from,
    to,
    adjacency(lines, line => [
      [line.from, line.to],
      [line.to, line.from],
    ]),
  )
  return either ? {cards: either, direction: 'either'} : undefined
}

/** `card` and the cards a line joins it to. */
export function neighbourhood(card: string, lines: readonly Line[]): Set<string> {
  const near = new Set([card])
  for (const {from, to} of lines) {
    if (from === card) near.add(to)
    if (to === card) near.add(from)
  }
  return near
}

const quoted = (id: string) => JSON.stringify(id)

/**
 * A stylesheet that dims every card and line except `cards` and the lines between consecutive ones (in either
 * direction), and draws those lines in the accent colour.
 */
export function routeStyle(cards: readonly string[]): string {
  const keep = cards.map(id => `:not([data-node-id=${quoted(id)}])`).join('')
  const steps = cards.slice(1).flatMap((to, index) => {
    const from = cards[index]!
    return [`[data-edge-from=${quoted(from)}][data-edge-to=${quoted(to)}]`, `[data-edge-from=${quoted(to)}][data-edge-to=${quoted(from)}]`]
  })
  const others = steps.map(step => `:not(${step})`).join('')
  // Only the lines' own strokes: a stroke set on a line's group would reach its label's text and smear it.
  const drawn = steps.flatMap(step => [`.ad-canvas path${step}`, `.ad-canvas ${step} path`]).join(', ')
  return [
    `.ad-canvas [data-node-id]${keep}, .ad-canvas [data-edge-from]${others} { opacity: 0.15; }`,
    steps.length ? `${drawn} { stroke: var(--accent); stroke-width: 2.5px; }` : '',
  ].join('\n')
}
