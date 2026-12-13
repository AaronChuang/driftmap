// The picked type's relationships under the diagram: the types that use it and the types it uses. A click frames one
// where the diagram draws it, leaving the pick and the layout as they are; its arrow, or a double click, goes to it.
import {useMemo, useState} from 'react'
import {projectLabel, relativeNamespace} from './architecture-scope.js'
import {relationsLimit} from './constants.js'
import {Fold} from './detail-fold.js'
import {classLines} from './legend.js'
import {relationsOf, type Relation} from './relations.js'
import type {Models} from './view-models.js'
import {choosing, picking, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

interface Props {
  models: Models
  state: ViewState
  comparing: boolean
  go: (change: Change) => void
}

/** What a side's rows do: frame a type in the diagram, or go to it. */
interface Actions {
  marked: string | null
  onMark: (type: string) => void
  onOpen: (type: string) => void
}

const kindWord = (kind: string) => classLines.find(line => line.kind === kind)?.label ?? kind

function Row({relation, models, comparing, actions}: {relation: Relation; models: Models; comparing: boolean; actions: Actions}) {
  const info = models.structure.types.get(relation.type)
  const marked = actions.marked === relation.type
  return (
    <li data-marked={marked ? '' : undefined}>
      <button
        type="button"
        className="ad-relations-row"
        aria-pressed={marked}
        data-change={comparing && relation.status !== 'unchanged' ? relation.status : undefined}
        title={t('在圖上標出它的位置；按兩下前往', 'Frame it in the diagram; double-click to go to it')}
        onClick={() => actions.onMark(relation.type)}
        onDoubleClick={() => actions.onOpen(relation.type)}
      >
        <span className="ad-relations-name">{relation.label}</span>
        <span className="ad-relations-kind">{kindWord(relation.kind)}</span>
        {info ? (
          <span className="ad-relations-place" title={`${info.namespace} · ${info.project}`}>
            {relativeNamespace(info.project, info.namespace)} · {projectLabel(info.project)}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="ad-relations-go"
        aria-label={t(`前往 ${relation.label}`, `Go to ${relation.label}`)}
        title={t('前往：選取它，圖和細節跟著換', 'Go to it: pick it, and the diagram and details follow')}
        onClick={() => actions.onOpen(relation.type)}
      >
        →
      </button>
    </li>
  )
}

/** One side's relations, each side scrolling on its own; the first `relationsLimit` until the reader asks for all. */
function Side({
  heading,
  relations,
  models,
  comparing,
  actions,
}: {
  heading: string
  relations: Relation[]
  models: Models
  comparing: boolean
  actions: Actions
}) {
  const [all, setAll] = useState(false)
  const shown = all ? relations : relations.slice(0, relationsLimit)
  return (
    <section className="ad-relations-side" aria-label={heading}>
      <h3>
        {heading} <span className="ad-relations-count">{relations.length}</span>
      </h3>
      <ul>
        {relations.length === 0 ? <li className="ad-relations-none">{t('沒有', 'None')}</li> : null}
        {shown.map(relation => (
          <Row key={relation.type} relation={relation} models={models} comparing={comparing} actions={actions} />
        ))}
        {relations.length > shown.length ? (
          <li>
            <button type="button" className="ad-relations-more" onClick={() => setAll(true)}>
              {t(`顯示全部 ${relations.length} 個`, `Show all ${relations.length}`)}
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  )
}

/** The panel, for a picked type; nothing for a table or no pick. */
export function RelationsPanel({models, state, comparing, go}: Props) {
  const picked = state.picked !== null && models.code.types.has(state.picked) ? state.picked : null
  const relations = useMemo(() => (picked ? relationsOf(models.code, picked) : undefined), [models.code, picked])
  if (!picked || !relations) return null
  const actions: Actions = {
    marked: state.marked,
    onMark: type => go(current => ({marked: current.marked === type ? null : type})),
    // In the class diagram a related type becomes its focus; elsewhere it is picked, as a card would be.
    onOpen: type => go(state.tab === 'class' ? choosing(type) : picking(type)),
  }
  const name = models.code.types.get(picked)?.label ?? picked
  return (
    <div className="ad-relations">
      <Fold name="relations" label={t('關係', 'Relationships')} heading={t(`${name} 的關係`, `Relationships of ${name}`)}>
        <div className="ad-relations-sides" key={picked}>
          <Side heading={t('誰用到它', 'Used by')} relations={relations.users} models={models} comparing={comparing} actions={actions} />
          <Side heading={t('它用到誰', 'Uses')} relations={relations.used} models={models} comparing={comparing} actions={actions} />
        </div>
      </Fold>
    </div>
  )
}
