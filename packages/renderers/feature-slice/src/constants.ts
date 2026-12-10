// The feature slice renderer's named sizes, thresholds and limits, grouped by the module that uses them.

// slices.ts

/** How far a slice follows calls past what changed, toward the data it writes. */
export const downstreamDepth = 6
/** How far a slice follows calls from an entry when nothing changed (an extraction). */
export const wholeDepth = 6
/** A change reached from more than this share of the entries, and from at least `sharedMin` of them, is shared. */
export const sharedShare = 0.1
export const sharedMin = 5

// flow.ts

/** The most steps a flow tree lists. */
export const flowStepLimit = 400

// diff.ts

/** Above this many line pairs, the whole Before is shown removed and the whole After added. */
export const diffPairLimit = 4_000_000
