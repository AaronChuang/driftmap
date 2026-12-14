import {Badge, changeOf, shortValue, type Mark} from './labels.js'
import type {DataGroup, Graph} from './slice.js'
import {Name} from '../name.js'
import {bracketed, t} from '../words.js'

/** The data mapping column: the values the flow puts into each type's members, and the tables those map to. */
export function DataColumn({
  graph,
  groups,
  mark,
  name,
}: {
  graph: Graph
  groups: readonly DataGroup[]
  mark: (id: string) => Mark | undefined
  name: (id: string | null) => string
}) {
  return (
    <section className="fs-column" aria-label={t('資料對應', 'Data mapping')}>
      <p className="fs-heading">{t('資料對應', 'Data mapping')}</p>
      {groups.length ? (
        groups.map(group => (
          <div
            key={group.type ?? 'other'}
            className="fs-table"
            data-entity-id={group.type ?? undefined}
            data-mark={group.type ? mark(group.type) : undefined}
          >
            <p className="fs-table-name">
              {group.label}
              {group.tables.length ? (
                <span className="fs-where-inline">
                  → {t('表', 'tables')} {group.tables.join(t('、', ', '))}
                </span>
              ) : null}
            </p>
            <ul className="fs-list">
              {group.lines.map(({flow, member}) => (
                <li
                  key={flow.id}
                  className="fs-assign"
                  data-entity-id={flow.id}
                  data-change={changeOf(flow.status)}
                  data-mark={mark(flow.id)}
                >
                  <span className="fs-name">
                    <Name text={member} />
                  </span>
                  <span className="fs-name">{flow.kind === 'assigns' ? `← ${name(flow.source)}` : `= ${shortValue(flow.value)}`}</span>
                  <span className="fs-where-inline" title={name(flow.in)}>
                    {bracketed(graph.nodes.get(flow.in)?.label ?? name(flow.in))}
                  </span>
                  <Badge status={flow.status} />
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p className="fs-none">{t('這條流程沒有成員之間的賦值。', 'This flow assigns no member to another.')}</p>
      )}
    </section>
  )
}
