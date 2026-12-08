import type {InspectorDefinitionList} from '../types.js'

type Definition = InspectorDefinitionList['definitions'][number]

/** Renderers that draw the review diagrams people read first (architecture, class and sequence diagrams). */
const reviewRenderers = new Set(['archify'])

/**
 * The definitions in the order projection menus list them: those a review renderer draws first, then the rest marked
 * `advanced` (raw extractions and single-aspect views). Without a review projection, every definition keeps its place
 * and none is marked.
 */
export function projectionGroups(definitions: readonly Definition[]): {definition: Definition; advanced: boolean}[] {
  const review = (definition: Definition) => typeof definition.renderer === 'string' && reviewRenderers.has(definition.renderer)
  if (!definitions.some(review)) return definitions.map(definition => ({definition, advanced: false}))
  return [
    ...definitions.filter(review).map(definition => ({definition, advanced: false})),
    ...definitions.filter(definition => !review(definition)).map(definition => ({definition, advanced: true})),
  ]
}
