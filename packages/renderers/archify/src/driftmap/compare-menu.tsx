// What the page compares the working tree with: nothing (the current state), or a commit of the branch's history,
// chosen from a menu at the scope bar's end.
import {useEffect, useRef, useState} from 'react'
import {shortCommit} from '../constants.js'
import {t} from '../words.js'
import {revisions, type Revision} from './api.js'

export function CompareMenu({base, onChoose}: {base: string | null; onChoose: (base: string | null) => void}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const [listed, setListed] = useState<Revision[]>()
  const [open, setOpen] = useState(false)
  // The history once the menu first opens, since most visits never compare.
  useEffect(() => {
    if (!open || listed) return
    void revisions().then(setListed, () => setListed([]))
  }, [open, listed])
  const choose = (chosen: string | null) => {
    if (menu.current) menu.current.open = false
    onChoose(chosen)
  }
  const named = listed?.find(each => each.ref === base)
  const label =
    base === null
      ? t('目前狀態', 'Current state')
      : t(`比較：${named?.title ?? base.slice(0, shortCommit)}`, `Compared with ${named?.title ?? base.slice(0, shortCommit)}`)
  return (
    <details ref={menu} className="ad-level-menu dm-compare" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary title={t('和哪個版本比較', 'What to compare with')}>{label} ▾</summary>
      <ul>
        <li>
          <button type="button" aria-current={base === null ? 'location' : undefined} onClick={() => choose(null)}>
            {t('目前狀態（不比較）', 'Current state (no comparison)')}
          </button>
        </li>
        {listed === undefined ? <li className="dm-compare-note">{t('讀取歷史中…', 'Reading the history…')}</li> : null}
        {listed?.map(each => (
          <li key={each.ref}>
            <button
              type="button"
              aria-current={each.ref === base ? 'location' : undefined}
              title={`${each.commit} ${each.title}`}
              onClick={() => choose(each.ref)}
            >
              <code>{each.commit.slice(0, shortCommit)}</code> {each.title}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
