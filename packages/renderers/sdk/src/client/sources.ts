// A renderer's requests for lines of repository files (`source-request`), and the host's answers (`source`).
import {rendererLimits, type HostMessage, type RendererMessage} from '../protocol.js'

/** Which lines of which file at which side's revision. */
export interface SourceRange {
  /** The revision to read: the comparison's before or after side, or the one extraction's. */
  side: 'before' | 'after'
  /** The file, repository-relative. */
  path: string
  /** The first line, from 1. */
  from: number
  /** The last line, inclusive. */
  to: number
}

/**
 * The source requests of one connection: one per range, settled by the host's answer, a timeout or `dispose`. `error`
 * makes the rejection, so it is the client's own error type.
 */
export function sourceRequests(view: Window, post: (message: RendererMessage) => void, error: (message: string) => Error) {
  const byRange = new Map<string, Promise<string>>()
  const pending = new Map<string, (text: string | Error) => void>()
  let next = 0
  return {
    request(range: SourceRange): Promise<string> {
      const id = `${range.side}|${range.path}|${range.from}|${range.to}`
      const existing = byRange.get(id)
      if (existing) return existing
      const key = `s${++next}`
      const promise = new Promise<string>((resolve, reject) => {
        let timer = 0
        const settle = (text: string | Error) => {
          if (!pending.delete(key)) return
          view.clearTimeout(timer)
          if (typeof text === 'string') resolve(text)
          else {
            // A failed request may be asked again.
            byRange.delete(id)
            reject(text)
          }
        }
        timer = view.setTimeout(() => settle(error('The host did not supply the source')), rendererLimits.sourceTimeoutMs)
        pending.set(key, settle)
      })
      byRange.set(id, promise)
      post({type: 'source-request', key, ...range})
      return promise
    },
    /** `deliver`, after answering `source` messages, which go no further. */
    first(deliver: (message: HostMessage) => void): (message: HostMessage) => void {
      return message => {
        if (message.type === 'source') pending.get(message.key)?.(message.text ?? error(message.error))
        else deliver(message)
      }
    },
    dispose(): void {
      for (const settle of pending.values()) settle(error('The renderer was disposed'))
    },
  }
}
