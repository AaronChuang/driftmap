// The architecture's details: the component picked in the diagram, or with none the scope it draws. What kind of place
// it is and where, how many types it holds (and in a comparison how many changed), and what it holds one level down,
// each a way in, so the architecture keeps the details column every other diagram has.
import {useMemo} from 'react'
import type {Scope} from './architecture.js'
import {childrenOf} from './architecture-children.js'
import {projectLabel, projectLanguage, relativeNamespace} from './architecture-scope.js'
import {levelWords} from './architecture-tab.js'
import {architectureChildLimit} from './constants.js'
import type {Models} from './view-models.js'
import {following, type Change} from './view-state.js'
import {t} from './words.js'

/** What a scope is, in words, and its name. */
function named(scope: Scope): {kind: string; name: string; where?: string | undefined} {
  if (scope.level === 'projects') {
    return scope.service
      ? {kind: t('服務', 'Service'), name: scope.service}
      : {kind: t('範圍', 'Scope'), name: t('全部專案', 'All projects')}
  }
  const language = projectLanguage(scope.project)
  if (scope.level === 'project') {
    return {kind: language ? t(`專案 · ${language}`, `Project · ${language}`) : t('專案', 'Project'), name: projectLabel(scope.project)}
  }
  return {
    kind: t('命名空間', 'Namespace'),
    name: relativeNamespace(scope.project, scope.namespace) || scope.namespace,
    where: projectLabel(scope.project),
  }
}

/** Whether two scopes are the same place. */
const sameScope = (a: Scope, b: Scope) => JSON.stringify(a) === JSON.stringify(b)

export function ArchitectureDetail({
  models,
  scope,
  drawnScope,
  comparing,
  go,
}: {
  models: Models
  /** The component the details are about: the one picked, else the scope drawn. */
  scope: Scope
  /** The scope the diagram draws. */
  drawnScope: Scope
  comparing: boolean
  go: (change: Change) => void
}) {
  const children = useMemo(() => childrenOf(models.structure, scope, comparing), [models, scope, comparing])
  const {kind, name, where} = named(scope)
  const types = children.reduce((sum, child) => sum + child.types, 0)
  const changed = children.reduce((sum, child) => sum + child.changedTypes, 0)
  const shown = children.slice(0, architectureChildLimit)
  const level = levelWords(scope)
  return (
    <aside className="ad-detail ad-entry-detail" aria-label={t(`${name} 的細節`, `Details of ${name}`)}>
      <div className="ad-detail-head">
        <div>
          <p className="ad-detail-kind">{kind}</p>
          <h2 className="ad-detail-name ad-entry-name" title={name}>
            {name}
          </h2>
          {where ? <p className="ad-detail-sub">{where}</p> : null}
        </div>
      </div>
      <dl className="ad-entry-facts">
        <dt>{t('型別', 'Types')}</dt>
        <dd>{comparing && changed ? t(`${types}，${changed} 個有變更`, `${types}, ${changed} changed`) : types}</dd>
        {scope.level === 'namespace' ? null : (
          <>
            <dt>{scope.level === 'projects' ? t('專案', 'Projects') : t('命名空間', 'Namespaces')}</dt>
            <dd>{children.length}</dd>
          </>
        )}
      </dl>
      {sameScope(scope, drawnScope) ? null : (
        <div className="ad-detail-links">
          <button type="button" onClick={() => go(following({scope}))}>
            <span>{t(`進入 ${name}`, `Open ${name}`)}</span>
            <span className="ad-detail-where">{t('架構圖 ›', 'Architecture ›')}</span>
          </button>
        </div>
      )}
      {shown.length ? (
        <section>
          <h3 className="ad-detail-heading">{t(`裡面的${level}`, `Its ${level}`)}</h3>
          <div className="ad-detail-list">
            {shown.map(child => (
              <button
                key={child.key}
                type="button"
                data-change={comparing && child.changed ? 'modified' : undefined}
                onClick={() => go(following(child.drill))}
              >
                <span className="ad-entry-mono">{child.label}</span>
                <span className="ad-detail-where">
                  {comparing && child.changedTypes ? `${child.types} ∼${child.changedTypes}` : child.types}
                </span>
              </button>
            ))}
          </div>
          {children.length > shown.length ? (
            <p className="ad-detail-sub">
              {t(`還有 ${children.length - shown.length} 個，在左側清單`, `${children.length - shown.length} more in the list`)}
            </p>
          ) : null}
        </section>
      ) : null}
    </aside>
  )
}
