// The repository's history as the comparison menu offers it: recent commits, branches and tags, and where two
// revisions parted.
import {invoke, isRecord, request} from './api.js'

/** A revision to compare the working tree with: a commit of the branch's history. */
export interface Revision {
  ref: string
  commit: string
  title: string
  date?: string | undefined
}

/** The repository's names for revisions: its branches and tags, and where the checkout left the default branch. */
export interface Names {
  branches: string[]
  tags: string[]
  /** The commit the checkout's branch last shares with the default branch, when it is another branch. */
  mergeBase?: string | undefined
  defaultBranch?: string | undefined
}

const namesIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(each => (isRecord(each) && typeof each.name === 'string' ? [each.name] : [])) : []

/** The repository's branches, tags and default branch, and where the checkout left it. */
export async function names(): Promise<Names> {
  const answer = await request('GET', 'api/pairs')
  if (!isRecord(answer)) return {branches: [], tags: []}
  return {
    branches: namesIn(answer.branches),
    tags: namesIn(answer.tags),
    mergeBase: typeof answer.mergeBase === 'string' ? answer.mergeBase : undefined,
    defaultBranch: typeof answer.defaultBranch === 'string' ? answer.defaultBranch : undefined,
  }
}

/** The commit two revisions last share, which the app finds with Git. */
export async function mergeBase(first: string, second: string): Promise<string> {
  const answer = await invoke('merge_base', {first, second})
  if (typeof answer !== 'string' || !answer) throw new Error(`${first} and ${second} share no commit`)
  return answer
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
