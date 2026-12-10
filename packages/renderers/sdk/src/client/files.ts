// Saving a file through the host (`file-chunk`): a renderer's sandboxed frame can't download one itself.
import {fileBurstPauseMs, fileEncodeBlock, fileKeyRadix} from '../constants.js'
import {rendererLimits, type RendererMessage} from '../protocol.js'

let sent = 0

/**
 * Sends `bytes` to the host to save as `name`, in parts (`rendererLimits.fileChunks` at most), paced at half the
 * host's sustained message rate so the parts never trip its limit.
 */
export async function sendFile(view: Window, post: (message: RendererMessage) => void, name: string, bytes: Uint8Array): Promise<void> {
  const data = base64(view, bytes)
  const length = rendererLimits.fileChunkLength
  const total = Math.max(1, Math.ceil(data.length / length))
  if (total > rendererLimits.fileChunks) throw new RangeError(`${name} is too large to save`)
  sent += 1
  const key = `file-${sent}-${Date.now().toString(fileKeyRadix)}`
  const burst = Math.floor(rendererLimits.messagesPerSecond / 2)
  for (let index = 0; index < total; index++) {
    if (index > 0 && index % burst === 0) {
      await new Promise(resolve => {
        view.setTimeout(resolve, fileBurstPauseMs)
      })
    }
    post({type: 'file-chunk', key, name, index, total, data: data.slice(index * length, (index + 1) * length)})
  }
}

function base64(view: Window, bytes: Uint8Array): string {
  let text = ''
  for (let start = 0; start < bytes.length; start += fileEncodeBlock) {
    text += String.fromCharCode(...bytes.subarray(start, start + fileEncodeBlock))
  }
  return view.btoa(text)
}
