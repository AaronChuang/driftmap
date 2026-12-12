// The repository's viewer server, as Driftmap's own page reaches it: through the desktop app, which forwards each
// request (`viewer_api`), since the page is the app's and the server answers no other origin.
import type {Extraction} from '@githubnext/projections-schemas'

interface Invoke {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The desktop app's command bridge (`withGlobalTauri`). */
function bridge(): Invoke {
  const tauri: unknown = Reflect.get(globalThis, '__TAURI__')
  const core: unknown = isRecord(tauri) ? tauri.core : undefined
  const call: unknown = isRecord(core) ? core.invoke : undefined
  if (typeof call !== 'function') throw new TypeError('This page runs in the Driftmap app only')
  return {
    invoke: (command, args) => {
      const answer: unknown = Reflect.apply(call, core, [command, args])
      return Promise.resolve(answer)
    },
  }
}

/** A request to the viewer server's API, by its path under the server (`api/jobs`), and its JSON answer. */
export function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  return bridge().invoke('viewer_api', {method, path, body: body ?? null})
}

/** Hands a file to the app, which asks where to save it. */
export async function saveFile(name: string, bytes: Uint8Array): Promise<void> {
  let binary = ''
  for (const byte of bytes) binary += String.fromCodePoint(byte)
  await bridge().invoke('save_file', {name, data: btoa(binary)})
}

/** An extraction the server made, and the projection it is of. */
export interface Extracted {
  projection: {id: string; title: string}
  extraction: Extraction
}

/** Which part of a composed extraction a running job is on, and every part with its time once done. */
export interface Progress {
  step: number
  steps: number
  subject: string
  parts: {subject: string; ms?: number | undefined; failed?: boolean | undefined}[]
  joining: boolean
}

/** A job the server runs: still running, or done with its extraction or why it failed. */
export interface Job {
  id: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  extracted?: Extracted | undefined
  progress?: Progress | undefined
  problem?: string | undefined
}

/**
 * Whether `value` has an extraction document's envelope, as the Inspector checks a job's documents: the server
 * validated the extraction against its schema before it answered.
 */
function isDocument(value: unknown): value is {projection: Record<string, unknown>; extraction: Extraction} {
  return isRecord(value) && value.format === 'projections.extraction' && isRecord(value.projection) && isRecord(value.extraction)
}

/** An extraction document's projection and extraction, when `value` is one. */
function extractedOf(value: unknown): Extracted | undefined {
  if (!isDocument(value)) return undefined
  const {id, title} = value.projection
  if (typeof id !== 'string') return undefined
  return {projection: {id, title: typeof title === 'string' ? title : id}, extraction: value.extraction}
}

function progressOf(value: unknown): Progress | undefined {
  if (!isRecord(value) || typeof value.step !== 'number' || typeof value.steps !== 'number') return undefined
  const parts = Array.isArray(value.parts) ? value.parts.filter(isRecord) : []
  return {
    step: value.step,
    steps: value.steps,
    subject: typeof value.subject === 'string' ? value.subject : '',
    parts: parts.map(part => ({
      subject: typeof part.subject === 'string' ? part.subject : '',
      ms: typeof part.ms === 'number' ? part.ms : undefined,
      failed: part.failed === true,
    })),
    joining: value.joining === true,
  }
}

function jobOf(value: unknown): Job {
  if (!isRecord(value) || typeof value.id !== 'string') throw new Error('The viewer answered with no job')
  const status = value.status
  const diagnostics = Array.isArray(value.diagnostics) ? value.diagnostics.filter(isRecord) : []
  const message = diagnostics.map(each => each.message).find(each => typeof each === 'string')
  return {
    id: value.id,
    status: status === 'completed' || status === 'failed' || status === 'cancelled' ? status : 'running',
    extracted: extractedOf(value.extraction),
    progress: progressOf(value.progress),
    problem: typeof message === 'string' ? message : undefined,
  }
}

/** Starts extracting the projection at the working tree. */
export async function extract(projection: string): Promise<Job> {
  return jobOf(await request('POST', 'api/jobs', {projectionId: projection, before: 'working-tree'}))
}

export async function job(id: string): Promise<Job> {
  return jobOf(await request('GET', `api/jobs/${encodeURIComponent(id)}`))
}

/** The last extraction the server kept of the projection at the working tree, to show while it extracts again. */
export async function last(projection: string): Promise<Extracted | undefined> {
  const answer = await request('GET', `api/last?${new URLSearchParams({projection, ref: 'working-tree'})}`).catch(() => undefined)
  return isRecord(answer) ? extractedOf(answer.extraction) : undefined
}

/** Lines `from` to `to` of a file at the working tree. */
export async function source(path: string, from: number, to: number): Promise<string> {
  const query = new URLSearchParams({revision: 'working-tree', path, from: String(from), to: String(to)})
  const answer = await request('GET', `api/source?${query}`)
  if (!isRecord(answer) || typeof answer.text !== 'string') throw new Error('The viewer returned no source text')
  return answer.text
}
