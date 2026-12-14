// The view's keys, in one sheet a reader opens with ? (or its button beside the find box), so the keyboard model is
// something to look up rather than to guess.
import {useCallback, useEffect, useRef} from 'react'
import {findKeys} from './jump-keys.js'
import {t} from './words.js'

/** The platform's command key as it writes it: ⌘ on a Mac, Ctrl elsewhere. */
const command = () => (/mac/iu.test(globalThis.navigator.userAgent) ? '⌘' : 'Ctrl ')

/** Each group of keys: where they work, and each key with what it does. */
const sheet = (): {where: string; keys: [string, string][]}[] => [
  {
    where: t('任何地方', 'Anywhere'),
    keys: [
      [findKeys(), t('搜尋並前往型別、入口、資料表、命名空間或專案', 'Find and go to a type, entry, table, namespace or project')],
      [`${command()}[  ${command()}]`, t('上一步、下一步', 'Back, forward')],
      ['?', t('這份快速鍵說明', 'These keys')],
      ['Esc', t('關閉對話框，或取消選取', 'Close a dialog, or clear the selection')],
    ],
  },
  {
    where: t('分頁列', 'The tabs'),
    keys: [
      ['← →', t('換到上一個、下一個分頁', 'The previous or next tab')],
      ['Home  End', t('第一個、最後一個分頁', 'The first or last tab')],
    ],
  },
  {
    where: t('結構樹與清單', 'The structure and the lists'),
    keys: [
      ['↑ ↓', t('上一列、下一列', 'The previous or next row')],
      ['← →', t('收起、展開，或到上一層、下一層', 'Close or open, or go up or in')],
      ['Enter', t('選取', 'Choose')],
    ],
  },
  {
    where: t('比較兩個版本時', 'Comparing two revisions'),
    keys: [
      ['n  p', t('開啟「先看這些」的下一項、上一項', 'Open the next or previous of 「先看這些」')],
      ['Esc', t('收起「先看這些」的位置列', 'Put away the 「先看這些」 bar')],
    ],
  },
  {
    where: t('圖', 'A diagram'),
    keys: [
      ['Tab', t('進入圖，再用方向鍵在卡片間移動', 'Into the diagram; then the arrows move between its cards')],
      ['Enter', t('選取卡片，細節欄跟著換', 'Pick a card; the details follow')],
      ['+  −  0', t('放大、縮小、回到打開時的大小', 'Zoom in, out, back to its opening size')],
    ],
  },
]

/** Opens the sheet on ? typed anywhere but in a text field. */
export function useShortcutKey(open: () => void) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '?' || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      event.preventDefault()
      open()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [open])
}

export function ShortcutsButton({onOpen}: {onOpen: () => void}) {
  return (
    <button type="button" className="ad-jump-open" onClick={onOpen} title={t('快速鍵（?）', 'Keys (?)')} aria-label={t('快速鍵', 'Keys')}>
      ?
    </button>
  )
}

export function ShortcutSheet({onClose}: {onClose: () => void}) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => close.current?.focus(), [])
  // What had the focus before the sheet opened takes it back when the sheet closes.
  const opener = useRef(globalThis.document.activeElement)
  const dismiss = useCallback(() => {
    onClose()
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus()
  }, [onClose])
  // Esc, or ? again, closes it wherever the focus is.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== '?') return
      event.preventDefault()
      dismiss()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [dismiss])
  return (
    <div className="ad-jump-backdrop">
      <section className="ad-jump ad-keys" role="dialog" aria-modal="true" aria-label={t('快速鍵', 'Keys')}>
        <header className="ad-keys-head">
          <h2>{t('快速鍵', 'Keys')}</h2>
          <button ref={close} type="button" className="ad-inspect-close" onClick={dismiss} aria-label={t('關閉', 'Close')}>
            ✕
          </button>
        </header>
        {sheet().map(group => (
          <section key={group.where} className="ad-keys-group" aria-label={group.where}>
            <h3>{group.where}</h3>
            <dl>
              {group.keys.map(([keys, what]) => (
                <div key={keys}>
                  <dt>
                    <kbd>{keys}</kbd>
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </section>
    </div>
  )
}
