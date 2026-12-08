// Added by Projections (see VENDOR.md): the types of the one function its renderer calls.
export function compileClass(
  diagram: unknown,
  options: {template: string; sourceEvidence?: unknown; discoverFixes?: boolean},
): {validateClassDiagram(): void; renderSvg(): string}
