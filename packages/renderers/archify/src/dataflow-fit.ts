// Fitting a data-flow diagram for Archify: shorter flow labels first, then leaving out the flows it can't route.
import {dataflowOmitLimit} from './constants.js'
import {counted, shortened} from './dataflow-labels.js'
import type {DataflowDiagram} from './dataflow.js'

/**
 * Draws a data-flow diagram with `render`, made to fit: its flow labels as written, then each a single name or a
 * count, then counts alone; then, while Archify reports a flow crossing a node or a label overlapping, that flow is
 * left out. Throws what is left when nothing more can be left out.
 */
export function fitDataflow(diagram: DataflowDiagram, render: (diagram: DataflowDiagram) => string): {svg: string; omitted: number} {
  let last: unknown
  for (const relabel of [(label: string) => label, shortened, counted]) {
    const current = {...diagram, flows: diagram.flows.map(flow => ({...flow, label: relabel(flow.label)}))}
    try {
      return {svg: render(structuredClone(current)), omitted: 0}
    } catch (error) {
      last = error
    }
  }
  const current = {...diagram, flows: diagram.flows.map(flow => ({...flow, label: counted(flow.label)}))}
  for (let omitted = 1; omitted <= dataflowOmitLimit; omitted++) {
    const index = flowToDrop(last, current.flows)
    if (index < 0) break
    current.flows.splice(index, 1)
    try {
      return {svg: render(structuredClone(current)), omitted}
    } catch (error) {
      last = error
    }
  }
  throw last
}

/** The flow Archify's complaint names: one crossing a node, else the last with a label that overlaps; -1 for none. */
function flowToDrop(error: unknown, flows: DataflowDiagram['flows']): number {
  const messages = ((error as {archifyDiagnostics?: {message?: string}[]}).archifyDiagnostics ?? []).map(each => each.message ?? '')
  const crossing = messages.map(message => /id "([^"]+)" "[^"]+" -> "[^"]+" crosses node/u.exec(message)?.[1]).find(Boolean)
  if (crossing) return flows.findIndex(flow => flow.id === crossing)
  const label = messages.map(message => /^Labels? "[^"]+"(?: and "([^"]+)" overlap| overlaps node)/u.exec(message)).find(Boolean)
  const overlapping = label ? (label[1] ?? /^Labels? "([^"]+)"/u.exec(label[0])?.[1]) : undefined
  return overlapping ? flows.findLastIndex(flow => flow.label === overlapping) : -1
}
