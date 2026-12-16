// Driftmap's own page for a repository: it asks the viewer server to extract the projection at the working tree, or to
// compare two revisions, shows the last result meanwhile, and draws the diagrams itself, with no host frame around them.
import {useCallback, useEffect, useMemo, useState} from 'react'
import type {Extraction} from '@githubnext/projections-schemas'
import {createModel} from '@githubnext/projections-renderer-kit'
import type {RendererEnvironment} from '@githubnext/projections-renderer-sdk/protocol'
import {ArchifyView, type ArchifyProps} from '../view.js'
import type {PartActions} from '../failed.js'
import {speak, t} from '../words.js'
import {millisecondsPerSecond} from '../constants.js'
import {invoke, saveFile, source, workingTree, type Pair, type Progress} from './api.js'
import {CompareMenu} from './compare-menu.js'
import {followsWorkingTree, useJob, useStaleness, type Presented, type Shown} from './job.js'
import {LastTiming, ResetButton} from './timing.js'

/** The extractions the view draws: an architecture model (`accepts`). */
type Drawn = Extract<ArchifyProps['init'], {mode: 'extraction'}>['extraction']

/** Whether an extraction is one the view draws; the definitions Driftmap writes make no other. */
const drawable = (extraction: Extraction): extraction is Drawn => extraction.schema === 'architecture/v0'

/** What the view is given for what is drawn, in the page's environment; nothing for an extraction it doesn't draw. */
function initOf(presented: Presented, environment: RendererEnvironment): ArchifyProps['init'] | undefined {
  const projection = (extracted: {projection: {id: string; title: string}}) => ({
    id: extracted.projection.id,
    title: extracted.projection.title,
    renderer: 'archify',
  })
  if (presented.kind === 'extraction') {
    const {extracted} = presented
    if (!drawable(extracted.extraction)) return undefined
    return {...environment, projection: projection(extracted), mode: 'extraction', extraction: extracted.extraction}
  }
  const {before, after, comparison} = presented.compared
  if (!drawable(before.extraction) || !drawable(after.extraction)) return undefined
  return {
    ...environment,
    projection: projection(after),
    mode: 'comparison',
    before: before.extraction,
    after: after.extraction,
    comparison,
    comparisonMode: 'diff',
  }
}

/** The page's settings: the projection to show and the language, from its URL. */
function settings(): {projection: string; locale: string} {
  const query = new URLSearchParams(location.search)
  return {projection: query.get('projection') ?? 'architecture', locale: query.get('driftmap-locale') ?? navigator.language}
}

function environmentOf(locale: string): RendererEnvironment {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  return {
    theme: {colorMode: dark ? 'dark' : 'light', tokens: {}},
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    locale,
  }
}

/** How far a running extraction has got, in a few words. */
function progressWords(shown: Shown): string {
  const progress = shown.progress
  if (!progress) return t('抽取中…', 'Extracting…')
  if (progress.joining) return t('合併各部分…', 'Joining the parts…')
  return t(
    `抽取中 ${progress.step}/${progress.steps} · ${progress.subject}`,
    `Extracting ${progress.step}/${progress.steps} · ${progress.subject}`,
  )
}

/**
 * The way back to the repositories, which the app answers (`driftmap://start`). It leaves the repository, so it is a
 * word rather than an arrow, set apart from the view's back and forward steps beside it, which only move within it.
 */
function Back() {
  return (
    <a
      className="dm-back"
      href="driftmap://start"
      title={t('離開這個專案，回到專案清單', 'Leave this repository for the list of repositories')}
    >
      {t('專案清單', 'Repositories')}
    </a>
  )
}

/** Where a part of an extraction stands: failed, done, or not yet (the running one among them). */
function partState(part: Progress['parts'][number], index: number, step: number): 'failed' | 'done' | undefined {
  if (part.failed === true) return 'failed'
  return index < step - 1 ? 'done' : undefined
}

/** How long a part took, `…` while it runs, nothing before it starts. */
function partTime(part: Progress['parts'][number], index: number, step: number): string {
  if (part.ms !== undefined) return `${(part.ms / millisecondsPerSecond).toFixed(1)} s`
  return index === step - 1 ? '…' : ''
}

/** Every part of a first extraction and how long each took, while nothing is drawn yet. */
function Parts({progress}: {progress: Progress | undefined}) {
  if (!progress || progress.parts.length === 0) return null
  return (
    <ol className="dm-parts">
      {progress.parts.map((part, index) => (
        <li key={`${part.subject}-${String(index)}`} data-state={partState(part, index, progress.step)}>
          <span>{part.subject}</span>
          <span>{partTime(part, index, progress.step)}</span>
        </li>
      ))}
    </ol>
  )
}

/**
 * What the app does about a failed part, each followed by `done`: the page extracts again in place, the last result
 * staying up meanwhile.
 */
function partActionsOf(done: () => void): PartActions {
  return {
    install: async directory => {
      await invoke('install_packages', {directory})
      done()
    },
    skip: async subject => {
      await invoke('skip_part', {subject, skip: true})
      done()
    },
  }
}

/** Sets the repository up again from scratch, once the person agrees; the app says in a dialog why it couldn't. */
function reset() {
  void invoke('reset_repository')
}

/** The parts the repository's architecture leaves out, as the app keeps them, read again each time `asked` grows. */
function useSkipped(asked: number): string[] {
  const [skipped, setSkipped] = useState<string[]>([])
  useEffect(() => {
    invoke('skipped_parts').then(
      answer => {
        setSkipped(Array.isArray(answer) ? answer.filter(each => typeof each === 'string') : [])
      },
      () => {
        setSkipped([])
      },
    )
  }, [asked])
  return skipped
}

export function App() {
  const {projection, locale} = useMemo(() => settings(), [])
  speak(locale)
  const environment = useMemo(() => environmentOf(locale), [locale])
  const [pair, setPair] = useState<Pair | null>(null)
  // How many times a part's packages were installed or a part left out or taken back in: each extracts again.
  const [changed, setChanged] = useState(0)
  const skipped = useSkipped(changed)
  const partActions = useMemo(
    () =>
      partActionsOf(() => {
        setChanged(current => current + 1)
      }),
    [],
  )
  const restore = useCallback((subject: string) => {
    void invoke('skip_part', {subject, skip: false, report: true}).then(() => {
      setChanged(current => current + 1)
    })
  }, [])
  const staleness = useStaleness(projection)
  // A pair of commits stays as it is whatever the working tree does.
  const shown = useJob(projection, pair, followsWorkingTree(pair) ? staleness + changed : changed)
  const presented = shown.presented
  const init = useMemo(() => (presented ? initOf(presented, environment) : undefined), [presented, environment])
  const model = useMemo(() => (init ? createModel(init) : undefined), [init])
  // The revision each side reads its files at: the pair's, or the working tree.
  const compared = presented?.kind === 'comparison' ? presented.pair : null
  const beforeAt = compared?.before ?? workingTree
  const afterAt = compared?.after ?? workingTree
  // The same function across renders, since the views that read a file read it again when it changes.
  const requestSource = useCallback<ArchifyProps['requestSource']>(
    range => source(range.side === 'before' ? beforeAt : afterAt, range.path, range.from, range.to),
    [beforeAt, afterAt],
  )
  if (!init || !model) {
    return (
      <main className="dm-waiting">
        <Back />
        <p role="status">
          {shown.problem ??
            (presented
              ? t('這個 projection 畫的不是架構圖。', "This projection doesn't draw architecture diagrams.")
              : progressWords(shown))}
        </p>
        <Parts progress={shown.progress} />
        <div className="dm-corner">
          <ResetButton onReset={reset} />
        </div>
      </main>
    )
  }
  const status = shown.problem ?? (shown.running ? progressWords(shown) : undefined)
  return (
    <ArchifyView
      init={init}
      model={model}
      comparing={init.mode === 'comparison'}
      environment={environment}
      viewport={undefined}
      saveFile={saveFile}
      requestSource={requestSource}
      partActions={partActions}
      chrome={{
        start: <Back />,
        end: (
          <>
            <div className="dm-corner">
              {status ? (
                <span className="dm-status" role="status" data-problem={shown.problem ? '' : undefined} title={status}>
                  {status}
                </span>
              ) : null}
              {!status && shown.timing ? <LastTiming timing={shown.timing} skipped={skipped} onRestore={restore} /> : null}
            </div>
            <ResetButton onReset={reset} />
            <CompareMenu pair={pair} onChoose={setPair} />
          </>
        ),
      }}
    />
  )
}
