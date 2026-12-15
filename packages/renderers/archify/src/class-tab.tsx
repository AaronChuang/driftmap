// The class diagram's tab: the types to focus on, and the diagram of the focus and the types around it.
import {useMemo} from 'react'
import {renderClassDiagram} from './archify/render.js'
import {classLines, Legend} from './legend.js'
import {ListHeading} from './list-heading.js'
import {focusDiagram, typesOf, type Model} from './model.js'

import type {Inside} from './scope.js'
import {Name} from './name.js'
import {DiagramPane} from './pane.js'
import {changeNote, itemChange, Notes, typePlace, type PaneCommon} from './view-shared.js'
import {choosing, filtered, filtering, type Change, type ViewState} from './view-state.js'
import {nounCount, t} from './words.js'
import {projectLabel, relativeNamespace} from './architecture-scope.js'
import {groupBy, GroupTree, type TreeGroup} from './group-tree.js'
import {entriesThrough, type SequenceModel} from './sequence.js'
import {roleOf} from './sequence-roles.js'
import type {Models} from './view-models.js'

/** A type as the list holds it. */
type ListedType = ReturnType<typeof typesOf>[number]

export function useClassTab(code: Model, comparing: boolean, state: ViewState, inside: Inside, flows: SequenceModel) {
  const types = useMemo(() => typesOf(code, comparing).filter(type => inside(type.id)), [code, comparing, inside])
  const changed = comparing ? types.filter(type => type.changed).length : 0
  const unused = useMemo(() => types.filter(type => code.unusedTypes.has(type.id)).length, [types, code])
  const listed = useMemo(
    () =>
      filtered(
        types.filter(type => !state.onlyUnused || code.unusedTypes.has(type.id)),
        state.types,
        {changed: type => type.changed, text: type => `${type.label} ${typePlace(type) ?? ''}`, anyChanged: changed > 0},
      ),
    [types, state.onlyUnused, state.types, code, changed],
  )
  const {tab, allMembers, dimUnused} = state
  const kept = state.chosen && code.types.has(state.chosen) && inside(state.chosen) ? state.chosen : null
  // With no focus chosen (or one the scope has moved away from), a single revision starts where most entries pass,
  // the type a reader new to the code most needs; a comparison starts at its first change.
  const hub = useMemo(
    () => (tab === 'class' && kept === null && !changed ? hubOf(flows, listed) : undefined),
    [tab, kept, changed, flows, listed],
  )
  const focus = kept ?? hub?.type ?? listed[0]?.id ?? null
  const drawn = useMemo(() => {
    if (tab !== 'class' || !focus) return undefined
    const made = focusDiagram(code, focus, {comparing, allMembers, dimUnused})
    return made ? {...made, rendered: renderClassDiagram(made.diagram)} : undefined
  }, [tab, code, focus, comparing, allMembers, dimUnused])
  return {types, changed, unused, listed, focus, drawn, hub: focus === hub?.type ? hub : undefined}
}

export type ClassTab = ReturnType<typeof useClassTab>

/**
 * Of the types listed that do the work (not a static utility, a data object or an interface, which a flow only passes
 * through on its way), the one the most entries' flows pass through, and how many; none when no flow passes any.
 */
function hubOf(flows: SequenceModel, listed: readonly ListedType[]): {type: string; entries: number} | undefined {
  const through = entriesThrough(flows)
  const [best] = listed
    .filter(type => roleOf(flows, type.id) === 'actor' && type.data.typeKind !== 'interface')
    .map(type => ({type: type.id, entries: through.get(type.id)?.length ?? 0}))
    .filter(each => each.entries > 0)
    .toSorted((a, b) => b.entries - a.entries)
  return best
}

/** A type's row in the list: its name (dimmed and tagged when possibly unreferenced) over its kind or its change. */
function TypeRow({type, code, comparing}: {type: ListedType; code: Model; comparing: boolean}) {
  const unused = code.unusedTypes.has(type.id)
  const kind = typeof type.data.typeKind === 'string' ? type.data.typeKind : undefined
  const note = [kind, comparing ? changeNote(type) : undefined].filter(Boolean).join(' · ')
  return (
    <>
      <span className="ad-entry-line" data-unused={unused ? '' : undefined}>
        <Name text={type.label} />
        {unused ? (
          <span className="ad-unused-tag" title={t('沒有其他型別引用它', 'No other type refers to it')}>
            {t('未被引用？', 'Unreferenced?')}
          </span>
        ) : null}
      </span>
      {note ? (
        <span className="ad-entry-route" data-change={itemChange(comparing, type)}>
          {note}
        </span>
      ) : null}
    </>
  )
}

/** The types by project, then by namespace, each namespace's in the order their names sort. */
function typeGroups(types: readonly ListedType[], places: Models['structure']['types']): TreeGroup<ListedType>[] {
  const place = (type: ListedType) => places.get(type.id) ?? {project: '', namespace: ''}
  return groupBy(
    types,
    type => place(type).project,
    project => projectLabel(project) || t('其他', 'Other'),
    'p>',
    (mine, path) => ({
      items: [],
      groups: groupBy(
        mine,
        type => place(type).namespace,
        (namespace, first) => relativeNamespace(place(first).project, namespace) || namespace || t('（無命名空間）', '(no namespace)'),
        `${path}>`,
        inner => ({items: inner.toSorted((a, b) => a.label.localeCompare(b.label)), groups: []}),
      ),
    }),
  )
}

/** The types to focus the class diagram on. */
export function ClassList({
  tab,
  code,
  places,
  comparing,
  state,
  go,
}: {
  tab: ClassTab
  code: Model
  /** Where each type is, by project and namespace, which the list groups it by. */
  places: Models['structure']['types']
  comparing: boolean
  state: ViewState
  go: (change: Change) => void
}) {
  return (
    <nav className="ad-types" aria-label={t('型別', 'Types')}>
      <ListHeading
        comparing={comparing}
        changed={tab.changed}
        total={tab.types.length}
        title={t('型別', 'Types')}
        noun={t('型別', 'types')}
        scope={state.types.scope}
        setScope={scope => go(filtering('types', {scope}))}
        query={state.types.query}
        setQuery={query => go(filtering('types', {query}))}
      />
      {tab.unused ? (
        <button
          type="button"
          className="ad-unused-filter"
          aria-pressed={state.onlyUnused}
          onClick={() => go(() => ({onlyUnused: !state.onlyUnused}))}
        >
          {t(`只看可能未被引用的（${tab.unused}）`, `Only possibly unreferenced (${tab.unused})`)}
        </button>
      ) : null}
      {tab.listed.length ? (
        <GroupTree
          groups={typeGroups(tab.listed, places)}
          items={{
            key: type => type.id,
            changed: type => type.changed,
            row: type => <TypeRow type={type} code={code} comparing={comparing} />,
            title: type => type.label,
            choose: type => go(choosing(type.id)),
            count: n => t(`${n} 個型別`, nounCount(n, 'type', 'types')),
          }}
          chosen={tab.focus}
          comparing={comparing}
          searching={state.types.query.trim() !== ''}
          label={t('型別', 'Types')}
        />
      ) : (
        <p className="ad-none">{t('沒有符合的型別。', 'No types match.')}</p>
      )}
    </nav>
  )
}

/** The class diagram of the focus, with the switches for unchanged and possibly unused members. */
export function ClassPane({
  tab,
  state,
  go,
  comparing,
  cards,
}: {tab: ClassTab; state: ViewState; go: (change: Change) => void} & PaneCommon) {
  const drawn = tab.drawn
  if (!drawn) return null
  const unusedShown = drawn.unused > 0
  return (
    <DiagramPane
      // Read at a size its member rows stay legible, centred on the focus; a large neighbourhood scrolls.
      fit="width"
      rendered={drawn.rendered}
      edges={drawn.diagram.relationships}
      centre="t0"
      select={cards.select(drawn.typeOf)}
      mark={cards.mark(drawn.typeOf)}
      onPick={cards.pick(drawn.typeOf)}
      nameOf={cards.names(drawn.typeOf)}
      controls={
        <>
          {tab.hub ? (
            <Notes
              texts={[
                t(
                  `從經過最多入口、實際做事的型別開始（${tab.hub.entries} 個入口）`,
                  `Starting at the working type most entries pass through (${tab.hub.entries})`,
                ),
              ]}
            />
          ) : null}
          {drawn.hidden || state.allMembers ? (
            <button type="button" aria-pressed={state.allMembers} onClick={() => go(() => ({allMembers: !state.allMembers}))}>
              {state.allMembers
                ? t('只顯示變更的成員', 'Show changed members only')
                : t(`顯示未變更的 ${drawn.hidden} 個成員`, `Show ${drawn.hidden} unchanged members`)}
            </button>
          ) : null}
          {unusedShown ? (
            <button type="button" aria-pressed={state.dimUnused} onClick={() => go(() => ({dimUnused: !state.dimUnused}))}>
              {t(`淡化 ${drawn.unused} 個可能未使用的成員`, `Dim ${drawn.unused} possibly unused members`)}
            </button>
          ) : null}
        </>
      }
      hint={t('點卡片可以看它的關係，或切換成焦點', 'Click a card to see its relationships, or to focus on it')}
      legend={
        <Legend
          lines={classLines}
          kinds={new Set(drawn.diagram.relationships.map(each => each.kind))}
          comparing={comparing}
          dimmed={state.dimUnused && unusedShown}
        />
      }
      actions={card => {
        const type = drawn.typeOf.get(card)
        if (!type) return null
        return type === tab.focus ? (
          <span className="ad-actions-note">{t('目前的焦點', 'In focus')}</span>
        ) : (
          <button type="button" onClick={() => go(() => ({chosen: type, allMembers: false}))}>
            {t('設為焦點', 'Focus on it')}
          </button>
        )
      }}
    />
  )
}
