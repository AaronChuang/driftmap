// The renderer requests a page answers on its own rather than through the frame's state: lines of source
// (`source-request`) and files to save (`file-chunk`).
import type {HostMessage, RendererMessage} from '@githubnext/projections-renderer-sdk/protocol'
import {receiveFileChunk} from './files.js'
import {answerSourceRequest} from './sources.js'

/** Answers `message` with `send` when it is one of these requests; any other message is the frame's to handle. */
export function handleRequest(message: RendererMessage, send: (message: HostMessage) => void): void {
  if (message.type === 'source-request') answerSourceRequest(message, send)
  else if (message.type === 'file-chunk') receiveFileChunk(message)
}
