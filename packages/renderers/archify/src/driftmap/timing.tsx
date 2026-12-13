// How long the last extraction took, by part, in the corner of the page where the running one says how far it has got:
// folded to its total, open to each part's time, a part faster than a second most likely read from the cache.
import {cachedPartMs, millisecondsPerSecond} from '../constants.js'
import {t} from '../words.js'
import type {Timing} from './job.js'

const seconds = (ms: number) => `${(ms / millisecondsPerSecond).toFixed(1)} s`

export function LastTiming({timing}: {timing: Timing}) {
  const parts = timing.parts.filter(part => part.ms !== undefined)
  const cached = parts.filter(part => (part.ms ?? 0) < cachedPartMs).length
  // What no part accounts for: preparing, joining the parts, and asking the server; told only when every part's time is.
  const rest = parts.length === timing.parts.length ? timing.ms - parts.reduce((sum, part) => sum + (part.ms ?? 0), 0) : undefined
  return (
    <details className="dm-timing">
      <summary>
        {t(`上次抽取 ${seconds(timing.ms)}`, `Last extraction ${seconds(timing.ms)}`)}
        {timing.parts.length
          ? t(` · ${cached}/${timing.parts.length} 個部分應是快取`, ` · ${cached}/${timing.parts.length} parts likely cached`)
          : ''}
      </summary>
      {timing.parts.length ? (
        <ol className="dm-parts">
          {timing.parts.map((part, index) => (
            <li
              key={`${part.subject}-${String(index)}`}
              data-state={part.failed === true ? 'failed' : undefined}
              data-cached={part.ms !== undefined && part.ms < cachedPartMs ? '' : undefined}
            >
              <span>{part.subject}</span>
              <span>{part.ms === undefined ? '—' : seconds(part.ms)}</span>
            </li>
          ))}
          {rest === undefined ? null : (
            <li data-cached="">
              <span>{t('其他（準備、合併）', 'Other (preparing, joining)')}</span>
              <span>{seconds(Math.max(0, rest))}</span>
            </li>
          )}
        </ol>
      ) : (
        <p>{t('這次沒有分成多個部分抽取。', 'This extraction ran in one part.')}</p>
      )}
    </details>
  )
}
