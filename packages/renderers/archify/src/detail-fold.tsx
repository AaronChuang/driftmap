// A section of the details beside the diagram that the reader can fold away; which ones are folded is kept for the
// next visit where the page may use storage.
import {useState, type ReactNode} from 'react'

const storageKey = 'driftmap.archify.folded'

/** The sections folded on the last visit; none when the page can't read storage. */
function folded(): Set<string> {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage.getItem(storageKey) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter(each => typeof each === 'string') : [])
  } catch {
    return new Set()
  }
}

function keep(name: string, open: boolean) {
  const sections = folded()
  if (open) sections.delete(name)
  else sections.add(name)
  try {
    globalThis.localStorage.setItem(storageKey, JSON.stringify([...sections]))
  } catch {
    // A sandboxed page may have no storage: the folds then last for this visit only.
  }
}

/** A section under its heading, open unless the reader folded it. */
export function Fold({name, heading, label, children}: {name: string; heading: ReactNode; label: string; children: ReactNode}) {
  const [open, setOpen] = useState(() => !folded().has(name))
  return (
    <details
      className="ad-fold"
      aria-label={label}
      open={open}
      onToggle={event => {
        const now = event.currentTarget.open
        if (now === open) return
        setOpen(now)
        keep(name, now)
      }}
    >
      <summary className="ad-detail-heading">{heading}</summary>
      {children}
    </details>
  )
}
