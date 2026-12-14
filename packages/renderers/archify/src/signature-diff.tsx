// A signature before and after a change, word by word: what it lost struck through, what it gained marked, the rest
// as it was, so a changed parameter stands out of a long signature instead of the reader comparing two lines.
import {signaturePieces} from './signature-pieces.js'
import {t} from './words.js'

/** A piece of the signature: struck through when only the before has it, marked when only the after has it. */
function Piece({text, change}: {text: string; change?: 'added' | 'removed' | undefined}) {
  // A part of the change, in its hue: `data-change-hue`, so the row around it keeps its own change mark.
  if (change === 'removed') return <del data-change-hue="removed">{text}</del>
  if (change === 'added') {
    return <ins data-change-hue="added">{text}</ins>
  }
  return <span>{text}</span>
}

export function SignatureDiff({before, after}: {before: string; after: string}) {
  return (
    <code className="ad-signature-diff" aria-label={t(`簽章從 ${before} 改成 ${after}`, `Signature from ${before} to ${after}`)}>
      {signaturePieces(before, after).map((piece, index) => (
        <Piece key={`${String(index)}-${piece.text}`} text={piece.text} change={piece.change} />
      ))}
    </code>
  )
}
