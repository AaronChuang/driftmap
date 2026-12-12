// Driftmap's own page for a repository: it asks the viewer server to extract the projection at the working tree,
// shows the last extraction meanwhile, and draws the diagrams itself, with no host frame around them.
import {useCallback, useEffect, useMemo, useState} from 'react'
import type {Extraction} from '@githubnext/projections-schemas'
import {createModel} from '@githubnext/projections-renderer-kit'
import type {RendererEnvironment} from '@githubnext/projections-renderer-sdk/protocol'
import {ArchifyView, type ArchifyProps} from '../view.js'
import {speak, t} from '../words.js'
import {millisecondsPerSecond, pollMs} from '../constants.js'
import {extract, job, last, saveFile, source, type Extracted, type Job, type Progress} from './api.js'

/** The extractions the view draws: an architecture model (`accepts`). */
type Drawn = Extract<ArchifyProps['init'], {mode: 'extraction'}>['extraction']

/** Whether an extraction is one the view draws; the definitions Driftmap writes make no other. */
const drawable = (extraction: Extraction): extraction is Drawn => extraction.schema === 'architecture/v0'

/** What the page shows: the extraction drawn (the last one while a new one runs), how far that has got, or why not. */
interface Shown {
  extracted?: Extracted | undefined
  running: boolean
  progress?: Progress | undefined
  problem?: string | undefined
}

/** Runs an extraction of `projection` and reports each answer until it ends. */
function useExtraction(projection: string): Shown {
  const [shown, setShown] = useState<Shown>({running: true})
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const fail = (error: unknown) => {
      if (!stopped) setShown(current => ({...current, running: false, problem: error instanceof Error ? error.message : String(error)}))
    }
    const follow = (answer: Job) => {
      if (stopped) return
      const done = answer.status !== 'running'
      setShown(current => ({
        extracted: answer.extracted ?? current.extracted,
        running: !done,
        progress: done ? undefined : answer.progress,
        problem: answer.status === 'failed' ? (answer.problem ?? t('抽取失敗。', 'The extraction failed.')) : undefined,
      }))
      if (!done) timer = setTimeout(() => void job(answer.id).then(follow, fail), pollMs)
    }
    void last(projection).then(kept => {
      if (!stopped && kept) setShown(current => ({...current, extracted: current.extracted ?? kept}))
    })
    void extract(projection).then(follow, fail)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [projection])
  return shown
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

/** The way back to the repositories, which the app answers (`driftmap://start`). */
function Back() {
  return (
    <a className="dm-back" href="driftmap://start" title={t('回到專案清單', 'Back to the repositories')}>
      ← {t('專案', 'Repositories')}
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

export function App() {
  const {projection, locale} = useMemo(() => settings(), [])
  speak(locale)
  const environment = useMemo(() => environmentOf(locale), [locale])
  const shown = useExtraction(projection)
  const extracted = shown.extracted
  const init = useMemo((): ArchifyProps['init'] | undefined => {
    if (!extracted || !drawable(extracted.extraction)) return undefined
    return {
      ...environment,
      projection: {id: extracted.projection.id, title: extracted.projection.title, renderer: 'archify'},
      mode: 'extraction',
      extraction: extracted.extraction,
    }
  }, [extracted, environment])
  const model = useMemo(() => (init ? createModel(init) : undefined), [init])
  // The same function across renders, since the views that read a file read it again when it changes.
  const requestSource = useCallback<ArchifyProps['requestSource']>(range => source(range.path, range.from, range.to), [])
  if (!init || !model) {
    return (
      <main className="dm-waiting">
        <Back />
        <p role="status">
          {shown.problem ??
            (extracted
              ? t('這個 projection 畫的不是架構圖。', "This projection doesn't draw architecture diagrams.")
              : progressWords(shown))}
        </p>
        <Parts progress={shown.progress} />
      </main>
    )
  }
  const status = shown.problem ?? (shown.running ? progressWords(shown) : undefined)
  return (
    <ArchifyView
      init={init}
      model={model}
      comparing={false}
      environment={environment}
      viewport={undefined}
      saveFile={saveFile}
      requestSource={requestSource}
      chrome={{
        start: <Back />,
        end: status ? (
          <span className="dm-status" role="status" data-problem={shown.problem ? '' : undefined} title={status}>
            {status}
          </span>
        ) : undefined,
      }}
    />
  )
}
