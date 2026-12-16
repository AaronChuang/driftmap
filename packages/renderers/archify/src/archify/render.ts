import './process.js'
import {clearLabelAttempts} from '../constants.js'
import {diagnosticsOf} from '../fields.js'
import {compileClass} from '../../vendor/archify/renderers/class/render-class.mjs'
import {renderSequence} from '../../vendor/archify/renderers/sequence/render-sequence.mjs'
import {compileArchitecture} from '../../vendor/archify/renderers/architecture/architecture-compiler.mjs'
import {compileErd} from '../../vendor/archify/renderers/erd/render-erd.mjs'
import {compileDataflow} from '../../vendor/archify/renderers/dataflow/dataflow-compiler.mjs'
import {fitErd, type DrawnErd} from '../database.js'
import {fitDataflow, type DataflowDiagram} from '../dataflow.js'
import {fitArchitecture, type ArchitectureDiagram} from '../architecture.js'
import {clearLabels, type ClassDiagram} from '../model.js'
import {fitParticipants, type SequenceDiagram} from '../sequence.js'

/** A diagram's SVG and its own size, or what Archify reported against it. */
export type Rendered =
  | {
      svg: string
      width: number
      height: number
      /** The size most of its text is set at, in its own units (the median of its font sizes); none without text. */
      text?: number | undefined
    }
  | {problems: string[]}

/**
 * Lays out and draws `diagram` with Archify's class renderer. Its suggested fixes are not looked for: verifying one
 * renders a whole page, which only its command line does. A line label that covers a type is moved where Archify
 * suggests, and left out if it still does (`clearLabels`).
 */
export function renderClassDiagram(diagram: ClassDiagram): Rendered {
  let drawn = structuredClone(diagram)
  for (let attempt = 0; ; attempt++) {
    try {
      const compiled = compileClass(structuredClone(drawn), {template: '', sourceEvidence: undefined, discoverFixes: false})
      compiled.validateClassDiagram()
      return sized(compiled.renderSvg())
    } catch (error) {
      const rendered = problemsOf(error)
      const cleared = attempt < clearLabelAttempts && 'problems' in rendered ? clearLabels(drawn, rendered.problems) : undefined
      if (!cleared) return rendered
      drawn = cleared
    }
  }
}

/**
 * Lays out and draws `diagram` with Archify's sequence renderer, with names too long for their boxes shortened
 * (`fitParticipants`).
 */
export function renderSequenceDiagram(diagram: SequenceDiagram): Rendered {
  try {
    return sized(fitParticipants(diagram, each => renderSequence(each, {discoverFixes: false})))
  } catch (error) {
    return problemsOf(error)
  }
}

/**
 * Lays out and draws the diagram `make` builds with Archify's architecture renderer, made to fit (`fitArchitecture`):
 * with how many lines lost their label or were left out.
 */
export function renderArchitectureDiagram(
  make: (spacing: number) => ArchitectureDiagram,
  from?: number,
): {
  rendered: Rendered
  unlabelled: number
  omitted: number
  /** The spacing it fitted at; none for a diagram Archify couldn't draw. */
  spacing?: number | undefined
} {
  try {
    const fitted = fitArchitecture(
      make,
      diagram => {
        const compiled = compileArchitecture(structuredClone(diagram))
        compiled.validateArchitecture()
        return compiled.renderSvg()
      },
      from,
    )
    return {rendered: sized(fitted.svg), unlabelled: fitted.unlabelled, omitted: fitted.omitted, spacing: fitted.spacing}
  } catch (error) {
    return {rendered: problemsOf(error), unlabelled: 0, omitted: 0}
  }
}

/**
 * Lays out and draws the ERD `make` builds with Archify's ERD renderer, made to fit (`fitErd`): with the diagram drawn,
 * whose cards name its tables, and how many lines were left out.
 */
export function renderErdDiagram(make: (expanded: ReadonlySet<string>) => DrawnErd): {
  rendered: Rendered
  drawn: DrawnErd | undefined
  omitted: number
} {
  try {
    const fitted = fitErd(make, diagram => {
      const compiled = compileErd(diagram, {template: '', discoverFixes: false})
      compiled.validate()
      return compiled.renderSvg()
    })
    return {rendered: sized(fitted.svg), drawn: fitted.drawn, omitted: fitted.omitted}
  } catch (error) {
    return {rendered: problemsOf(error), drawn: undefined, omitted: 0}
  }
}

/** Lays out and draws `diagram` with Archify's data-flow renderer, made to fit (`fitDataflow`): with how many flows were left out. */
export function renderDataflowDiagram(diagram: DataflowDiagram): {rendered: Rendered; omitted: number} {
  try {
    const fitted = fitDataflow(diagram, each => compileDataflow({dataflow: each, discoverFixes: false}))
    return {rendered: sized(fitted.svg), omitted: fitted.omitted}
  } catch (error) {
    return {rendered: problemsOf(error), omitted: 0}
  }
}

/**
 * A diagram's SVG and its size. Its title moves from a `<title>` element, which the browser shows as a tooltip wherever
 * the pointer rests on the background, to an `aria-label`.
 */
function sized(drawn: string): Rendered {
  const title = /<title id="archify-diagram-title">([^<]*)<\/title>\s*/u.exec(drawn)
  const svg = title
    ? drawn
        .replace(title[0], '')
        .replace(
          'aria-labelledby="archify-diagram-title archify-diagram-description"',
          `aria-label="${title[1]}" aria-describedby="archify-diagram-description"`,
        )
    : drawn
  const [, width, height] = /<svg viewBox="0 0 ([\d.]+) ([\d.]+)"/u.exec(svg) ?? []
  return {svg, width: Number(width ?? 0), height: Number(height ?? 0), text: textSize(svg)}
}

/** The median of an SVG's font sizes: the size its names and messages are set at, more than its few headings. */
function textSize(svg: string): number | undefined {
  const sizes = [...svg.matchAll(/font-size="([\d.]+)"/gu)].map(match => Number(match[1])).toSorted((a, b) => a - b)
  return sizes[Math.floor(sizes.length / 2)]
}

function problemsOf(error: unknown): Rendered {
  const diagnostics = diagnosticsOf(error)
  if (diagnostics.length) return {problems: diagnostics.map(each => [each.code, each.message].filter(Boolean).join(': '))}
  return {problems: [error instanceof Error ? error.message : String(error)]}
}
