// Any two revisions to compare, named in the comparison menu: a branch, tag or commit for each side, the later side
// the working tree when left empty, and the earlier one moved to where the two parted when asked.
import {useId, useState} from 'react'
import {t} from '../words.js'
import {workingTree, type Pair} from './api.js'
import {mergeBase, type Names, type Revision} from './history.js'

interface Props {
  /** What the sides are filled with first: the pair compared now. */
  pair: Pair | null
  names: Names | undefined
  listed: Revision[] | undefined
  onChoose: (pair: Pair) => void
}

/** The pair the form names, the earlier side moved to the merge base when `fromParting`. */
async function pairOf(before: string, after: string, fromParting: boolean): Promise<Pair> {
  const later = after || workingTree
  if (!fromParting) return {before, after: later}
  // The working tree parts from a branch where its commit does.
  return {before: await mergeBase(before, later === workingTree ? 'HEAD' : later), after: later}
}

export function CompareForm({pair, names, listed, onChoose}: Props) {
  const [before, setBefore] = useState(pair?.before ?? names?.defaultBranch ?? '')
  const [after, setAfter] = useState(pair && pair.after !== workingTree ? pair.after : '')
  const [fromParting, setFromParting] = useState(true)
  const [problem, setProblem] = useState<string>()
  const suggestions = useId()
  const submit = () => {
    const earlier = before.trim()
    if (!earlier) return
    setProblem(undefined)
    pairOf(earlier, after.trim(), fromParting).then(onChoose, (error: unknown) =>
      setProblem(error instanceof Error ? error.message : String(error)),
    )
  }
  return (
    <form
      className="dm-compare-form"
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <label>
        <span>{t('基準', 'Base')}</span>
        <input list={suggestions} value={before} onChange={event => setBefore(event.target.value)} placeholder="main" />
      </label>
      <label>
        <span>{t('目標', 'Target')}</span>
        <input
          list={suggestions}
          value={after}
          onChange={event => setAfter(event.target.value)}
          placeholder={t('留空＝目前狀態', 'Empty: the current state')}
        />
      </label>
      <label className="dm-compare-check">
        <input type="checkbox" checked={fromParting} onChange={event => setFromParting(event.target.checked)} />
        <span title={t('只看目標自己的變更，像 Pull Request 那樣', "Only the target's own changes, as a pull request shows them")}>
          {t('從分岔點開始比', 'From where they parted')}
        </span>
      </label>
      <button type="submit" disabled={!before.trim()}>
        {t('比較', 'Compare')}
      </button>
      {problem ? <p className="dm-compare-problem">{problem}</p> : null}
      <datalist id={suggestions}>
        {names?.branches.map(name => (
          <option key={`branch-${name}`} value={name}>
            {t(`分支 ${name}`, `Branch ${name}`)}
          </option>
        ))}
        {names?.tags.map(name => (
          <option key={`tag-${name}`} value={name}>
            {t(`標籤 ${name}`, `Tag ${name}`)}
          </option>
        ))}
        {listed?.map(each => (
          <option key={each.commit} value={each.commit}>
            {each.title}
          </option>
        ))}
      </datalist>
    </form>
  )
}
