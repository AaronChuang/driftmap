/** Compiles an Archify data-flow diagram (`diagram_type: "dataflow"`) to its SVG, throwing its problems. */
export function compileDataflow(options: {
  dataflow: unknown
  template?: string
  sourceEvidence?: unknown
  qualityProfile?: string
  discoverFixes?: boolean
  verifyRenderedSvg?: unknown
}): string
