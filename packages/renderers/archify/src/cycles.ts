// Dependency cycles in a graph: its strongly connected sets, and a shortest way around each, for the analysis tab.

/** A dependency between two of a level's nodes, and its status in a comparison (`unchanged` in one revision). */
export interface Link {
  from: string
  to: string
  status: string
}

/** Which revision a graph is of: the one shown, or a comparison's before or after. */
export type Side = 'now' | 'before' | 'after'

/** A cycle: the nodes of one strongly connected set, and a shortest way around it from its first node. */
export interface Cycle {
  /** The way around, its first node not repeated at the end: `[A, B, C]` reads A ⇒ B ⇒ C ⇒ A. */
  path: string[]
  /** Every node the cycle's set holds, which may be more than the path passes. */
  members: string[]
}

/** The graph of `links` as one revision has it: a comparison's before lacks what was added, its after what was removed. */
export function graphOf(links: readonly Link[], side: Side): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>()
  for (const {from, to, status} of links) {
    if ((side === 'before' && status === 'added') || (side === 'after' && status === 'removed')) continue
    const out = graph.get(from) ?? new Set<string>()
    out.add(to)
    graph.set(from, out)
    if (!graph.has(to)) graph.set(to, new Set())
  }
  return graph
}

/** The graph's strongly connected sets, by Tarjan's algorithm, iteratively so a deep call graph doesn't overflow. */
function connectedSets(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const sets: string[][] = []
  const work: {node: string; out: Iterator<string>}[] = []
  const visit = (node: string) => {
    index.set(node, index.size)
    low.set(node, index.size - 1)
    stack.push(node)
    onStack.add(node)
    work.push({node, out: (graph.get(node) ?? new Set<string>()).values()})
  }
  for (const root of graph.keys()) {
    if (index.has(root)) continue
    visit(root)
    while (work.length) {
      const top = work.at(-1)
      if (!top) break
      const step = top.out.next()
      if (!step.done) {
        const to = step.value
        if (!index.has(to)) visit(to)
        else if (onStack.has(to)) low.set(top.node, Math.min(low.get(top.node) ?? 0, index.get(to) ?? 0))
        continue
      }
      work.pop()
      const parent = work.at(-1)
      if (parent) low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(top.node) ?? 0))
      if (low.get(top.node) === index.get(top.node)) {
        const set: string[] = []
        let member: string | undefined
        do {
          member = stack.pop()
          if (member === undefined) break
          onStack.delete(member)
          set.push(member)
        } while (member !== top.node)
        sets.push(set)
      }
    }
  }
  return sets
}

/** The shortest way from `start` back to it within `members`, by breadth first. */
function shortestCycle(graph: ReadonlyMap<string, ReadonlySet<string>>, start: string, members: ReadonlySet<string>): string[] {
  const previous = new Map<string, string>()
  const queue = [start]
  // The array's iterator reads its length each step, so it also walks what is pushed while it runs.
  for (const node of queue) {
    for (const to of graph.get(node) ?? []) {
      if (!members.has(to)) continue
      if (to === start) {
        const path = [node]
        while (path[0] !== start) path.unshift(previous.get(path[0] ?? start) ?? start)
        return path
      }
      if (!previous.has(to)) {
        previous.set(to, node)
        queue.push(to)
      }
    }
  }
  return [start]
}

/** Every cycle of a graph: each strongly connected set of more than one node, or a node depending on itself. */
export function cyclesOf(graph: ReadonlyMap<string, ReadonlySet<string>>, order: (a: string, b: string) => number): Cycle[] {
  return connectedSets(graph)
    .filter(set => set.length > 1 || graph.get(set[0] ?? '')?.has(set[0] ?? '') === true)
    .map(set => {
      const members = set.toSorted(order)
      const start = members[0] ?? ''
      return {path: shortestCycle(graph, start, new Set(members)), members}
    })
    .toSorted((a, b) => b.members.length - a.members.length || order(a.path[0] ?? '', b.path[0] ?? ''))
}
