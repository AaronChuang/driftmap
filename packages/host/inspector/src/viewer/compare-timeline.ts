// The compare picker's choices and timeline, apart from how it draws them: which shortcuts apply, how revisions are
// named and found, and how marking points picks a Before and an After.
import {bookmarkShortcuts, shortHashLength} from '../constants.js'
import type {InspectorPairs, InspectorRevision} from '../types.js'
import type {ViewerState} from './state.js'

export const workingTree = 'working-tree'

export interface Shortcut {
  choice: string
  label: string
  detail: string
}

/** The choices that apply here, from the runner's pairs: the current state always, the rest where they compare something. */
export function shortcuts(pairs: InspectorPairs): Shortcut[] {
  const usable = (source: string) => pairs.suggestions.find(item => item.source === source && !item.error && !item.identical)
  const list: Shortcut[] = [{choice: 'now', label: 'Current state', detail: 'Your files as they are, no comparison'}]
  if (pairs.head.commit && pairs.head.dirty) {
    list.push({choice: 'uncommitted', label: 'Your changes', detail: 'The last commit → your uncommitted files'})
  }
  if (usable('parent')) list.push({choice: 'last-commit', label: 'Last commit', detail: 'What the latest commit changed'})
  if (pairs.mergeBase && pairs.head.branch && pairs.head.branch !== pairs.defaultBranch) {
    list.push({choice: 'branch', label: 'This branch', detail: `Everything since it left ${pairs.defaultBranch ?? 'the default branch'}`})
  }
  const tag = usable('tag')
  if (tag) list.push({choice: 'release', label: 'Since the last release', detail: `${tag.before ?? 'The last tag'} → now`})
  for (const bookmark of pairs.bookmarks.slice(0, bookmarkShortcuts)) {
    list.push({choice: `bookmark:${bookmark.id}`, label: bookmark.title, detail: 'Bookmark'})
  }
  return list
}

/** A revision's short name: the working tree's words, or a commit's short hash. */
export const shortName = (revision: InspectorRevision) =>
  revision.ref === workingTree ? 'Your files' : revision.commit.slice(0, shortHashLength)

/** A commit date as month/day. */
export function day(date: string | undefined): string {
  if (!date) return ''
  const value = new Date(date)
  return Number.isNaN(value.getTime()) ? '' : `${value.getMonth() + 1}/${value.getDate()}`
}

/** The revision a ref names in the list: by ref, by commit, or a full hash by its prefix. */
export function find(revisions: readonly InspectorRevision[], ref: string | null | undefined): InspectorRevision | undefined {
  if (!ref) return undefined
  return revisions.find(item => item.ref === ref || item.commit === ref || (ref.length >= shortHashLength && item.commit.startsWith(ref)))
}

/** The marks after `ref` is clicked: unmarked if it was marked, else added, or alone once two are marked. */
export function toggledMarks(marks: readonly string[], ref: string): string[] {
  if (marks.includes(ref)) return marks.filter(item => item !== ref)
  if (marks.length >= 2) return [ref]
  return [...marks, ref]
}

/** The letter a timeline point is marked with: A for Before, B for After, none when unmarked. */
export function letterOf(ref: string, before: InspectorRevision | undefined, after: InspectorRevision | undefined): string | undefined {
  if (ref === before?.ref) return 'A'
  if (ref === after?.ref) return 'B'
  return undefined
}

/** The line under a timeline point: the working tree's changed files, or a commit's day. */
export function pointNote(revision: InspectorRevision): string {
  if (revision.ref !== workingTree) return day(revision.date)
  const changed = revision.changedFiles ?? 0
  return changed > 0 ? `${changed} changed` : 'no changes'
}

/** The pair `shown`, as marks on the timeline once it lists both; none until then. */
export function shownMarks(revisions: readonly InspectorRevision[] | null | undefined, shown: ViewerState): string[] {
  const before = revisions ? find(revisions, shown.before) : undefined
  const after = revisions ? find(revisions, shown.after ?? workingTree) : undefined
  return before && after ? [before.ref, after.ref] : []
}
