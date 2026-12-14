// The namespaces as modules, in a table the reader can sort by any column: their couplings (Ca, Ce, I), what a change
// to each reaches, and their size. The hubs finding shows the same table over the hubs alone.
import {useId, useState} from 'react'
import type {ModuleMetric} from './analysis-modules.js'
import {NameButton, type Naming} from './analysis-names.js'
import {t} from './words.js'

type Column = 'ca' | 'ce' | 'instability' | 'reach' | 'types' | 'members'

/** Each sortable column's head, what it means, and its abbreviation where it has one. */
const columnWords = (): Record<Column, {head: string; title: string}> => ({
  ca: {head: t('被依賴', 'Ca'), title: t('依賴它的命名空間數（傳入耦合）', 'Namespaces that depend on it (afferent coupling)')},
  ce: {head: t('依賴', 'Ce'), title: t('它依賴的命名空間數（傳出耦合）', 'Namespaces it depends on (efferent coupling)')},
  instability: {head: t('不穩定度', 'I'), title: t('不穩定度：Ce ÷ (Ca + Ce)', 'Instability: Ce ÷ (Ca + Ce)')},
  reach: {head: t('影響範圍', 'Reach'), title: t('直接或間接依賴它的命名空間數', 'Namespaces depending on it, directly or not')},
  types: {head: t('型別', 'Types'), title: t('型別數', 'Types')},
  members: {head: t('成員', 'Members'), title: t('成員數', 'Members')},
})

const columns: readonly Column[] = ['ca', 'ce', 'instability', 'reach', 'types', 'members']

/** A value as its cell shows it: instability to two places, counts whole. */
const cell = (module: ModuleMetric, column: Column) => (column === 'instability' ? module.instability.toFixed(2) : String(module[column]))

interface Props {
  modules: readonly ModuleMetric[]
  naming: Naming
  caption: string
}

export function ModuleTable({modules, naming, caption}: Props) {
  const described = useId()
  // None keeps the order the finding gave (reach for the modules, Ca × Ce for the hubs).
  const [sortedBy, setSortedBy] = useState<Column | null>(null)
  const rows = sortedBy ? modules.toSorted((a, b) => b[sortedBy] - a[sortedBy]) : modules
  return (
    <>
      <p className="ad-analysis-none" id={described}>
        {t(
          '「被依賴」是依賴它的命名空間數，「依賴」是它依賴的命名空間數，不穩定度 = 依賴 ÷（被依賴 + 依賴）。穩定的命名空間（接近 0）依賴不穩定的（接近 1）就是問題。影響範圍是改它會連帶波及的命名空間數。點欄位標題可以排序。',
          'Ca is how many namespaces depend on it, Ce how many it depends on, and its instability I = Ce ÷ (Ca + Ce); a stable one (I near 0) depending on an unstable one (near 1) is the problem. Reach is how many a change to it can affect. Pick a column head to sort by it.',
        )}
      </p>
      <div className="ad-table-scroll">
        <table className="ad-analysis-table" aria-describedby={described}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{t('命名空間（點了開啟架構圖）', 'Namespace (opens the architecture)')}</th>
              {columns.map(column => (
                <th
                  key={column}
                  scope="col"
                  aria-sort={sortedBy === column ? 'descending' : undefined}
                  data-sorted={sortedBy === column ? '' : undefined}
                >
                  <button
                    type="button"
                    className="ad-sort"
                    title={columnWords()[column].title}
                    onClick={() => setSortedBy(sortedBy === column ? null : column)}
                  >
                    {columnWords()[column].head}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(module => (
              <tr key={module.key}>
                <td>
                  <NameButton naming={naming} level="namespace" id={module.key} />
                </td>
                {columns.map(column => (
                  <td key={column}>{cell(module, column)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
