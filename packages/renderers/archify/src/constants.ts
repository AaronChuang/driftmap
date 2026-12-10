// Archify's named sizes, thresholds, limits and timings, grouped by the module that uses them.

// architecture.ts

/** At most this many inner and outer boxes, and lines: Archify routes every line clear of every box. */
export const innerLimit = 12
export const outerLimit = 6
export const lineLimit = 24

// architecture-model.ts

/** How many trailing parts of a namespace name it: `Shop.Api.Services` reads `Api.Services`. */
export const namespaceLabelParts = 2

// architecture-layout.ts

/** An architecture box's height, and the room between its rows and columns before spreading, in px. */
export const boxHeight = 64
export const baseLayerGap = 110
export const baseColumnGap = 64
/** The most boxes in one row. */
export const layerWidth = 6
/** Where the first row starts: its left margin and its top, in px. */
export const diagramMargin = 40
export const diagramTop = 80
/** A box's narrowest width, and what its label and sublabel take per character and around them, in px. */
export const minBoxWidth = 150
export const labelCharWidth = 7.4
export const sublabelCharWidth = 5.5
export const boxPadding = 48

// architecture-fit.ts

/** How far apart the boxes are spread on each try at routing every line clear of them. */
export const fitSpacings = [1, 1.8, 2.6]
/** How many times one spacing is tried, dropping labels or lines that don't fit. */
export const fitAttempts = 12
