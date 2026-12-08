// How renderer frames on a page answer a renderer's `source-request`: the page's reader of repository files.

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

/** The page's reader, if it set one. */
export function pageRendererSources(): RendererSourceReader | undefined {
  return pageReader
}
