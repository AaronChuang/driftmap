// Archify's named sizes, thresholds, limits and timings, grouped by the module that uses them.

// architecture.ts

/** At most this many inner and outer boxes, and lines: Archify routes every line clear of every box. */
export const innerLimit = 12
export const outerLimit = 6
export const lineLimit = 24

// architecture-drawing.ts

/** How many drawn architecture diagrams are kept per model, the least recently drawn going first. */
export const drawingMemory = 24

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

// relations-panel.tsx

/** How many related types each side of the relations panel lists before the reader asks for all of them. */
export const relationsLimit = 12

// jump.ts

// analysis.ts

/** How many methods, types or namespaces each of the analysis's lists holds. */
export const analysisLimit = 20
/** How many cycles of a level the analysis lists. */
export const analysisCycleLimit = 50
/** How many type relationships the analysis lists under each step of a cycle. */
export const analysisViaLimit = 5
/** A method of this many lines or more is long. */
export const longMethodLines = 50
/** A method that gained this many lines, or calls this many more methods, grew enough to be told in a comparison. */
export const grownLinesMin = 10
export const grownCallsMin = 3

/** How many names ⌘K lists for a query. */
export const jumpLimit = 50
/** How well a name matches a query, best first: whole, at its start, at a word in it, anywhere, only where it is. */
export const matchRank = {whole: 0, start: 1, word: 2, inside: 3, place: 4} as const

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

// sequence-model.ts, sequence.ts

/** How deep a sequence diagram follows calls, and how many messages it draws at most. */
export const sequenceDepth = 10
export const sequenceMessageLimit = 80
/** Where steps without a call order go: after every call, in the extraction's order. */
export const lateStepOrder = 1e6
/** How many members a check for a changed flow looks at, at most. */
export const flowChangeLimit = 5000

// sequence.ts

/** Where the first message is, how far apart messages are, and the room under the last, in px. */
export const firstMessageY = 160
export const messageSpacing = 34
export const diagramFoot = 90
/** A participant's column width, the room around the columns, and the smallest the diagram is drawn, in px. */
export const columnWidth = 210
export const sequenceMargin = 100
export const minSequenceWidth = 920
export const minSequenceHeight = 480
/** How far a bar starts above its first message and ends below its last: the entry's, and the others', in px. */
export const rootBarLead = 8
export const barLead = 4
export const rootBarTail = 8
export const barTail = 6

// sequence-labels.ts

/** About how many characters of a note fit on a line between two lifelines, how tall a line is, and the room around it. */
export const noteLineCharacters = 36
export const noteLineHeight = 11
export const notePadding = 6
/** The longest a message label and a statement's label are before they are clipped. */
export const messageLabelLength = 48
export const sqlLabelLength = 40

// sequence-fit.ts

/** How many times a participant's name is shortened before Archify's complaint is thrown. */
export const fitParticipantAttempts = 40
/** How many characters each shortening takes off a participant's name. */
export const labelTrim = 2

// dataflow.ts, dataflow-nodes.ts

/** The data-flow stages by index, from where data comes in to the tables it lands in. */
export const dataflowStages = {source: 0, processing: 1, entities: 2, tables: 3} as const
/** Archify places at most five rows in a stage. */
export const dataflowRows = 5

// dataflow-labels.ts

/** Archify's stage band is 168 wide: the widest a node is drawn, its default width, and the room around its label, in px. */
export const nodeWidest = 150
export const nodeDefaultWidth = 112
export const nodeLabelPadding = 28
/** Where wide (CJK) characters start, and how wide a wide and a narrow character are in a node's label, in px. */
export const cjkStart = 0x2e80
export const wideCharWidth = 13
export const narrowCharWidth = 7
/** A flow label wider than this, in px, is shown as a count. */
export const flowNameWidth = 84

// dataflow-fit.ts

/** How many flows are left out, one at a time, before Archify's complaint is thrown. */
export const dataflowOmitLimit = 10

// erd-layout.ts

/** At most this many tables in a row of the focus diagram, and in the overview. */
export const erdRowLimit = 5
export const erdOverviewColumns = 6

// source.ts

/** Above this many line pairs, a declaration's diff shows the whole Before removed and the whole After added. */
export const diffPairLimit = 4_000_000

// export.ts

/** Above this sum of red, green and blue (half of 765), text reads as light, so a diagram is saved on a dark background. */
export const lightTextSum = 382
/** The longest a saved diagram's file name stem is. */
export const fileNameLength = 180

// file.tsx

/** The most lines a file is read to: the host's limit for one read. */
export const mostFileLines = 2000

// minimap.tsx

/** The minimap's largest size, in px. */
export const minimapSize = {width: 200, height: 150}
/** The share of the diagram in view above which the minimap adds nothing: nearly all of it is on screen already. */
export const minimapUselessShare = 0.6

// panels.tsx

/** Each panel's width before the reader drags it, and how narrow and how wide it can be dragged, in px. */
export const panelWidths = {side: 256, detail: 352}
export const panelLimits = {side: {min: 160, max: 480}, detail: {min: 240, max: 720}} as const
/** How far an arrow key moves a panel's edge, and with Shift, in px. */
export const resizeStep = 16
export const resizeStepLarge = 48

// summary-view.tsx

/** The most affected entries of one kind listed before "show all". */
export const summaryFirstShown = 12

// detail.tsx, table-detail.tsx

/** How many entries a detail panel lists before "show all". */
export const detailListFirst = 5

// pane-zoom.ts, pane-toolbar.tsx

/** How far a diagram can be zoomed out and in. */
export const minimumScale = 0.1
export const maximumScale = 3
/** How much each zoom step scales the diagram. */
export const zoomStep = 1.25
/** How much one unit of wheel movement zooms, exponentially. */
export const wheelZoomRate = 0.002
/** The least a mouse wheel's notch moves, in pixels: Chromium and WebView2 move 100 a notch. */
export const wheelNotch = 50
/** Room around the diagram inside the scroller: its padding and a little air, in px. */
export const paneMargin = 32
/** The least room above a card a new diagram is scrolled to, in px. */
export const centreMinTop = 16
/** Scale as a percentage. */
export const percent = 100

// pane-drag.ts, pane.tsx

/** How far the pointer moves, in px, before a press on the diagram is a drag rather than a click. */
export const dragThreshold = 4
/** Where a card's floated name sits from the pointer, in px. */
export const floatingOffset = {x: 14, y: 18}

// pane-actions.tsx

/** A selected card nearer the top than this, in px, floats its actions below it rather than above. */
export const actionsFlipAbove = 48

// pane-save.ts

/** How long "Could not save" shows, in milliseconds. */
export const saveFailedShownMs = 2500

// view-state.ts

/** How many places back the view remembers. */
export const historyLimit = 50

// archify/render.ts

/** How many times a class diagram's overlapping labels are moved or left out before Archify's complaint is shown. */
export const clearLabelAttempts = 8

/** How often Driftmap's own page asks the viewer server how far a running extraction has got, in milliseconds. */
export const pollMs = 700

/** Milliseconds in a second, for an extraction part's time in seconds. */
export const millisecondsPerSecond = 1000

/** How many characters of a commit's hash name it in Driftmap's own page. */
export const shortCommit = 7

/** How long Driftmap's own page waits before watching the working tree again after the server didn't answer, in ms. */
export const watchRetryMs = 2000

/**
 * A part that took less than this, in milliseconds, most likely came from the cache rather than its extractor: a large
 * project's cached extraction still takes a second or more to read back.
 */
export const cachedPartMs = 2000
