// A flow from one entry, a web action, a hosted service or a page event, as the calls it makes in order, across the
// types (and the outside services and database) it reaches, in Archify's sequence diagram format.
import {
  barLead,
  barTail,
  columnWidth,
  diagramFoot,
  firstMessageY,
  messageSpacing,
  minSequenceHeight,
  minSequenceWidth,
  rootBarLead,
  rootBarTail,
  sequenceDepth,
  sequenceMargin,
  sequenceMessageLimit,
} from './constants.js'
import {noteHeight, noteOf} from './sequence-labels.js'
import type {SequenceModel} from './sequence-model.js'
import {showsActors, type Reached, type Shows} from './sequence-roles.js'
import type {Participant} from './sequence-cast.js'
import {FlowDrawing} from './sequence-walk.js'
import {drawingLocale} from './words.js'

export {fitParticipants} from './sequence-fit.js'
export {buildSequenceModel, shownDetail, type Entry, type EntryKind, type SequenceModel} from './sequence-model.js'
export {callsNothing, entriesThrough, reached} from './sequence-reach.js'
export {showsActors, type Reached, type Role, type Shows} from './sequence-roles.js'

/** An Archify sequence diagram: what `renderSequence` reads. */
export interface SequenceDiagram {
  schema_version: 1
  diagram_type: 'sequence'
  meta: {title: string; output: string; locale: string; viewBox: [number, number]; column_fit: 'spread'; legend: {mode: 'hidden'}}
  participants: Participant[]
  messages: {from: string; to: string; y: number; label: string; variant?: string; change?: string; note?: string}[]
  activations: {participant: string; from: number; to: number; type: string}[]
  segments: []
  cards: []
}

export interface DrawnSequence {
  diagram: SequenceDiagram
  /** The type each participant stands for (none for the outside services and the database). */
  typeOf: Map<string, string>
  /** Whether the flow went on past what is drawn. */
  truncated: boolean
  /** What the flow reaches that a reader may show or hide, in the order it reaches them. */
  reached: Reached[]
}

/**
 * The sequence diagram of the flow from `entryId`: a message for each call from one type to another, a request
 * across languages, an outside service it contacts and a statement or entity write it sends to the database, in
 * the order they happen, depth first. A call within one type draws no message (Archify draws none to itself) but its
 * own calls follow; an interface call goes on in its one implementation. At most `limit` messages, `depth` deep.
 *
 * A participant `shows` hides is noted under the message the step runs in instead (`建立 AttachmentInfo ·
 * LogText.Clean() ×3`), and a hidden type's own calls are drawn from the participant that called it. The entry's type
 * and the web actions requests reach are always drawn.
 */
export function sequenceDiagram(
  model: SequenceModel,
  entryId: string,
  {
    comparing = false,
    limit = sequenceMessageLimit,
    depth = sequenceDepth,
    shows = showsActors,
  }: {comparing?: boolean; limit?: number; depth?: number; shows?: Shows} = {},
): DrawnSequence | undefined {
  const entry = model.byId.get(entryId)
  const start = model.owner.get(entryId)
  if (!entry || !start) return undefined
  const drawing = new FlowDrawing(model, {start, comparing, limit, depth, shows})
  drawing.walk(entryId, drawing.root, 0, new Set([entryId]), undefined)
  const {messages, bars, root} = drawing
  const {participants} = drawing.cast
  if (messages.length) bars.push({participant: root, first: 0, last: messages.length - 1})

  // Each message below the last, and below its note.
  const notes = messages.map(each => noteOf(each.asides))
  const ys = messageYs(notes)
  const y = (index: number) => ys[index] ?? firstMessageY
  const bottom = (index: number) => y(index) + noteHeight(notes[index])
  const columns = Math.max(participants.size, 2)
  const height = (messages.length ? bottom(messages.length - 1) : firstMessageY) + diagramFoot
  return {
    diagram: {
      schema_version: 1,
      diagram_type: 'sequence',
      meta: {
        title: `${model.byId.get(start)?.label ?? ''}.${entry.label}`,
        output: 'sequence.html',
        locale: drawingLocale(),
        viewBox: [Math.max(minSequenceWidth, sequenceMargin + columns * columnWidth), Math.max(minSequenceHeight, height)],
        column_fit: 'spread',
        legend: {mode: 'hidden'},
      },
      participants: [...participants.values()].map(each => (each.id === root ? {...each, emphasis: 'primary'} : each)),
      messages: messages.map((each, index) => ({
        from: each.from,
        to: each.to,
        y: y(index),
        label: each.repeats > 1 ? `${each.label} ×${each.repeats}` : each.label,
        ...(each.variant ? {variant: each.variant} : {}),
        ...(each.change ? {change: each.change} : {}),
        ...(notes[index] ? {note: notes[index]} : {}),
      })),
      activations: bars.map(({participant: id, first, last}) => ({
        participant: id,
        from: y(first) - (id === root ? rootBarLead : barLead),
        to: bottom(last) + (id === root ? rootBarTail : barTail),
        type: participants.get(id)?.type ?? 'backend',
      })),
      segments: [],
      cards: [],
    },
    typeOf: drawing.cast.typeOf,
    truncated: drawing.truncated,
    reached: [...drawing.cast.reached.values()],
  }
}

/** Each message's y: the first at the top, each next below the last and its note. */
function messageYs(notes: readonly (string | undefined)[]): number[] {
  const ys: number[] = []
  notes.forEach((_, index) => {
    const above = ys[index - 1]
    ys.push(above === undefined ? firstMessageY : above + messageSpacing + noteHeight(notes[index - 1]))
  })
  return ys
}

/** How many participants a sequence draws that the reader can't hide: those drawn beyond the ones they chose to show. */
export const alwaysDrawn = (drawn: {diagram: {participants: readonly unknown[]}; reached: readonly Reached[]}) =>
  drawn.diagram.participants.length - drawn.reached.filter(each => each.shown).length
