// How renderer frames on a page save the files renderers ask for (`file-chunk`): by default, as a download.
import type {RendererMessage} from '@githubnext/projections-renderer-sdk/protocol'
import {downloadUrlLifetimeMs, rendererFilesArriving} from '../constants.js'

/** Saves a file a renderer asked for. */
export type RendererFileSaver = (name: string, file: Blob) => void

/** Files whose parts are still arriving, by key. A page keeps a few at a time; a stalled one gives way. */
const arriving = new Map<string, {name: string; parts: (string | undefined)[]; count: number}>()

let pageSaver: RendererFileSaver | undefined

/**
 * Sets how renderer frames on this page save files. Without one, a saver the page that embeds the viewer put on
 * `globalThis.driftmapSaveFile` (a desktop app's, which asks where) saves them, else the browser downloads them.
 */
export function setRendererFileSaver(saver: RendererFileSaver | undefined): void {
  pageSaver = saver
}

function saverOf(): RendererFileSaver {
  if (pageSaver) return pageSaver
  const embedded: unknown = Reflect.get(globalThis, 'driftmapSaveFile')
  if (typeof embedded !== 'function') return download
  return (name, file) => {
    Reflect.apply(embedded, globalThis, [name, file])
  }
}

/** Takes one part of a file; once every part has arrived, saves the file. */
export function receiveFileChunk(message: Extract<RendererMessage, {type: 'file-chunk'}>): void {
  let file = arriving.get(message.key)
  if (!file) {
    if (arriving.size >= rendererFilesArriving) {
      const oldest = arriving.keys().next()
      if (!oldest.done) arriving.delete(oldest.value)
    }
    file = {name: message.name, parts: Array.from({length: message.total}, () => undefined), count: 0}
    arriving.set(message.key, file)
  }
  if (file.name !== message.name || file.parts.length !== message.total || file.parts[message.index] !== undefined) return
  file.parts[message.index] = message.data
  file.count += 1
  if (file.count < file.parts.length) return
  arriving.delete(message.key)
  const bytes = Uint8Array.from(atob(file.parts.join('')), character => character.charCodeAt(0))
  saverOf()(file.name, new Blob([bytes], {type: file.name.endsWith('.svg') ? 'image/svg+xml' : 'image/png'}))
}

/** Downloads `file` as `name` from this page. */
function download(name: string, file: Blob): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, downloadUrlLifetimeMs)
}
