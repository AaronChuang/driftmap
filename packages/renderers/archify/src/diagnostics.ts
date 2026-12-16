// What the view tells a page that keeps a diagnostic log (Driftmap's own page): how long its drawings take, what the
// reader moved to. Nothing is kept where no page listens, as in a host's frame.

/** Where reports go: set by the page that keeps the log. */
type Sink = (kind: string, data: Record<string, unknown>) => void

let sink: Sink | undefined

/** Sends reports to `next` from now on. */
export function listenToDiagnostics(next: Sink): void {
  sink = next
}

/** Reports an event of `kind` to the page's log, if it keeps one. */
export function report(kind: string, data: Record<string, unknown> = {}): void {
  sink?.(kind, data)
}
