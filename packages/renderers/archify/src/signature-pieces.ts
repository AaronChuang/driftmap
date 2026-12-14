// A signature before and after a change, word by word: the tokens kept, and those only the before or the after has.
import {signatureDiffLimit} from './constants.js'

/** A piece of either signature: kept, or only in the before (`removed`) or the after (`added`). */
export interface Piece {
  text: string
  change?: 'added' | 'removed' | undefined
}

/** A signature's words and the punctuation between them, each its own piece. */
const tokens = (text: string) => text.split(/([\s,()<>[\]{}:?=|&]+)/u).filter(Boolean)

/** The pieces of `before` turned into `after`, by their longest common run of tokens. */
export function signaturePieces(before: string, after: string): Piece[] {
  const a = tokens(before)
  const b = tokens(after)
  // Past the limit the table grows too large to be worth it: the whole of each, one struck and one marked.
  if (a.length * b.length > signatureDiffLimit) {
    return [{text: before, change: 'removed'}, {text: ' → '}, {text: after, change: 'added'}]
  }
  const common = Array.from({length: a.length + 1}, () => Array.from({length: b.length + 1}, () => 0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = common[i] ?? []
      row[j] = a[i] === b[j] ? (common[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(common[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const pieces: Piece[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      pieces.push({text: a[i] ?? ''})
      i++
      j++
    } else if (j < b.length && (i >= a.length || (common[i]?.[j + 1] ?? 0) >= (common[i + 1]?.[j] ?? 0))) {
      pieces.push({text: b[j] ?? '', change: 'added'})
      j++
    } else {
      pieces.push({text: a[i] ?? '', change: 'removed'})
      i++
    }
  }
  return pieces
}
