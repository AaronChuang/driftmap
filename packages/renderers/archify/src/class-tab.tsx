// The class diagram's tab: the types to focus on, and the diagram of the focus and the types around it.
import {useMemo} from 'react'
import {renderClassDiagram} from './archify/render.js'
import {classLines, Legend} from './legend.js'
import {ListHeading} from './list-heading.js'
import {focusDiagram, typesOf, type Model} from './model.js'
import type {Inside} from './scope.js'
import {Name} from './name.js'
import {DiagramPane} from './pane.js'
import {changeNote, itemChange, typePlace, type PaneCommon} from './view-shared.js'
import {choosing, filtered, filtering, type Change, type ViewState} from './view-state.js'
import {t} from './words.js'

export function useClassTab(code: Model, comparing: boolean, state: ViewState, inside: Inside) {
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
  // A focus the scope has moved away from gives way to the scope's first type.
  const focus = (state.chosen && code.types.has(state.chosen) && inside(state.chosen) ? state.chosen : listed[0]?.id) ?? null
  const {tab, allMembers, dimUnused} = state
  const drawn = useMemo(() => {
    if (tab !== 'class' || !focus) return undefined
    const made = focusDiagram(code, focus, {comparing, allMembers, dimUnused})
    return made ? {...made, rendered: renderClassDiagram(made.diagram)} : undefined
  }, [tab, code, focus, comparing, allMembers, dimUnused])
  return {types, changed, unused, listed, focus, drawn}
}

export type ClassTab = ReturnType<typeof useClassTab>

/** The types to focus the class diagram on. */
export function ClassList({
  tab,
  code,
  comparing,
  state,
  go,
}: {
  tab: ClassTab
  code: Model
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
        <ul>
          {tab.listed.map(type => (
            <li key={type.id}>
              <button
                type="button"
                className="ad-type"
                aria-pressed={type.id === tab.focus}
                data-change={itemChange(comparing, type)}
                data-unused={code.unusedTypes.has(type.id) ? '' : undefined}
                onClick={() => go(choosing(type.id))}
              >
                <span className="ad-type-name" title={type.label}>
                  <Name text={type.label} />
                  {code.unusedTypes.has(type.id) ? (
                    <span className="ad-unused-tag" title={t('沒有其他型別引用它', 'No other type refers to it')}>
                      {t('未被引用？', 'Unreferenced?')}
                    </span>
                  ) : null}
                </span>
                <span className="ad-type-place">
                  {[typePlace(type), comparing ? changeNote(type) : undefined].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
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
      rendered={drawn.rendered}
      edges={drawn.diagram.relationships}
      centre="t0"
      select={cards.select(drawn.typeOf)}
      mark={cards.mark(drawn.typeOf)}
      onPick={cards.pick(drawn.typeOf)}
      nameOf={cards.names(drawn.typeOf)}
      controls={
        <>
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
