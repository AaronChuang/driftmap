// What the desktop app adds to each viewer page: a button back to the repositories at the start of the viewer's
// header (none on a page without it), and the saver the diagram's
// "Save PNG" hands its image to (host/core's file saver), which asks where to save it and says how that went.
if (location.hostname === '127.0.0.1') {
  // The language the app speaks: given in the page's address when the app opens it, and kept for the pages after
  // (a reload, the viewer's own navigation). Projections' host reads it as the locale it gives renderers.
  const asked = new URLSearchParams(location.search).get('driftmap-locale')
  let locale = asked
  try {
    if (asked) localStorage.setItem('driftmap-locale', asked)
    else locale = localStorage.getItem('driftmap-locale')
  } catch {
    // Without storage, only the address says the language.
    locale = asked
  }
  globalThis.driftmapLocale = locale ?? navigator.language
  const chinese = globalThis.driftmapLocale.toLowerCase().startsWith('zh')
  const words = chinese
    ? {repositories: '專案', repositoriesTitle: '回到專案清單', saved: '已儲存', failed: '儲存失敗'}
    : {repositories: 'Repositories', repositoriesTitle: 'Back to the repositories', saved: 'Saved', failed: 'Could not save'}

  const base64 = bytes => {
    let text = ''
    for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
    return btoa(text)
  }

  addEventListener('DOMContentLoaded', () => {
    // Bottom left, above the viewer's status bar: what was saved.
    const bar = document.createElement('div')
    bar.style.cssText =
      'position:fixed;left:12px;bottom:40px;z-index:2147483647;display:flex;align-items:center;gap:8px;' +
      'font:600 12px system-ui,sans-serif;color:#e6edf3'
    const back = document.createElement('button')
    back.type = 'button'
    back.textContent = `← ${words.repositories}`
    back.title = words.repositoriesTitle
    // It takes the header's colours, outlined like its other controls.
    back.style.cssText =
      'flex:none;border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:6px;padding:2px 8px;' +
      'background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer'
    back.addEventListener('click', () => {
      location.href = 'driftmap://start'
    })
    const note = document.createElement('span')
    note.style.cssText =
      'display:none;max-width:60vw;padding:6px 10px;border-radius:8px;background:rgba(22,30,46,0.92);' +
      'box-shadow:0 2px 10px rgba(0,0,0,0.35);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
    bar.append(note)
    document.body.append(bar)

    // Only a viewer page has the header, which the viewer may draw again: the button goes first in whichever one is
    // shown. Other pages served from 127.0.0.1 (the start page in a development build) get none.
    const place = () => {
      const header = document.querySelector('.pi-viewer-header')
      if (header && back.parentElement !== header) header.prepend(back)
    }
    place()
    new MutationObserver(place).observe(document.body, {childList: true, subtree: true})

    let hide = 0
    const show = (text, detail) => {
      note.textContent = text
      note.title = detail ?? text
      note.style.display = 'inline-block'
      clearTimeout(hide)
      hide = setTimeout(() => (note.style.display = 'none'), 6000)
    }

    globalThis.driftmapSaveFile = async (name, file) => {
      try {
        const data = base64(new Uint8Array(await file.arrayBuffer()))
        const path = await globalThis.__TAURI__.core.invoke('save_file', {name, data})
        if (path) show(`${words.saved}: ${path}`)
      } catch (error) {
        const reason = String(error?.message ?? error)
        console.error('Driftmap could not save', name, error)
        show(`${words.failed}: ${reason}`, reason)
      }
    }
  })
}
