// A renderer's request for lines of a repository file (`source-request`), and the host's answer (`source`).
import {rendererLimits} from './frame.js'
import type {HostMessage, RendererMessage} from './messages.js'
import {envelopeKeys, keys} from './validation.js'

/** A request's key: 1 to 64 letters, digits or `_.:-`. */
export const sourceKeyPattern = /^[\w.:-]{1,64}$/u

const line = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

/** A file path a request may name: relative, with `/` separators and no `.` or `..` segment. */
export function sourcePath(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > rendererLimits.textLength) return false
  if (value.startsWith('/') || value.includes('\\') || value.includes('\0')) return false
  return value.split('/').every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

/** A `source-request`: its key, side, path and a line range of at most `rendererLimits.sourceLines` lines. */
export function sourceRequest(message: Record<string, unknown>): RendererMessage | undefined {
  if (!keys(message, [...envelopeKeys, 'key', 'side', 'path', 'from', 'to'])) return undefined
  const {key, side, path, from, to} = message
  if (typeof key !== 'string' || !sourceKeyPattern.test(key)) return undefined
  if (side !== 'before' && side !== 'after') return undefined
  if (!sourcePath(path) || !line(from) || !line(to) || to < from || to - from >= rendererLimits.sourceLines) return undefined
  return {type: 'source-request', key, side, path, from, to}
}

/** A `source`: a request's key and either its `text` or the host's `error`, nothing else. */
export function source(message: Record<string, unknown>): HostMessage | undefined {
  if (!keys(message, [...envelopeKeys, 'key', 'text', 'error'])) return undefined
  const {key, text, error} = message
  if (typeof key !== 'string' || !sourceKeyPattern.test(key)) return undefined
  if (typeof text === 'string' && text.length <= rendererLimits.sourceLength && error === undefined) return {type: 'source', key, text}
  if (typeof error === 'string' && error.length <= rendererLimits.textLength && text === undefined) return {type: 'source', key, error}
  return undefined
}
