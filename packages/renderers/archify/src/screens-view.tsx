// The affected screens on the change summary: each page by its route, its components, and the controls on them whose
// flow reaches a change, each opening its sequence diagram. Read by people who don't read code, so it names what they
// see: the page's address and the words on the controls.
import type {Screen, ScreenEntry} from './screens.js'
import {t} from './words.js'

/** What an entry's status reads as beside it: new or gone; nothing for one whose flow merely reaches a change. */
function statusWords(status: string): string | undefined {
  if (status === 'added') return t('新增', 'new')
  if (status === 'removed') return t('移除', 'removed')
  return undefined
}

/** A control as a person meets it: its trigger (`(click) <button> Save`), else the entry's own name. */
function controlOf({entry}: ScreenEntry): string {
  return entry.detail ?? entry.label
}

export function ScreensAffected({screens, onEntry}: {screens: readonly Screen[]; onEntry: (id: string) => void}) {
  if (screens.length === 0) return null
  const routed = screens.filter(screen => screen.path !== undefined).length
  return (
    <>
      <h2 className="ad-summary-heading">
        {routed ? t(`受影響的畫面：${routed} 個頁面`, `Screens affected: ${routed} pages`) : t('受影響的畫面', 'Screens affected')}
      </h2>
      <ul className="ad-screens">
        {screens.map(screen => (
          <li key={screen.path ?? ''} className="ad-screen">
            <code className="ad-screen-path">{screen.path ?? t('沒有對應到路由的元件', 'Components no route shows')}</code>
            <ul>
              {screen.components.map(component => (
                <li key={component.owner}>
                  <span className="ad-screen-component">{component.label}</span>
                  <ul className="ad-screen-controls">
                    {component.entries.map(each => (
                      <li key={each.entry.id}>
                        <button type="button" title={each.entry.label} onClick={() => onEntry(each.entry.id)}>
                          {controlOf(each)}
                        </button>
                        {statusWords(each.status) ? <span data-change-hue={each.status}>{statusWords(each.status)}</span> : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  )
}
