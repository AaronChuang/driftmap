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

// type-edges.ts, focus-layout.ts

/** How strongly each relationship ties two types: the strongest one per direction is drawn, and scores the types around a focus. */
export const relationshipStrength = {inheritance: 4, realization: 3, association: 2, dependency: 1} as const

// class-diagram.ts

/** How many types a class diagram draws at most, its focus among them. */
export const classDiagramLimit = 10
/** How many public members a type around the focus lists when it touches none of the focus's. */
export const publicMembersShown = 5
/** How wide a type box may grow before its members wrap: most signatures fit on one line. */
export const typeMaxWidth = 520

// focus-layout.ts

/** The class diagram's grid: five columns, the focus in the middle, held types either side of it. */
export const focusRowLength = 5
export const focusColumn = 2
export const besideColumns = [1, 3]
/** Columns from the middle outward, the order a row's types take them in. */
export const outwardColumns = [2, 1, 3, 0, 4]
