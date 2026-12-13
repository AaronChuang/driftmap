// The repository's viewer server, as Driftmap's own page reaches it: through the desktop app, which forwards each
// request (`viewer_api`), since the page is the app's and the server answers no other origin.
import type {Comparison, Extraction} from '@githubnext/projections-schemas'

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

/** A comparison the server made: both revisions' extractions and what changed between them. */
export interface Compared {
  before: Extracted
  after: Extracted
  comparison: Comparison
}

/** A job the server runs: still running, or done with its extraction or comparison, or why it failed. */
export interface Job {
  id: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  extracted?: Extracted | undefined
  compared?: Compared | undefined
  progress?: Progress | undefined
  problem?: string | undefined
}

/** A revision to compare the working tree with: a commit of the branch's history. */
export interface Revision {
  ref: string
  commit: string
  title: string
  date?: string | undefined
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

/** Whether `value` has a comparison document's envelope; the server validated the comparison against both extractions. */
function isComparison(value: unknown): value is {before: unknown; after: unknown; comparison: Comparison} {
  return isRecord(value) && isRecord(value.comparison) && Array.isArray(value.comparison.changes)
}

function comparedOf(value: unknown): Compared | undefined {
  if (!isComparison(value)) return undefined
  const before = extractedOf(value.before)
  const after = extractedOf(value.after)
  return before && after ? {before, after, comparison: value.comparison} : undefined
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
    compared: comparedOf(value.comparison),
    progress: progressOf(value.progress),
    problem: typeof message === 'string' ? message : undefined,
  }
}

/** Starts extracting the projection at the working tree. */
export async function extract(projection: string): Promise<Job> {
  return jobOf(await request('POST', 'api/jobs', {projectionId: projection, before: 'working-tree'}))
}

/** What changed in the repository since a generation of the server's watch, by kind (`working-tree`, `definitions`…). */
export interface Changes {
  generation: number
  changes: string[]
  /** Whether `changes` names everything that changed; an incomplete answer may have touched anything. */
  complete: boolean
}

/**
 * Waits for the repository to change from generation `since` (the server answers at once when it already has, else
 * after its own wait, unchanged); `null` when the server doesn't watch the working tree.
 */
export async function changes(since: number): Promise<Changes | null> {
  const answer = await request('GET', `api/changes?since=${String(since)}`)
  if (!isRecord(answer) || typeof answer.generation !== 'number') return null
  const listed = Array.isArray(answer.changes) ? answer.changes.filter(each => typeof each === 'string') : []
  return {generation: answer.generation, changes: listed, complete: answer.complete === true}
}

/**
 * Starts comparing the projection at `before` with the working tree, both extracted with the working tree's definition
 * (`head`): Driftmap writes its definitions to the working tree alone, so no commit defines them.
 */
export async function compare(projection: string, before: string): Promise<Job> {
  return jobOf(await request('POST', 'api/jobs', {projectionId: projection, before, after: 'working-tree', definition: 'head'}))
}

/** The branch's recent commits, newest first, without the working tree. */
export async function revisions(): Promise<Revision[]> {
  const answer = await request('GET', 'api/revisions?limit=30')
  const listed = isRecord(answer) && Array.isArray(answer.revisions) ? answer.revisions.filter(isRecord) : []
  return listed.flatMap(each =>
    each.kind !== 'working-tree' && each.ref !== 'working-tree' && typeof each.ref === 'string' && typeof each.commit === 'string'
      ? [
          {
            ref: each.ref,
            commit: each.commit,
            title: typeof each.title === 'string' ? each.title : each.commit,
            date: typeof each.date === 'string' ? each.date : undefined,
          },
        ]
      : [],
  )
}

export async function job(id: string): Promise<Job> {
  return jobOf(await request('GET', `api/jobs/${encodeURIComponent(id)}`))
}

/** The last extraction the server kept of the projection at the working tree, to show while it extracts again. */
export async function last(projection: string): Promise<Extracted | undefined> {
  const answer = await request('GET', `api/last?${new URLSearchParams({projection, ref: 'working-tree'})}`).catch(() => undefined)
  return isRecord(answer) ? extractedOf(answer.extraction) : undefined
}

/** Lines `from` to `to` of a file at `revision` (a commit, or `working-tree`). */
export async function source(revision: string, path: string, from: number, to: number): Promise<string> {
  const query = new URLSearchParams({revision, path, from: String(from), to: String(to)})
  const answer = await request('GET', `api/source?${query}`)
  if (!isRecord(answer) || typeof answer.text !== 'string') throw new Error('The viewer returned no source text')
  return answer.text
}
