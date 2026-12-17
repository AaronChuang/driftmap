// The analysis tab's tables: methods by size and calls, types by members and coupling, and namespaces' coupling.
import type {analyze, MethodMetric, TypeMetric} from './analysis.js'
import {NameButton, type Naming} from './analysis-names.js'
import {complexMethodBranches, longMethodLines} from './constants.js'
import {bracketed, nounCount, t} from './words.js'

/**
 * A column head; the column a table is ranked by says so to assistive tech (`aria-sort`) and, in ink among the muted
 * heads, to the eye.
 */
function Head({label, title, sorted = false}: {label: string; title?: string; sorted?: boolean}) {
  return (
    <th scope="col" title={title} aria-sort={sorted ? 'descending' : undefined} data-sorted={sorted ? '' : undefined}>
      {label}
    </th>
  )
}

/** A number before and after a change, or now. */
const change = (now: number | undefined, before: number | undefined) =>
  before === undefined || before === now ? String(now ?? '—') : `${String(before)} → ${String(now ?? '—')}`

/** Whether a method is long or complex enough to be marked. */
const marked = (method: MethodMetric) => (method.lines ?? 0) >= longMethodLines || (method.branches ?? 0) >= complexMethodBranches

interface MethodTableProps {
  methods: readonly MethodMetric[]
  naming: Naming
  comparing: boolean
  /** What the table is, for assistive tech: the heading above it says it to the eye. */
  caption: string
  /** The column it is ranked by, when one is. */
  sortedBy?: 'lines' | 'calls' | 'branches'
}

export function MethodTable({methods, naming, comparing, caption, sortedBy}: MethodTableProps) {
  if (!methods.length) return <p className="ad-analysis-none">{t('沒有', 'None')}</p>
  // An extraction that doesn't count the ways through its methods has no column for them.
  const branched = methods.some(method => method.branches !== undefined)
  return (
    <table className="ad-analysis-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <Head label={t('方法', 'Method')} />
          <Head label={t('行數', 'Lines')} sorted={sortedBy === 'lines'} />
          <Head label={t('呼叫數', 'Calls')} sorted={sortedBy === 'calls'} />
          {branched ? (
            <Head
              label={t('路徑', 'Paths')}
              title={t('穿過它的路徑數（循環複雜度）', 'Ways through it (cyclomatic complexity)')}
              sorted={sortedBy === 'branches'}
            />
          ) : null}
        </tr>
      </thead>
      <tbody>
        {methods.map(method => (
          <tr key={method.id} data-long={marked(method) ? '' : undefined}>
            <td>
              <NameButton naming={naming} level="method" id={method.id} />
              {/* A new method has no before to grow from: it is listed for its own size, and says so. */}
              {comparing && method.status === 'added' ? <span className="ad-analysis-tag">{bracketed(t('新增', 'added'))}</span> : null}
              {/* Re-signed, as the queue and the entries name it, measured against the method it replaced. */}
              {comparing && method.status === 'resigned' ? (
                <span className="ad-analysis-tag">{bracketed(t('簽章改變', 're-signed'))}</span>
              ) : null}
            </td>
            <td>{comparing ? change(method.lines, method.linesBefore) : (method.lines ?? '—')}</td>
            <td>{comparing ? change(method.calls, method.callsBefore) : method.calls}</td>
            {branched ? <td>{comparing ? change(method.branches, method.branchesBefore) : (method.branches ?? '—')}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface TypeTableProps {
  types: readonly TypeMetric[]
  naming: Naming
  /** What the table is, for assistive tech: the heading above it says it to the eye. */
  caption: string
  /** The column it is ranked by. */
  sortedBy: 'members' | 'fanOut' | 'fanIn'
}

export function TypeTable({types, naming, caption, sortedBy}: TypeTableProps) {
  if (!types.length) return <p className="ad-analysis-none">{t('沒有', 'None')}</p>
  return (
    <table className="ad-analysis-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <Head label={t('型別', 'Type')} />
          <Head label={t('成員', 'Members')} title={t('成員數', 'Members')} sorted={sortedBy === 'members'} />
          <Head
            label={t('依賴', 'Uses')}
            title={t('它依賴的型別數（fan-out）', 'Types it depends on (fan-out)')}
            sorted={sortedBy === 'fanOut'}
          />
          <Head
            label={t('被依賴', 'Used by')}
            title={t('依賴它的型別數（fan-in）', 'Types that depend on it (fan-in)')}
            sorted={sortedBy === 'fanIn'}
          />
        </tr>
      </thead>
      <tbody>
        {types.map(type => (
          <tr key={type.id}>
            <td>
              <NameButton naming={naming} level="type" id={type.id} />
            </td>
            <td>{type.members}</td>
            <td>{type.fanOut}</td>
            <td>{type.fanIn}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * How many methods there are and how many are long, and the longest. Lines come from a declaration's evidence, so when
 * no method has them (an extractor that doesn't locate methods) it says so rather than counting none as long.
 */
export function MethodSizes({analysis, naming}: {analysis: ReturnType<typeof analyze>; naming: Naming}) {
  const {count, measured, long} = analysis.methods
  if (count && !measured) {
    return (
      <p className="ad-analysis-none">
        {t(
          `共 ${count} 個方法；抽取結果沒有它們的行數，所以無法列出最長的方法。`,
          `${nounCount(count, 'method', 'methods')}; the extraction has no line counts for them, so the longest can't be listed.`,
        )}
      </p>
    )
  }
  return (
    <>
      <p className="ad-analysis-none">
        {t(
          `共 ${count} 個方法，${long} 個達 ${longMethodLines} 行以上`,
          `${nounCount(count, 'method', 'methods')}, ${long} of ${longMethodLines} lines or more`,
        )}
        {long ? t('（表中行數以粗體標示）', ' (their lines in bold below)') : null}
      </p>
      <MethodTable
        methods={analysis.longest}
        naming={naming}
        comparing={false}
        caption={t('最長的方法', 'Longest methods')}
        sortedBy="lines"
      />
    </>
  )
}
