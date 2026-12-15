// A release leaves no changelog fragment behind (docs/maintainers/releasing.md#cutting-a-release). A change to the
// release version is a release, and its bump (`tools version <version>`) folds every fragment in changelog.d/ into
// CHANGELOG.md. A fragment still there merged after the bump ran: its change would ship in the release with its note
// left for the next one.
import {cargoVersion} from './release.ts'
import {git, readText} from './repo.ts'

export interface VersionChange {
  /** The release version at the base. */
  from: string
  /** The release version in the working tree. */
  to: string
}

/**
 * The release version at the base commit and in the working tree when they differ; undefined when either is unknown,
 * or when the version came with a merge (`mergedVersion`), whose release folded its own fragments.
 */
export function releaseSince(root: string, base: string): VersionChange | undefined {
  // `./` reads the file relative to `root`, which may be a nested repository's subdirectory rather than its top.
  const from = cargoVersion(git(root, ['show', `${base}:./Cargo.toml`]) ?? '')
  const to = cargoVersion(readText(root, 'Cargo.toml') ?? '')
  if (to && mergedVersion(root) === to) return undefined
  return from && to && from !== to ? {from, to} : undefined
}

/**
 * The release version of the commit being merged (`MERGE_HEAD`), else of a merge commit's second parent: a fork that
 * merges this repository takes its release with it, and the fragments that came along are notes of its next one.
 */
function mergedVersion(root: string): string | undefined {
  for (const merged of ['MERGE_HEAD', 'HEAD^2']) {
    if (!git(root, ['rev-parse', '--verify', '--quiet', `${merged}^{commit}`])) continue
    return cargoVersion(git(root, ['show', `${merged}:./Cargo.toml`]) ?? '')
  }
  return undefined
}
