// How long the last extraction took, by part, in the corner of the page where the running one says how far it has got:
// folded to its total, open to each part's time, a part faster than a second most likely read from the cache.
import {cachedPartMs, millisecondsPerSecond} from '../constants.js'
import {t} from '../words.js'
import type {Timing} from './job.js'

const seconds = (ms: number) => `${(ms / millisecondsPerSecond).toFixed(1)} s`

/** The parts left out of the architecture, each to take back in. */
function Skipped({skipped, onRestore}: {skipped: readonly string[]; onRestore: (subject: string) => void}) {
  if (skipped.length === 0) return null
  return (
    <div className="dm-skipped">
      <p>{t('不抽取的部分', 'Parts left out')}</p>
      <ul>
        {skipped.map(subject => (
          <li key={subject}>
            <code>{subject}</code>
            <button
              type="button"
              onClick={() => {
                onRestore(subject)
              }}
            >
              {t('恢復', 'Take back in')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Sets the repository up again from scratch: the app asks first, then opens it again. */
export function ResetButton({onReset}: {onReset: () => void}) {
  return (
    <button
      type="button"
      className="dm-reset"
      title={t(
        '重新尋找專案、重寫 Driftmap 的設定，清掉它的快取後從頭分析；專案的程式碼不會被動到',
        "Find the projects again, rewrite Driftmap's definitions and clear its caches to analyze afresh; the repository's code is left as it is",
      )}
      onClick={onReset}
    >
      {t('重新分析', 'Analyze again')}
    </button>
  )
}

export function LastTiming({
  timing,
  skipped,
  onRestore,
}: {
  timing: Timing
  skipped: readonly string[]
  onRestore: (subject: string) => void
}) {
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
      <Skipped skipped={skipped} onRestore={onRestore} />
    </details>
  )
}
