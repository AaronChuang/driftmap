/**
 * Feature slices of a joined feature model (`feature-model`): from an entry point, the calls that reach what
 * changed and what it leads to, the data copied between members on the way, and the columns it writes. Pure functions
 * over the model's rows, so the view and the tests share them.
 */
export * from './declaration.js'
export * from './effects.js'
export * from './flow.js'
export * from './graph.js'
export * from './reach.js'
export * from './slices.js'
