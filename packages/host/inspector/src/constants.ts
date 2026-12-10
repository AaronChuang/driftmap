// The inspector's named sizes, thresholds, limits and timings (docs/maintainers/linting.md#rules-of-our-own), grouped
// by the module that uses them.

// app/extraction-progress.tsx

/** Milliseconds in a second, for the extraction clock that ticks and counts in seconds. */
export const msPerSecond = 1000
/** Seconds in a minute, for showing a duration as m:ss. */
export const secondsPerMinute = 60

// viewer/compare.tsx

/** How many commits the compare picker's timeline lists. */
export const timelineLength = 30
/** How many bookmarks the compare picker offers as shortcuts. */
export const bookmarkShortcuts = 3
/** Characters of a commit hash shown as its short name, and the fewest a typed prefix needs to name one. */
export const shortHashLength = 7
/** CSS px between the compare button and the picker under it. */
export const pickerGap = 4
/** The compare picker's place before its button is measured, CSS px from the top and the right edge. */
export const pickerTop = 44
export const pickerEdge = 8
