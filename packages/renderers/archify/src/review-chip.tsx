// Stepping through 「先看這些」 away from the summary: n and p from anywhere, and the bar over the diagram that says
// where the reader is and takes the focus at each step.
import {useEffect, useRef} from 'react'
import {nameOf} from './review-names.js'
import {visiting} from './review-open.js'
import {placeIn, stepTo} from './review-place.js'
import {queueKey, type ReviewQueue} from './review-queue.js'
import type {Models} from './view-models.js'
import type {Change, ViewState} from './view-state.js'
import {t} from './words.js'

/** How far each key steps through the queue. */
const reviewSteps: Readonly<Partial<Record<string, number>>> = {n: 1, p: -1}

/** n and p, typed anywhere but in a text field, open the queue's next and previous item, through the whole queue. */
export function useReviewKeys(queue: ReviewQueue | undefined, state: ViewState, go: (change: Change) => void) {
  useEffect(() => {
    const items = queue?.all.length ?? 0
    const onKey = (event: globalThis.KeyboardEvent) => {
      // Esc puts the bar away, as it closes the other floats; a dialog open over the view takes its Esc first.
      if (event.key === 'Escape' && state.reviewing && !globalThis.document.querySelector('[role="dialog"]')) {
        go(() => ({reviewing: false}))
        return
      }
      const step = reviewSteps[event.key]
      if (!queue || items === 0 || step === undefined || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      const item = stepTo(queue, state, step)
      if (!item) return
      event.preventDefault()
      go(visiting(item))
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [queue, state, go])
}

/** Where the chip says the reader is: the item's place, that it is the last, or that the view has left the queue. */
function chipWords(at: number, total: number, shown: boolean): string {
  if (!shown) {
    return t(`目前的畫面不在清單上 · 上次看到第 ${at + 1}／${total} 項`, `This view isn't in the list · last at ${at + 1} of ${total}`)
  }
  if (at === total - 1) return t(`最後一項（${total}／${total}）`, `The last (${total} of ${total})`)
  return t(`第 ${at + 1}／${total} 項`, `${at + 1} of ${total}`)
}

/**
 * While the reader steps through the queue away from the summary, a bar over the diagram says where they are, with
 * the way to the next and previous item and back to the summary. Its place follows the view (back and forward too),
 * it is announced as it changes, and each step takes the focus to it, so the keyboard stays where the reader is.
 */
export function ReviewChip({
  queue,
  state,
  go,
  models,
}: {
  queue: ReviewQueue | undefined
  state: ViewState
  go: (change: Change) => void
  models: Models
}) {
  const name = useRef<HTMLSpanElement>(null)
  const open = queue !== undefined && state.reviewing && state.tab !== 'summary'
  const place = queue ? placeIn(queue, state) : {at: -1, shown: false}
  const item = open ? queue.all[place.at] : undefined
  const key = item ? `${queueKey(item)}:${String(place.shown)}` : ''
  // A step, back or forward lands the focus on the bar's name unless the reader has put it somewhere of their own.
  useEffect(() => {
    if (!key) {
      return
    }
    const active = globalThis.document.activeElement
    const idle = !active || active === globalThis.document.body || active.closest('.ad-review-chip') !== null
    if (idle) name.current?.focus()
  }, [key])
  if (!open || !item) return null
  const before = place.shown ? queue.all[place.at - 1] : item
  const after = queue.all[place.at + 1]
  const close = () => {
    go(() => ({reviewing: false}))
    // The focus goes back to the tab shown, the place the reader works from.
    globalThis.document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  }
  return (
    <div className="ad-review-chip" role="group" aria-label={t('先看這些', 'Look at these first')}>
      <span className="ad-review-chip-where" role="status">
        <span className="ad-detail-where">
          {t('先看這些', 'Look at these first')} · {chipWords(place.at, queue.all.length, place.shown)}
          {' · '}
        </span>
        <span ref={name} className="ad-change-name" tabIndex={-1}>
          {nameOf(item, models)}
        </span>
      </span>
      <button type="button" disabled={!before} onClick={() => (before ? go(visiting(before)) : undefined)} title="p">
        {place.shown ? t('‹ 上一項', '‹ Previous') : t('‹ 回到這一項', '‹ Back to it')}
      </button>
      <button type="button" disabled={!after} onClick={() => (after ? go(visiting(after)) : undefined)} title="n">
        {t('下一項 ›', 'Next ›')}
      </button>
      <button type="button" onClick={() => go(() => ({tab: 'summary', reviewing: false}))}>
        {t('回摘要', 'Summary')}
      </button>
      <button type="button" className="ad-review-chip-close" onClick={close} aria-label={t('收起', 'Hide')}>
        ✕
      </button>
    </div>
  )
}
