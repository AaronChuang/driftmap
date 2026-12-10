import {useCallback} from 'react'
import type {RendererClient, SourceRange} from '@githubnext/projections-renderer-sdk/client'

/** What a renderer asks its host for beyond the document: lines of a source file, and saving a file it made. */
export function useHostRequests(client: RendererClient | undefined) {
  const requestSource = useCallback(
    (range: SourceRange) => client?.requestSource(range) ?? Promise.reject(new Error('The renderer is not connected')),
    [client],
  )
  const saveFile = useCallback(
    (name: string, bytes: Uint8Array) => client?.saveFile(name, bytes) ?? Promise.reject(new Error('The renderer is not connected')),
    [client],
  )
  return {requestSource, saveFile}
}
