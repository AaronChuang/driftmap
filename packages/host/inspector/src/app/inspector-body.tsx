import type {ComponentProps, ComponentType, Dispatch, ReactNode, SetStateAction} from 'react'
import type {ComparisonPair, LoadingStatusProps} from '@githubnext/projections-host'
import type {InspectorInvalidDefinition, InspectorJob} from '../types.js'
import {FailureCard, InvalidDefinitions, ViewerFailureDetails, failureDiagnostics} from './cards.js'
import {ComparisonFailure, EmptyState, ErrorBanner, PlainMessage, presenceBanner, PresentedView, selectionDetails} from './page.js'
import {ExtractionProgress} from './extraction-progress.js'
import {shownPresence} from './projection-status.js'
import {refName, type RowState} from './revisions.js'

interface Side {
  side: string
  ref: string
}

/** What the failure cards need: the shown pair's sides, those that failed, and what to do about them. */
export interface FailureCardsProps {
  sides: readonly Side[]
  failedSides: readonly Side[]
  projectionRows: Record<string, RowState>
  jobs: readonly InspectorJob[]
  /** Re-extracts a side, when the projection can run. */
  onRetry: ((ref: string) => void) | undefined
  setPanelRequest: Dispatch<SetStateAction<{tab: string; at: number} | undefined>>
}

/** A card for each side that didn't extract, naming the other side when it is shown alone meanwhile. */
function FailureCards({sides, failedSides, projectionRows, jobs, onRetry, setPanelRequest}: FailureCardsProps) {
  return (
    <>
      {failedSides.map(({side, ref}) => {
        const row = projectionRows[ref]!
        const other = sides.find(item => item.ref !== ref && !!projectionRows[item.ref]?.document)
        return (
          <FailureCard
            key={ref}
            side={side}
            reference={ref}
            job={jobs.find(item => item.id === row.jobId)}
            error={row.error}
            previous={Boolean(row.document)}
            other={other ? `${other.side.toLowerCase()} (${refName(other.ref)})` : undefined}
            onRetry={onRetry ? () => onRetry(ref) : undefined}
            onDiagnostics={() => setPanelRequest({tab: 'diagnostics', at: Date.now()})}
            onRawOutput={() => setPanelRequest({tab: 'raw', at: Date.now()})}
          />
        )
      })}
    </>
  )
}

export interface InspectorBodyProps {
  error: string | null
  onDismissError: () => void
  /** A page an agent drives (`chrome` `viewer`): what failed is said in plain words. */
  viewer: boolean
  /** No workbench around the view (`chrome` `none` or `viewer`). */
  bare: boolean
  invalid: readonly InspectorInvalidDefinition[]
  failures: FailureCardsProps
  pair: ComparisonPair
  /** Whether there is anything to compare. */
  chosen: boolean
  Loading: ComponentType<LoadingStatusProps>
  presented: Omit<ComponentProps<typeof PresentedView>, 'subject' | 'pair' | 'document' | 'bare' | 'banner' | 'details' | 'evidence'>
  empty: ComponentProps<typeof EmptyState>
}

/** What goes wrong before the view: an error, invalid definitions, and (for an agent's page) a side that didn't run. */
function Problems({error, onDismissError, viewer, bare, invalid, failures, pair}: InspectorBodyProps) {
  return (
    <>
      {error && viewer && (
        <p role="status" className="pi-error pj:mx-[var(--pi-gutter)] pj:mt-[var(--pi-gutter)] pj:text-sm pj:text-muted-foreground">
          Something went wrong. The agent has the details.
        </p>
      )}
      {error && !viewer && <ErrorBanner error={error} onDismiss={onDismissError} />}
      {!bare && invalid.length > 0 && <InvalidDefinitions invalid={invalid} />}
      {viewer && failures.failedSides.length > 0 && !(pair.subject && pair.document) && (
        <>
          <PlainMessage text="The extractor didn't run. The agent has the details." />
          {failures.failedSides.map(({side, ref}) => {
            const row = failures.projectionRows[ref]
            const job = failures.jobs.find(item => item.id === row?.jobId)
            return (
              <ViewerFailureDetails
                key={ref}
                summary={`${side} (${refName(ref)}): show what failed`}
                messages={failureDiagnostics(job, row?.error).map(diagnostic => diagnostic.message)}
              />
            )
          })}
        </>
      )}
    </>
  )
}

/**
 * The view as it is, or, while it shows the last extractions kept (`stale`), under a veil that says it is updating and
 * how far the extraction has got, which takes the pointer and the keyboard until the chosen extractions replace them.
 * The veil is the one status meanwhile: a renderer still loading under it shows no status of its own (styles.css).
 */
function LastShown({stale, progress, children}: {stale: boolean; progress: InspectorJob['progress']; children: ReactNode}) {
  // The same elements either way, so the view isn't mounted again when the veil lifts.
  return (
    <div className="pi-last-shown pj:relative pj:flex pj:min-h-0 pj:min-w-0 pj:flex-1 pj:flex-col" data-stale={stale || undefined}>
      <div inert={stale} className="pj:flex pj:min-h-0 pj:min-w-0 pj:flex-1 pj:flex-col">
        {children}
      </div>
      {stale && (
        <div
          role="status"
          className="pj:absolute pj:inset-0 pj:z-30 pj:flex pj:flex-col pj:items-center pj:justify-center pj:gap-2 pj:bg-background/60 pj:text-sm pj:text-foreground"
        >
          <span className="pj:font-medium">Updating: showing the last result meanwhile…</span>
          <ExtractionProgress progress={progress} />
        </div>
      )}
    </div>
  )
}

/** The Inspector's stage: what went wrong, then the presented pair, the comparison computing, or the empty state. */
export function InspectorBody(props: InspectorBodyProps) {
  const {viewer, bare, failures, pair, chosen, Loading, presented, empty} = props
  // The view shows the last extractions kept of its sides while they extract again (`RowState.stale`).
  const stale = failures.sides.some(({ref}) => failures.projectionRows[ref]?.stale === true)
  const document = pair.document
  const status = pair.outcome.status
  const viewShown = Boolean(status !== 'failed' && pair.subject && document)
  // A failed side, with the other side shown, sits in the view under its toolbar; with nothing shown, on its own.
  const failureCards = !viewer && failures.failedSides.length ? <FailureCards {...failures} /> : undefined
  // The viewer says when the change adds or removes what the projection describes, for the pair the view shows: its
  // notices name the files, so the viewer doesn't show them.
  const banner = viewer ? presenceBanner(shownPresence(pair.subject)) : failureCards
  return (
    <>
      <Problems {...props} />
      {!viewer && !viewShown && failureCards}
      {pair.outcome.status === 'failed' && viewer && (
        <>
          <PlainMessage text="These can't be compared. The agent has the details." />
          <ViewerFailureDetails summary="Show what failed" messages={[pair.outcome.error.message]} />
        </>
      )}
      {pair.outcome.status === 'failed' && !viewer && <ComparisonFailure error={pair.outcome.error} onRetry={pair.retry} />}
      {chosen && status === 'computing' && !pair.subject && (
        <Loading className="ph-computing" label="Computing the comparison in this browser…" />
      )}
      {status !== 'failed' && pair.subject && document ? (
        <LastShown stale={stale} progress={failures.jobs.find(job => job.id === empty.active?.id)?.progress}>
          <PresentedView
            {...presented}
            // The veil says it is updating; the view's own "Updating…" chip would say it twice.
            {...(stale && presented.running !== undefined ? {running: null} : {})}
            subject={pair.subject}
            pair={pair}
            document={document}
            bare={bare}
            banner={banner}
            details={selectionDetails(viewer)}
            // The viewer's page names no files (`mentionsPath`): its card leaves where in the code to the agent.
            evidence={!viewer}
          />
        </LastShown>
      ) : (
        (!chosen || (status !== 'computing' && status !== 'failed')) && (
          <EmptyState {...empty} progress={failures.jobs.find(job => job.id === empty.active?.id)?.progress} />
        )
      )}
    </>
  )
}
