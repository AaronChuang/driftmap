// A file a renderer asks its host to save, sent in parts (`file-chunk`): an image of what it draws, say.
import {rendererLimits} from './frame.js'
import type {RendererMessage} from './messages.js'
import {envelopeKeys, keys} from './validation.js'

/** A file's key: 1 to 64 letters, digits or `_.:-`. */
const keyPattern = /^[\w.:-]{1,64}$/u

/** A file name the host saves under: a plain name, no path, ending in `.png` or `.svg`. */
export const savedFileName = /^[^\\/:*?"<>|\0]{1,200}\.(?:png|svg)$/u

const base64 = /^[\d+/=a-z]*$/iu

/** A `file-chunk`: its key, file name, part number, part count and base64 data, nothing else. */
export function fileChunk(message: Record<string, unknown>): RendererMessage | undefined {
  if (!keys(message, [...envelopeKeys, 'key', 'name', 'index', 'total', 'data'])) return undefined
  const {key, name, index, total, data} = message
  if (typeof key !== 'string' || !keyPattern.test(key)) return undefined
  if (typeof name !== 'string' || !savedFileName.test(name)) return undefined
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 1 || total > rendererLimits.fileChunks) return undefined
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= total) return undefined
  if (typeof data !== 'string' || data.length > rendererLimits.fileChunkLength || !base64.test(data)) return undefined
  return {type: 'file-chunk', key, name, index, total, data}
}
