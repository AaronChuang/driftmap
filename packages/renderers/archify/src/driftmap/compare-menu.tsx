// What the page compares: nothing (the current state), the uncommitted or the branch's changes, a recent commit with
// the working tree, or any two revisions named in a form, chosen from a menu at the scope bar's end.
import {useEffect, useRef, useState, type ReactNode} from 'react'
import {shortCommit} from '../constants.js'
import {t} from '../words.js'
import {workingTree, type Pair} from './api.js'
import {names as readNames, revisions, type Names, type Revision} from './history.js'
import {CompareForm} from './compare-form.js'

/** A revision in a few words: a recent commit's title, a commit shortened, else its name. */
function nameOf(revision: string, listed: Revision[] | undefined): string {
  if (revision === workingTree) return t('目前狀態', 'the current state')
  const commit = listed?.find(each => each.ref === revision || each.commit === revision)
  if (commit) return commit.title
  return /^[0-9a-f]{40}$/u.test(revision) ? revision.slice(0, shortCommit) : revision
}

function labelOf(pair: Pair | null, listed: Revision[] | undefined): string {
  if (pair === null) return t('目前狀態', 'Current state')
  const before = nameOf(pair.before, listed)
  if (pair.after === workingTree) return t(`比較：${before}`, `Compared with ${before}`)
  const after = nameOf(pair.after, listed)
  return t(`比較：${before} → ${after}`, `Compared: ${before} → ${after}`)
}

const same = (one: Pair | null, other: Pair | null) => one?.before === other?.before && one?.after === other?.after

export function CompareMenu({pair, onChoose}: {pair: Pair | null; onChoose: (pair: Pair | null) => void}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const [listed, setListed] = useState<Revision[]>()
  const [names, setNames] = useState<Names>()
  const [open, setOpen] = useState(false)
  // The history and the repository's names once the menu first opens, since most visits never compare.
  useEffect(() => {
    if (!open || listed) return
    void revisions().then(setListed, () => setListed([]))
    void readNames().then(setNames, () => setNames({branches: [], tags: []}))
  }, [open, listed])
  const choose = (chosen: Pair | null) => {
    if (menu.current) menu.current.open = false
    onChoose(chosen)
  }
  const option = (chosen: Pair | null, words: ReactNode, title?: string) => (
    <button type="button" aria-current={same(chosen, pair) ? 'location' : undefined} title={title} onClick={() => choose(chosen)}>
      {words}
    </button>
  )
  return (
    <details ref={menu} className="ad-level-menu dm-compare" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary title={t('比較哪兩個版本', 'Which revisions to compare')}>{labelOf(pair, listed)} ▾</summary>
      <ul>
        <li>{option(null, t('目前狀態（不比較）', 'Current state (no comparison)'))}</li>
        <li>{option({before: 'HEAD', after: workingTree}, t('還沒 commit 的變更', 'Uncommitted changes'))}</li>
        {names?.mergeBase ? (
          <li>
            {option(
              {before: names.mergeBase, after: workingTree},
              t(
                `這個分支的變更（從 ${names.defaultBranch ?? 'main'} 分出後）`,
                `This branch's changes (since ${names.defaultBranch ?? 'main'})`,
              ),
            )}
          </li>
        ) : null}
        <li className="dm-compare-heading">{t('任兩個版本', 'Any two revisions')}</li>
        <li>
          {names ? (
            <CompareForm pair={pair} names={names} listed={listed} onChoose={choose} />
          ) : (
            <p className="dm-compare-note">{t('讀取分支與標籤中…', 'Reading branches and tags…')}</p>
          )}
        </li>
        <li className="dm-compare-heading">{t('最近的 commit 和目前狀態比', 'A recent commit with the current state')}</li>
        {listed === undefined ? <li className="dm-compare-note">{t('讀取歷史中…', 'Reading the history…')}</li> : null}
        {listed?.map(each => (
          <li key={each.ref}>
            {option(
              {before: each.ref, after: workingTree},
              <>
                <code>{each.commit.slice(0, shortCommit)}</code> {each.title}
              </>,
              `${each.commit} ${each.title}`,
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
