import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject} from 'react'
import {ChevronDown, GitCompareArrows} from 'lucide-react'
import {ScopedRoot} from '@githubnext/projections-host/ui/components'
import type {InspectorApi} from '../client/api.js'
import {pickerEdge, pickerGap, pickerTop, timelineLength} from '../constants.js'
import type {InspectorPairs, InspectorRevision} from '../types.js'
import {day, find, letterOf, pointNote, shortcuts, shortName, shownMarks, toggledMarks, workingTree} from './compare-timeline.js'
import type {ViewerState} from './state.js'

/** What the person chose to compare, as `view/choose` takes it: a choice, or Before and After (After alone: one revision). */
export type CompareChoice = {choice: string} | {before?: string; after: string}

/**
 * The header's "what is compared" control: what is shown now, in words or as two revisions, which opens the picker.
 * `children` is the current comparison as the header draws it.
 */
export function CompareMenu({
  state,
  api,
  colorMode,
  onCompare,
  children,
}: {
  state: ViewerState
  api: InspectorApi
  colorMode: 'light' | 'dark'
  onCompare: (choice: CompareChoice) => void
  children: ReactNode
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="pi-viewer-compare pj:flex pj:min-w-0 pj:max-w-[55%] pj:shrink-0 pj:items-center pj:gap-1.5"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-dialog` : undefined}
        aria-label={`${state.compared ?? 'Current state'}, choose what to compare`}
        data-state={open ? 'open' : 'closed'}
        onClick={() => setOpen(value => !value)}
      >
        <GitCompareArrows aria-hidden="true" className="pi-viewer-compare-icon" />
        {children}
        <ChevronDown aria-hidden="true" className="pi-viewer-chevron" />
      </button>
      {open && state.projection && (
        <ComparePicker
          id={`${id}-dialog`}
          api={api}
          projection={state.projection}
          shown={state}
          trigger={trigger}
          colorMode={colorMode}
          onClose={() => setOpen(false)}
          onCompare={choice => {
            setOpen(false)
            onCompare(choice)
          }}
        />
      )}
    </>
  )
}

/**
 * The comparison picker: the choices that apply (the current state, your changes, the last commit, this branch, the
 * last release, bookmarks), then a timeline of the branch's latest commits and the working tree, where the person
 * marks a Before and an After, or one revision to show alone. Another local branch's history can be listed instead.
 */
function ComparePicker({
  id,
  api,
  projection,
  shown,
  trigger,
  colorMode,
  onClose,
  onCompare,
}: {
  id: string
  api: InspectorApi
  projection: string
  shown: ViewerState
  trigger: RefObject<HTMLButtonElement | null>
  colorMode: 'light' | 'dark'
  onClose: () => void
  onCompare: (choice: CompareChoice) => void
}) {
  const [pairs, setPairs] = useState<InspectorPairs | null | undefined>()
  const [branch, setBranch] = useState<string | undefined>()
  // The listed branch's history once it loads (null when it can't), so another branch shows nothing until its own does.
  const [loaded, setLoaded] = useState<{branch: string | undefined; revisions: readonly InspectorRevision[] | null}>()
  const revisions = loaded === undefined || loaded.branch !== branch ? undefined : loaded.revisions
  // The marked revisions by ref: the first marked, then the second; Before is whichever is older. Until the person
  // marks one, the pair shown is marked, once the timeline lists it.
  const [chosen, setMarks] = useState<string[]>()
  const marks = chosen ?? shownMarks(revisions, shown)
  useEffect(() => {
    const abort = new AbortController()
    api.pairs(projection, abort.signal).then(setPairs, () => {
      if (!abort.signal.aborted) setPairs(null)
    })
    return () => abort.abort()
  }, [api, projection])
  useEffect(() => {
    const abort = new AbortController()
    api.revisions(abort.signal, timelineLength, branch).then(
      list => setLoaded({branch, revisions: list.revisions}),
      () => {
        if (!abort.signal.aborted) setLoaded({branch, revisions: null})
      },
    )
    return () => abort.abort()
  }, [api, branch])
  // Oldest first, as a timeline reads; the working tree last.
  const timeline = useMemo(() => (revisions ? revisions.toReversed() : []), [revisions])
  const position = (ref: string) => timeline.findIndex(item => item.ref === ref)
  const ordered = marks.toSorted((a, b) => position(a) - position(b))
  const before = ordered.length === 2 ? find(timeline, ordered[0]) : undefined
  const after = find(timeline, ordered.at(-1))
  const mark = (ref: string) => setMarks(toggledMarks(marks, ref))

  const rail = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    if (rail.current) rail.current.scrollLeft = rail.current.scrollWidth
  }, [timeline])
  const [anchor, setAnchor] = useState<{top: number; end: number} | undefined>()
  useLayoutEffect(() => {
    const box = trigger.current?.getBoundingClientRect()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the picker sits under its button, whose place only layout knows.
    if (box) setAnchor({top: box.bottom + pickerGap, end: innerWidth - box.right})
  }, [trigger])
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const button = trigger.current
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>('button, select')?.focus())
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', keyDown)
    return () => {
      document.removeEventListener('keydown', keyDown)
      button?.focus()
    }
  }, [trigger, onClose])

  const branches = pairs?.branches ?? []
  const listed = branch ?? pairs?.head.branch ?? undefined
  const label = (revision: InspectorRevision) => `${shortName(revision)} ${revision.title}`
  return (
    <ScopedRoot colorMode={colorMode} className="pi-switcher-layer">
      <div
        role="presentation"
        className="pj:fixed pj:inset-0 pj:z-[90]"
        onMouseDown={event => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        <div
          ref={dialog}
          id={id}
          role="dialog"
          aria-modal="true"
          aria-label="Choose what to compare"
          className="pi-compare pj:fixed pj:flex pj:max-h-[min(36rem,80dvh)] pj:flex-col pj:gap-4 pj:overflow-y-auto pj:rounded-lg pj:border pj:bg-popover pj:p-4 pj:text-popover-foreground pj:shadow-pop pj:inset-shadow-bevel"
          style={{
            top: anchor?.top ?? pickerTop,
            right: Math.max(pickerEdge, anchor?.end ?? pickerEdge),
            width: 'min(52rem, calc(100vw - 16px))',
          }}
        >
          <section aria-labelledby={`${id}-quick`} className="pj:flex pj:flex-col pj:gap-2">
            <h2 id={`${id}-quick`} className="pj:m-0 pj:text-sm pj:font-semibold">
              What to compare
            </h2>
            {pairs === undefined ? (
              <p className="pj:m-0 pj:text-xs pj:text-muted-foreground">Reading the repository…</p>
            ) : (
              <ul className="pi-compare-shortcuts pj:m-0 pj:grid pj:list-none pj:gap-2 pj:p-0">
                {(pairs ? shortcuts(pairs) : [{choice: 'now', label: 'Current state', detail: 'Your files as they are'}]).map(item => (
                  <li key={item.choice}>
                    <button
                      type="button"
                      className="pi-compare-option"
                      aria-pressed={shown.choice === item.choice}
                      onClick={() => onCompare({choice: item.choice})}
                    >
                      <span className="pj:font-semibold">{item.label}</span>
                      <span className="pj:text-xs pj:text-muted-foreground">{item.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby={`${id}-timeline`} className="pj:flex pj:flex-col pj:gap-2">
            <div className="pj:flex pj:flex-wrap pj:items-center pj:gap-x-3 pj:gap-y-1">
              <h2 id={`${id}-timeline`} className="pj:m-0 pj:text-sm pj:font-semibold">
                Timeline
              </h2>
              <span className="pj:text-xs pj:text-muted-foreground">Pick two points to compare them, or one to show it alone</span>
              {branches.length > 1 && (
                <label className="pj:ml-auto pj:flex pj:items-center pj:gap-1.5 pj:text-xs pj:text-muted-foreground">
                  Branch
                  <select
                    className="pi-compare-branch"
                    value={listed ?? ''}
                    onChange={event => {
                      setMarks([])
                      setBranch(event.target.value === pairs?.head.branch ? undefined : event.target.value)
                    }}
                  >
                    {branches.map(item => (
                      <option key={item.name} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {!revisions ? (
              <p className="pj:m-0 pj:text-xs pj:text-muted-foreground">
                {revisions === undefined ? 'Reading the history…' : "The history couldn't be read."}
              </p>
            ) : (
              <ol ref={rail} className="pi-compare-rail" aria-label={`The latest commits${listed ? ` on ${listed}` : ''}, oldest first`}>
                {timeline.map(revision => {
                  const letter = letterOf(revision.ref, before, after)
                  return (
                    <li key={revision.ref}>
                      <button
                        type="button"
                        className="pi-compare-point"
                        aria-pressed={Boolean(letter)}
                        aria-label={`${label(revision)}${revision.date ? `, ${day(revision.date)}` : ''}${letter ? `, marked ${letter}` : ''}`}
                        title={revision.ref === workingTree ? 'Your files, with uncommitted changes' : revision.title}
                        data-mark={letter}
                        data-working-tree={revision.ref === workingTree ? '' : undefined}
                        onClick={() => mark(revision.ref)}
                      >
                        <span className="pi-compare-dot" aria-hidden="true">
                          {letter}
                        </span>
                        <span className="pj:font-mono pj:text-xs">{shortName(revision)}</span>
                        <span className="pj:text-[11px] pj:text-muted-foreground">{pointNote(revision)}</span>
                        {revision.tags?.[0] === undefined ? null : <span className="pi-compare-tag">{revision.tags[0]}</span>}
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
            <div className="pi-compare-summary pj:flex pj:flex-wrap pj:items-center pj:gap-x-2 pj:gap-y-1 pj:rounded-md pj:border pj:px-3 pj:py-2 pj:text-xs">
              {after ? (
                <span className="pj:min-w-0 pj:flex-1">
                  {before ? (
                    <>
                      <b>A</b> {label(before)} <span aria-hidden="true">→</span> <b>B</b> {label(after)}
                    </>
                  ) : (
                    <>Show {label(after)} alone, or pick a second point</>
                  )}
                </span>
              ) : (
                <span className="pj:min-w-0 pj:flex-1 pj:text-muted-foreground">Nothing marked yet</span>
              )}
              <button
                type="button"
                className="pi-compare-go"
                disabled={!after}
                onClick={() => after && onCompare(before ? {before: before.ref, after: after.ref} : {after: after.ref})}
              >
                {before ? 'Compare' : 'Show'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </ScopedRoot>
  )
}
