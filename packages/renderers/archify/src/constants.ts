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
/** How many type relationships the analysis lists for the step of a cycle shown. */
export const analysisStepEdgeLimit = 100
/** The most nodes a cycle is drawn as a ring for; a longer one tangles, and its steps' list reads better. */
export const analysisRingLimit = 5
/** The ring's height for three or more nodes, in its own units (its width follows its nodes' names). */
export const analysisRingHeight = 240
/** The ring's height for two nodes side by side, with room for the two arrows' bends between them. */
export const analysisRingPairHeight = 100
/** The room between two nodes side by side, for their two arrows and counts. */
export const analysisRingPairGap = 140
/** The room around the ring's outermost nodes. */
export const analysisRingMargin = 8
/** How far from the ring's centre its nodes sit, across and down, for three or more. */
export const analysisRingRadiusX = 150
export const analysisRingRadiusY = 80
/** A node's box: its height, the room either side of its name, and an estimate of a monospaced character's width. */
export const analysisRingNodeHeight = 26
export const analysisRingNodePadding = 10
export const analysisRingCharWidth = 7.2
/** The most characters of a name a node's box holds before it is cut short. */
export const analysisRingLabelChars = 22
/** How far a step's arrow bends from the straight line, so a step and its way back stay apart. */
export const analysisRingBend = 26
/** How many of a cycle's other members the analysis lists under it; a large set says how many more there are. */
export const analysisMemberLimit = 60
/** A method of this many lines or more is long. */
export const longMethodLines = 50
/** A method that gained this many lines, or calls this many more methods, grew enough to be told in a comparison. */
export const grownLinesMin = 10
export const grownCallsMin = 3
/** A method with this many ways through it or more is complex; one that gained this many more grew in a comparison. */
export const complexMethodBranches = 10
export const grownBranchesMin = 3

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
/**
 * A participant's column width, the room around the columns, and the smallest the diagram is drawn, in px. Archify
 * spreads the columns across the width, so the floor stays near two columns': wider, a two-participant sequence stood
 * its lifelines far apart and ran off the view at its readable scale.
 */
export const columnWidth = 210
export const sequenceMargin = 100
export const minSequenceWidth = 560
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

// erd-groups.ts

/** A table this many other tables refer to stands apart in the overview, its lines left undrawn. */
export const erdHubReferrers = 8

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
/** Each panel's width in a narrow window (`narrowWindow`) while the reader hasn't set one, so the diagram keeps room. */
export const narrowPanelWidths = {side: 224, detail: 288}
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

// entry-detail.tsx
/** How many of the calls to and from an inspected card the entry's details list, each way. */
export const entryCallLimit = 8

// pane-zoom.ts
/**
 * The smallest scale a diagram fitted to its width is shown at, Archify's smallest text (9px) still at 8px; below it,
 * it scrolls.
 */
export const readableScale = 0.9
/**
 * The size, in screen pixels, a diagram's usual text must reach at its readable scale: a diagram set small (a
 * sequence's 9-unit messages) opens larger than `readableScale` until its text is this big.
 */
export const readableTextPx = 11

// panels.tsx
/** The widest window still narrow: the details give their column to the diagram while they have nothing to show. */
export const narrowWindow = 1200
/**
 * The room kept above a diagram for controls floating over the view's top, in pixels: none, now the zoom sits in the
 * bar above the view rather than over it.
 */
export const floatReserve = 0

// sequence-labels.ts
/** The most items a note under a message names on its one line before saying how many more. */
export const noteItemLimit = 2

// entry-changes.ts
/** How early a reviewer looks at an entry, lowest first; `direct` and below count as changed directly. */
export const riskRanks = {removed: 0, resigned: 1, added: 2, direct: 3, through: 4, none: 5} as const
/** The most changes an entry's details list in each of its groups before saying how many more. */
export const entryChangeLimit = 12

// signature-pieces.ts
/** The most token pairs a signature diff compares; past it, the before and after are shown whole. */
export const signatureDiffLimit = 40000

// review-queue.ts
/** The most changes the change summary's "look at these first" names before saying how many more. */
export const reviewQueueLimit = 8

// jump.ts
/** How many places just visited the empty find box offers. */
export const recentLimit = 5

// architecture-detail.tsx

/** How many of what a scope holds its details list before saying how many more the list beside the diagram has. */
export const architectureChildLimit = 12

/** How many components up the screens look for a routed one that renders or calls an unrouted component. */
export const screenSearchDepth = 6

/** How often Driftmap's own page hands what it recorded to the app's diagnostic log. */
export const diagnosticsFlushMs = 5000

/** How often the page records how much memory its scripts hold. */
export const diagnosticsMemoryMs = 30_000

/** The shortest stall of the page's thread, or answer to an input, worth a line in the diagnostic log. */
export const diagnosticsSlowMs = 100

/** The most entries the page keeps waiting for the app, so a page that stalls endlessly fills no memory. */
export const diagnosticsQueued = 400
