// What a diagram's lines mean, and in a comparison what its change colours mean.
import {t} from './words.js'

const changeKinds = [
  {
    change: 'added',
    get label() {
      return t('新增', 'Added')
    },
  },
  {
    change: 'modified',
    get label() {
      return t('修改', 'Modified')
    },
  },
  {
    change: 'removed',
    get label() {
      return t('刪除', 'Removed')
    },
  },
  {
    change: 'unchanged',
    get label() {
      return t('未變更', 'Unchanged')
    },
  },
] as const

export interface LineKind {
  kind: string
  label: string
  dashed: boolean
  head: 'triangle' | 'open'
  accent?: boolean
}

/** How the class diagram draws each relationship kind, in the order its legend names them. */
export const classLines: readonly LineKind[] = [
  {
    kind: 'inheritance',
    get label() {
      return t('繼承', 'Inheritance')
    },
    dashed: false,
    head: 'triangle',
  },
  {
    kind: 'realization',
    get label() {
      return t('實作', 'Realization')
    },
    dashed: true,
    head: 'triangle',
  },
  {
    kind: 'association',
    get label() {
      return t('關聯', 'Association')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'dependency',
    get label() {
      return t('相依', 'Dependency')
    },
    dashed: true,
    head: 'open',
  },
]

/** How the sequence diagram draws each message variant. */
export const sequenceLines: readonly LineKind[] = [
  {
    kind: 'default',
    get label() {
      return t('呼叫', 'Call')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'emphasis',
    get label() {
      return t('HTTP 請求', 'HTTP request')
    },
    dashed: false,
    head: 'open',
    accent: true,
  },
  {
    kind: 'dashed',
    get label() {
      return t('外部服務', 'External service')
    },
    dashed: true,
    head: 'open',
  },
]

/** How the architecture diagram draws each line. */
export const architectureLines: readonly LineKind[] = [
  {
    kind: 'default',
    get label() {
      return t('呼叫（次數）', 'Calls (count)')
    },
    dashed: false,
    head: 'open',
  },
  {
    kind: 'emphasis',
    get label() {
      return t('HTTP 請求', 'HTTP request')
    },
    dashed: false,
    head: 'open',
    accent: true,
  },
  {
    kind: 'dashed',
    get label() {
      return t('外部服務', 'External service')
    },
    dashed: true,
    head: 'open',
  },
]

/** What the diagram's lines mean, for the kinds it draws, and in a comparison what its change colours mean. */
export function Legend({
  lines,
  kinds,
  comparing,
  dimmed = false,
}: {
  lines: readonly LineKind[]
  kinds: ReadonlySet<string>
  comparing: boolean
  dimmed?: boolean
}) {
  return (
    <ul className="ad-legend" aria-label={t('圖例', 'Legend')}>
      {lines
        .filter(({kind}) => kinds.has(kind))
        .map(({kind, label, dashed, head, accent}) => (
          <li key={kind}>
            <svg width="28" height="10" viewBox="0 0 28 10" aria-hidden="true" data-accent={accent ? '' : undefined}>
              <line x1="1" y1="5" x2={head === 'triangle' ? '19' : '25'} y2="5" strokeDasharray={dashed ? '3 3' : undefined} />
              {head === 'triangle' ? (
                <path d="M 19 1 L 27 5 L 19 9 Z" className="ad-legend-hollow" />
              ) : (
                <path d="M 21 1 L 27 5 L 21 9" fill="none" />
              )}
            </svg>
            {label}
          </li>
        ))}
      {comparing
        ? changeKinds.map(({change, label}) => (
            <li key={change}>
              <span className="ad-legend-change" data-change={change} aria-hidden="true" />
              {label}
            </li>
          ))
        : null}
      {dimmed ? (
        <li>
          <span className="ad-legend-dimmed" aria-hidden="true">
            Aa
          </span>
          {t('淡色：可能未使用', 'Faint: possibly unused')}
        </li>
      ) : null}
    </ul>
  )
}
