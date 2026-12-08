// How renderer frames on a page answer a renderer's `source-request`: the page's reader of repository files.
import {rendererLimits, type HostMessage, type RendererMessage} from '@githubnext/projections-renderer-sdk/protocol'

/** Lines of a project file at one side's revision, as a renderer asks for them. */
export interface RendererSourceRange {
  side: 'before' | 'after'
  path: string
  from: number
  to: number
}

/** Reads a range of a file at the revision a side shows; rejects with the reason it can't. */
export type RendererSourceReader = (range: RendererSourceRange) => Promise<string>

let pageReader: RendererSourceReader | undefined

/**
 * Sets how renderer frames on this page answer `source-request`s, for a page that can read the repository at the
 * revisions it shows; `undefined` stops, and frames then answer that the host reads no files.
 */
export function setRendererSources(reader: RendererSourceReader | undefined): void {
  pageReader = reader
}

/** Answers a renderer's `source-request` with `send`: the lines the page's reader returns, or why it gives none. */
export function answerSourceRequest(
  message: Extract<RendererMessage, {type: 'source-request'}>,
  send: (message: HostMessage) => void,
): void {
  const {key, side, path, from, to} = message
  const refuse = (error: unknown) =>
    send({type: 'source', key, error: (error instanceof Error ? error.message : String(error)).slice(0, rendererLimits.textLength)})
  if (!pageReader) {
    refuse("This host doesn't read repository files")
    return
  }
  pageReader({side, path, from, to}).then(text => send({type: 'source', key, text: text.slice(0, rendererLimits.sourceLength)}), refuse)
}
