// The change summary's "look at these first": the changes a reviewer reads before the rest, each saying what kind of
// change it is, what it is, and how far it reaches, and opening where it is shown; n and p step through them all.
import {useMemo, useState} from 'react'
import type {Analysed} from './analysis-model.js'
import {reviewQueueLimit} from './constants.js'
import {kindLabels, nameOf, reachWords, statusWords} from './review-names.js'
import {visiting} from './review-open.js'
import {queueKey, reviewQueue, type ReviewQueue} from './review-queue.js'
import type {Models} from './view-models.js'
import type {Change} from './view-state.js'
import {t} from './words.js'

/** The summary's queue, in a comparison with its reach worked out. */
export function useReviewQueue(analysed: Analysed | undefined, models: Models): ReviewQueue | undefined {
  return useMemo(
    () =>
      analysed?.reach
        ? reviewQueue({analysis: analysed.analysis, entries: models.flows.entries, reach: analysed.reach}, reviewQueueLimit)
        : undefined,
    [analysed, models],
  )
}

export function ReviewQueueView({
  queue,
  models,
  reviewed,
  go,
}: {
  queue: ReviewQueue | undefined
  models: Models
  reviewed: readonly string[]
  go: (change: Change) => void
}) {
  const [all, setAll] = useState(false)
  if (!queue) return null
  const seen = queue.all.filter(item => reviewed.includes(queueKey(item))).length
  const shown = all ? queue.all : queue.items
  return (
    <section className="ad-review" aria-labelledby="ad-review-heading">
      <h2 className="ad-summary-heading" id="ad-review-heading">
        {t('先看這些', 'Look at these first')}
        {queue.all.length ? (
          <span className="ad-review-seen">
            {t(`已看 ${seen}／${queue.all.length} · 按 n、p 逐項看`, `${seen} of ${queue.all.length} seen · n and p step through`)}
          </span>
        ) : null}
        {seen ? (
          <button type="button" className="ad-inline" onClick={() => go(() => ({reviewed: [], reviewing: false}))}>
            {t('重設已看', 'Clear seen')}
          </button>
        ) : null}
      </h2>
      {queue.items.length ? (
        <ul className="ad-entry-changes">
          {shown.map(item => (
            <li key={queueKey(item)}>
              <button
                type="button"
                data-change={item.status}
                data-seen={reviewed.includes(queueKey(item)) ? '' : undefined}
                onClick={() => go(visiting(item))}
              >
                <span className="ad-review-what">
                  <span className="ad-detail-where">
                    {kindLabels()[item.kind]} · {statusWords(item)}
                    {/* Opened already, in words as well as in its muted name. */}
                    {reviewed.includes(queueKey(item)) ? t(' · 已看', ' · seen') : ''}
                  </span>
                  <span className="ad-change-name">{nameOf(item, models)}</span>
                </span>
                <span className="ad-detail-where">{reachWords(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ad-none">
          {t(
            '沒有需要優先檢查的變更：沒有移除或改了簽章的路由、公開 API、資料表，也沒有新的循環或相依。',
            'Nothing to look at first: no route or public API removed or re-signed, no table changed, no new cycle or dependency.',
          )}
        </p>
      )}
      {queue.total > shown.length ? (
        <button type="button" className="ad-inline" onClick={() => setAll(true)}>
          {t(
            `列出其餘 ${queue.total - shown.length} 項（n 也會走到）`,
            `List the other ${queue.total - shown.length} (n reaches them too)`,
          )}
        </button>
      ) : null}
    </section>
  )
}
