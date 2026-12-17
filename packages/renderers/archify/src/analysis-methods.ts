// The analysis's methods: each one's lines, the methods it calls and the ways through it, now and before a change; and
// which of them a change grew.
import {complexMethodBranches, grownBranchesMin, grownCallsMin, grownLinesMin, longMethodLines} from './constants.js'
import type {AnalysisSource} from './analysis-links.js'
import type {Side} from './cycles.js'
import type {Type} from './model-types.js'
import {declaredOf} from './source.js'

/** A method's size, how many methods it calls and how many ways through it there are, now and, in a comparison, before. */
export interface MethodMetric {
  id: string
  owner: string
  lines: number | undefined
  linesBefore?: number | undefined
  calls: number
  callsBefore?: number | undefined
  /** The ways through its body (the extraction's `branches`), when the extraction counts them. */
  branches?: number | undefined
  branchesBefore?: number | undefined
  status: string
}

/** The lines a declaration spans, when its evidence says. */
function linesOf(evidence: unknown): number | undefined {
  const declared = declaredOf(evidence)
  return declared ? declared.to - declared.from + 1 : undefined
}

/** Each method's size, calls and ways through it, in each revision a comparison has. */
export function methodsOf(types: Iterable<Type>, calls: AnalysisSource['calls'], comparing: boolean): MethodMetric[] {
  const callsOf = (id: string, side: Side) =>
    new Set(
      (calls.get(id) ?? []).flatMap(step => {
        const absent = (side === 'before' && step.status === 'added') || (side === 'after' && step.status === 'removed')
        return step.kind === 'calls' && !absent ? [step.to] : []
      }),
    ).size
  return [...types].flatMap(type =>
    type.members
      .filter(member => member.data.memberKind === 'method' || member.data.memberKind === 'constructor')
      .map(member => ({
        id: member.id,
        owner: type.id,
        lines: member.status === 'removed' ? undefined : linesOf(member.evidence),
        calls: callsOf(member.id, comparing ? 'after' : 'now'),
        branches: member.status === 'removed' ? undefined : branchesOf(member.data),
        status: member.status,
        ...(comparing
          ? {
              linesBefore: member.status === 'added' ? undefined : linesOf(member.before?.evidence ?? member.evidence),
              callsBefore: member.status === 'added' ? undefined : callsOf(member.id, 'before'),
              branchesBefore: member.status === 'added' ? undefined : branchesOf(member.before?.data ?? member.data),
            }
          : {}),
      })),
  )
}

/**
 * A method whose signature changed reads as one removed and one added, its id holding its parameters: an added one
 * with a removed one of the same name in the same type is that method re-signed, measured against the one it replaced.
 */
export function pairResigned(methods: readonly MethodMetric[], code: AnalysisSource['code']): MethodMetric[] {
  const labelOf = (method: MethodMetric) => code.types.get(method.owner)?.members.find(each => each.id === method.id)?.label
  const keyOf = (method: MethodMetric) => `${method.owner}\n${labelOf(method) ?? method.id}`
  const removed = new Map(methods.filter(each => each.status === 'removed').map(each => [keyOf(each), each]))
  const replaced = new Set<MethodMetric>()
  const paired = methods.map(method => {
    const before = method.status === 'added' ? removed.get(keyOf(method)) : undefined
    if (!before || replaced.has(before)) return method
    replaced.add(before)
    return {
      ...method,
      status: 'resigned',
      linesBefore: before.linesBefore,
      callsBefore: before.callsBefore,
      branchesBefore: before.branchesBefore,
    }
  })
  return paired.filter(method => !replaced.has(method))
}

/**
 * Whether a method grew enough to be told: longer, calling more or with more ways through it by the thresholds, or new
 * and already long or complex.
 */
export function grew(method: MethodMetric): boolean {
  if (method.status === 'removed') return false
  if (method.status === 'added') return (method.lines ?? 0) >= longMethodLines || (method.branches ?? 0) >= complexMethodBranches
  const lines = (method.lines ?? 0) - (method.linesBefore ?? method.lines ?? 0)
  const calls = method.calls - (method.callsBefore ?? method.calls)
  const branches = (method.branches ?? 0) - (method.branchesBefore ?? method.branches ?? 0)
  return lines >= grownLinesMin || calls >= grownCallsMin || branches >= grownBranchesMin
}

/** The growth a method is ranked by: its lines added, else its own lines when it is new. */
export const growth = (method: MethodMetric) => (method.status === 'added' ? (method.lines ?? 0) : (method.lines ?? 0) - (method.linesBefore ?? 0))


/** The ways through a member's code, as its extraction counts them. */
function branchesOf(data: Record<string, unknown>): number | undefined {
  return typeof data.branches === 'number' ? data.branches : undefined
}
