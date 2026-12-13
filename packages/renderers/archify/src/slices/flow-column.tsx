import {Badge, changeOf, entryKind, type Mark, type Style} from './labels.js'
import {Name} from '../name.js'
import {byType} from './rows.js'
import type {Graph, Slice, Step} from './slice.js'
import {t} from '../words.js'

/** The flow column: the entries that reach a shared slice, the calls as a tree, and changed data no flow uses. */
export function FlowColumn({
  graph,
  slice,
  steps,
  mark,
  name,
  onReacher,
}: {
  graph: Graph
  slice: Slice
  steps: readonly Step[]
  /** How a step ties to the selection, by its member and where the flow shows it (`Step.key`). */
  mark: (id: string, at?: string) => Mark | undefined
  name: (id: string | null) => string
  /** Shows the flow of an entry that reaches the shared changes. */
  onReacher: (id: string) => void
}) {
  return (
    <section className="fs-column" aria-label={t('流程', 'Flow')}>
      <p className="fs-heading">{t('流程', 'Flow')}</p>
      {slice.reachers && slice.reachers.length > 0 ? (
        <details className="fs-reachers">
          <summary>{t(`${slice.reachers.length} 個入口會走到這些變更`, `${slice.reachers.length} entries reach these changes`)}</summary>
          <ul>
            {slice.reachers.map(id => {
              const entry = graph.nodes.get(id)
              return (
                <li key={id}>
                  <button type="button" onClick={() => onReacher(id)}>
                    <span className="fs-entry-kind">{entry ? entryKind(entry) : ''}</span>
                    {name(id)}
                  </button>
                </li>
              )
            })}
          </ul>
        </details>
      ) : null}
      <ol className="fs-flow">
        {steps.map(step => (
          <StepRow key={step.key} graph={graph} slice={slice} step={step} mark={mark(step.id, step.key)} />
        ))}
      </ol>
      {slice.data.length ? <UnusedData graph={graph} data={slice.data} /> : null}
    </section>
  )
}

/** How a step is reached, in words, where it isn't a plain call. */
const viaWords = (): Partial<Record<Step['via'], string>> => ({
  dispatches: t('實作', 'implements'),
  requests: 'HTTP',
  reads: t('讀取', 'reads'),
})

function StepRow({graph, slice, step, mark}: {graph: Graph; slice: Slice; step: Step; mark: Mark | undefined}) {
  const node = graph.nodes.get(step.id)
  if (!node) return null
  const style: Style = {'--fs-depth': step.depth}
  const via = viaWords()[step.via]
  const callChanged = step.via !== 'root' && step.edgeStatus !== 'unchanged' && node.status === 'unchanged'
  return (
    <li
      className="fs-step"
      style={style}
      data-entity-id={step.id}
      data-occurrence={step.key}
      data-change={changeOf(node.status)}
      data-touched={slice.changed.has(step.id) ? '' : undefined}
      data-mark={mark}
    >
      {via ? <span className="fs-via">{via}</span> : null}
      <span className="fs-name" title={typeof node.data.signature === 'string' ? node.data.signature : node.name}>
        <Name text={node.name} />
      </span>
      {step.count > 1 ? <span className="fs-count">×{step.count}</span> : null}
      {step.repeat ? <span className="fs-repeat">{t('（同上）', '(as above)')}</span> : null}
      <Badge status={node.status} />
      {callChanged ? (
        <span className="fs-badge" data-change-hue={step.edgeStatus}>
          {step.edgeStatus === 'added' ? t('新呼叫', 'New call') : t('移除的呼叫', 'Removed call')}
        </span>
      ) : null}
    </li>
  )
}

/** Changed fields, properties and events no method on a flow uses, by their types. */
function UnusedData({graph, data}: {graph: Graph; data: readonly string[]}) {
  return (
    <div className="fs-unused">
      <p className="fs-heading">{t('只改了資料成員', 'Only data members changed')}</p>
      <p className="fs-none">
        {t(
          '這些欄位、屬性沒有被任何入口流程上的方法用到，例如只由設定檔或序列化填值。',
          "No method on an entry's flow uses these fields and properties: configuration or serialization may fill them.",
        )}
      </p>
      {byType(graph, data).map(group => (
        <p key={group.label} className="fs-data-group">
          <span className="fs-name">{group.label}</span>
          {group.members.map(member => (
            <span key={member.id} className="fs-badge" data-entity-id={member.id} data-change-hue={changeOf(member.status)}>
              {member.label}
            </span>
          ))}
        </p>
      ))}
    </div>
  )
}
