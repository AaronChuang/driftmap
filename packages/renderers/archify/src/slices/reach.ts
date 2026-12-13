import {activeReads, edgeChange, EFFECTS, FLOW, isMember, memberIn, unchanged, type Graph} from './graph.js'

/** The members a comparison changed: changed members, the members whose calls or writes changed, and writers of changed columns. */
export function changedMembers(graph: Graph): Set<string> {
  const seeds = new Set<string>()
  for (const node of graph.nodes.values()) {
    if (node.kind === 'member' && !unchanged(node.status)) seeds.add(node.id)
  }
  for (const edge of graph.edges) {
    if (unchanged(edgeChange(edge))) continue
    if (EFFECTS.has(edge.kind) && isMember(graph, edge.from)) seeds.add(edge.from)
    if (edge.kind === 'assigns') {
      const where = memberIn(graph, edge)
      if (where) seeds.add(where)
    }
  }
  // A changed column or statement: the members that write or run it.
  for (const node of graph.nodes.values()) {
    if (unchanged(node.status)) continue
    if (node.kind === 'column') {
      for (const map of graph.incoming.get(node.id) ?? []) {
        if (map.kind !== 'maps') continue
        for (const write of graph.incoming.get(map.from) ?? []) if (write.kind === 'writes') seeds.add(write.from)
      }
    }
    if (node.kind === 'sql' || node.kind === 'external') for (const run of graph.incoming.get(node.id) ?? []) seeds.add(run.from)
  }
  return seeds
}

/** Members reachable from `starts` along `FLOW`, forward (callee-ward) or backward, within `depth` steps. */
export function reach(graph: Graph, starts: Iterable<string>, direction: 'forward' | 'backward', depth = Infinity): Set<string> {
  const seen = new Set<string>(starts)
  let frontier = [...seen]
  for (let step = 0; step < depth && frontier.length; step++) {
    const next: string[] = []
    for (const id of frontier) {
      const edges = direction === 'forward' ? graph.out.get(id) : graph.incoming.get(id)
      const others = (edges ?? []).filter(edge => FLOW.has(edge.kind)).map(edge => (direction === 'forward' ? edge.to : edge.from))
      others.push(...(direction === 'forward' ? activeReads(graph, id) : (graph.readers.get(id) ?? [])))
      for (const other of others) {
        if (!seen.has(other)) {
          seen.add(other)
          next.push(other)
        }
      }
    }
    frontier = next
  }
  return seen
}

/** The members that use each data member: read it (`data.reads`), write it, assign to or from it, or set it. */
export function users(graph: Graph): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  const addUse = (data: string, member: string | undefined) => {
    if (!member) return
    const set = map.get(data) ?? new Set<string>()
    set.add(member)
    map.set(data, set)
  }
  for (const node of graph.nodes.values()) {
    if (Array.isArray(node.data.reads)) for (const read of node.data.reads) if (typeof read === 'string') addUse(read, node.id)
  }
  for (const edge of graph.edges) {
    if (edge.kind === 'writes' || edge.kind === 'sets') addUse(edge.to, edge.from)
    else if (edge.kind === 'assigns') {
      const where = memberIn(graph, edge)
      addUse(edge.from, where)
      addUse(edge.to, where)
    }
  }
  return map
}
