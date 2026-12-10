// A sequence diagram's messages as a flow sends them, a call repeated straight after counted on the one before.
import {messageLabelLength} from './constants.js'
import {clip} from './sequence-labels.js'

export interface Message {
  from: string
  to: string
  label: string
  variant?: string | undefined
  change?: string | undefined
  /** What hidden participants did while this message ran (objects created, calls made) and how often. */
  asides: Map<string, number>
  repeats: number
}

/** Sends a message; the same call made again straight after reads as one: `Clean() ×3`. Returns its index. */
export function sendMessage(
  messages: Message[],
  {from, to, label, variant, change}: {from: string; to: string; label: string; variant?: string | undefined; change?: string | undefined},
): number {
  const last = messages.at(-1)
  const text = clip(label, messageLabelLength)
  if (last && last.from === from && last.to === to && last.variant === variant && last.change === change && last.label === text) {
    last.repeats += 1
    return messages.length - 1
  }
  messages.push({from, to, label: text, variant, change, asides: new Map(), repeats: 1})
  return messages.length - 1
}
