import {useEffect, useRef, useState} from 'react'
import type {Reached, Role} from './sequence.js'
import {t} from './words.js'

const roleWords = (): Partial<Record<Role, string>> => ({
  data: t('資料物件', 'Data object'),
  utility: t('工具類別', 'Utility'),
  store: t('資料庫', 'Database'),
  external: t('外部服務', 'External service'),
})

/**
 * The participants a flow reaches, each checked to draw it or unchecked to note it under the messages it takes part
 * in; the choice is the reader's, by participant, across entries.
 */
export function ParticipantFilter({
  reached,
  always = 0,
  overrides,
  setOverrides,
}: {
  reached: readonly Reached[]
  /** How many participants are drawn whatever the choice (the entry's own type, a changed one), counted with the rest. */
  always?: number
  overrides: ReadonlyMap<string, boolean>
  setOverrides: (overrides: Map<string, boolean>) => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return undefined
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !box.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  const set = (key: string, shown: boolean) => setOverrides(new Map([...overrides, [key, shown]]))
  return (
    <div className="ad-filter" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        {t('參與者', 'Participants')} ({always + reached.filter(each => each.shown).length}/{always + reached.length}) ▾
      </button>
      {open ? (
        <div className="ad-filter-panel" role="group" aria-label={t('要畫出的參與者', 'Participants to draw')}>
          <p className="ad-filter-hint">
            {t(
              '取消勾選的參與者寫成訊息下方的附註，它往下的呼叫改從呼叫它的參與者畫出。',
              'An unchecked participant becomes a note under its message, and the calls it makes are drawn from its caller.',
            )}
          </p>
          <ul>
            {reached.map(each => (
              <li key={each.key}>
                <label>
                  <input type="checkbox" checked={each.shown} onChange={event => set(each.key, event.target.checked)} />
                  <span className="ad-filter-name" title={each.label}>
                    {each.label}
                  </span>
                  {roleWords()[each.role] ? <span className="ad-filter-role">{roleWords()[each.role]}</span> : null}
                </label>
              </li>
            ))}
          </ul>
          <div className="ad-filter-actions">
            <button type="button" onClick={() => setOverrides(new Map([...overrides, ...reached.map(each => [each.key, true] as const)]))}>
              {t('全部顯示', 'Show all')}
            </button>
            <button type="button" onClick={() => setOverrides(new Map())} disabled={!overrides.size}>
              {t('還原預設', 'Reset')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
