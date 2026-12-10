// Fitting a sequence diagram's participants for Archify: shortening the names too long for their boxes.
import {fitParticipantAttempts, labelTrim} from './constants.js'
import type {SequenceDiagram} from './sequence.js'

interface Diagnostic {
  code?: string
  subject?: {path?: string}
}

const overflows = new Set(['sequence/participant-label-overflow', 'sequence/participant-sublabel-overflow'])

/**
 * `render(diagram)`, with a participant's name too long for its box shortened (`DirectoryProvisioningSer…`) and its
 * project left out until Archify fits them; any other problem is thrown as Archify reported it.
 */
export function fitParticipants(diagram: SequenceDiagram, render: (diagram: SequenceDiagram) => string): string {
  const current = structuredClone(diagram)
  for (let attempt = 0; ; attempt++) {
    try {
      return render(structuredClone(current))
    } catch (error) {
      const diagnostics = (error as {archifyDiagnostics?: Diagnostic[]}).archifyDiagnostics ?? []
      if (attempt >= fitParticipantAttempts || !diagnostics.length || !diagnostics.every(({code}) => overflows.has(code ?? ''))) throw error
      for (const {code, subject} of diagnostics) {
        const participant = current.participants[Number(/^\/participants\/(\d+)\//u.exec(subject?.path ?? '')?.[1])]
        if (!participant) throw error
        if (code === 'sequence/participant-sublabel-overflow') delete participant.sublabel
        else participant.label = `${participant.label.replace(/…$/u, '').slice(0, -labelTrim)}…`
      }
    }
  }
}
