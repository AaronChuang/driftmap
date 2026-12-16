import {Badge, categoryWords, changeOf, type Mark} from './labels.js'
import {Name} from '../name.js'
import type {Effects, TableEffect} from './slice.js'
import {t} from '../words.js'

/** The database and outside services column: the tables the flow writes, its raw SQL and its outside calls. */
export function EffectsColumn({
  written,
  mark,
  name,
}: {
  written: Effects
  mark: (id: string) => Mark | undefined
  name: (id: string | null) => string
}) {
  const nothing = !written.tables.length && !written.statements.length && !written.externals.length
  return (
    <section className="fs-column" aria-label={t('資料庫與外部服務', 'Database and outside services')}>
      <p className="fs-heading">{t('資料庫與外部服務', 'Database and outside services')}</p>
      {written.tables.map(table => (
        <TableCard key={table.table} table={table} mark={mark} name={name} />
      ))}
      {written.statements.length ? (
        <div className="fs-table">
          <p className="fs-table-name">{t('SQL 陳述式', 'SQL statements')}</p>
          <ul className="fs-list">
            {written.statements.map(statement => (
              <li
                key={statement.id}
                className="fs-column-item"
                data-entity-id={statement.id}
                data-change={changeOf(statement.status)}
                data-mark={mark(statement.id)}
              >
                <span className="fs-name" title={statement.label}>
                  {statementName(statement)}
                </span>
                {statement.candidate ? <span className="fs-via">{t('其中之一', 'one of these')}</span> : null}
                <Badge status={statement.status} />
                <span className="fs-where">{t(`在 ${name(statement.by)}`, `In ${name(statement.by)}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {written.externals.length ? (
        <div className="fs-table">
          <p className="fs-table-name">{t('外部呼叫', 'Outside calls')}</p>
          <ul className="fs-list">
            {written.externals.map(external => (
              <li
                key={`${external.category}-${external.label}`}
                className="fs-column-item"
                data-entity-id={external.id}
                data-change={changeOf(external.status)}
                data-mark={mark(external.id)}
              >
                <span className="fs-entry-kind">{categoryWords()[external.category] ?? external.category}</span>
                <CallName label={external.label} />
                {external.by.length > 1 ? <span className="fs-count">×{external.by.length}</span> : null}
                <Badge status={external.status} />
                <span className="fs-where">{t(`在 ${external.by.map(name).join('、')}`, `In ${external.by.map(name).join(', ')}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {nothing ? (
        <p className="fs-none">
          {t('這條流程沒有寫入資料庫，也沒有呼叫外部服務。', 'This flow writes no data and calls no outside service.')}
        </p>
      ) : null}
    </section>
  )
}

/** A request's method and address (`GET https://host/path`): the host muted, the path what is read first. */
const request = /^(?<method>[A-Z]+)\s+(?<host>[a-z][a-z0-9+.-]*:\/\/[^/\s]+)(?<path>\/\S*)?$/u

/** An outside call's name: a request by its method, quiet host and path; anything else as it is. */
function CallName({label}: {label: string}) {
  const parts = request.exec(label)?.groups
  if (!parts) {
    return (
      <span className="fs-name" title={label}>
        {label}
      </span>
    )
  }
  return (
    <span className="fs-name fs-call" title={label}>
      <span className="fs-call-method">{parts.method}</span> <span className="fs-call-path">{parts.path ?? '/'}</span>
      <span className="fs-call-host">{parts.host}</span>
    </span>
  )
}

/** One table the flow writes: its EF operations and the columns written, each with who writes it. */
function TableCard({table, mark, name}: {table: TableEffect; mark: (id: string) => Mark | undefined; name: (id: string | null) => string}) {
  return (
    <div className="fs-table" data-entity-id={table.table} data-change={changeOf(table.status)} data-mark={mark(table.table)}>
      <p className="fs-table-name">
        {table.label}
        <Badge status={table.status} />
      </p>
      {table.operations.length ? (
        <p className="fs-operations">
          {table.operations.map(operation => (
            <span
              key={`${operation.name}-${operation.by}`}
              className="fs-operation"
              data-change-hue={changeOf(operation.status)}
              title={t(`在 ${name(operation.by)}`, `In ${name(operation.by)}`)}
            >
              {operation.name}
            </span>
          ))}
        </p>
      ) : null}
      <ul className="fs-list">
        {table.columns.map(column => (
          <li
            key={column.id}
            className="fs-column-item"
            data-entity-id={column.id}
            data-change={changeOf(column.status)}
            data-mark={mark(column.id)}
          >
            <span
              className="fs-name"
              title={t(`寫入者：${column.by.map(name).join('、')}`, `Written by ${column.by.map(name).join(', ')}`)}
            >
              <Name text={column.label} />
            </span>
            <Badge status={column.status} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A statement as the list names it: an ORM's by its operation and table (`update orders`), raw SQL by its tables. */
function statementName(statement: Effects['statements'][number]): string {
  if (statement.built) return statement.label
  return statement.tables.length ? statement.tables.join(t('、', ', ')) : t('（表名未知）', '(table unknown)')
}
