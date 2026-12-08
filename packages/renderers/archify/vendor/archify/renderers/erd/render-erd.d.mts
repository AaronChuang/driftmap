/** Compiles an Archify ERD (`diagram_type: "erd"`): `validate()` throws its problems, `renderSvg()` draws it. */
export function compileErd(
  er: unknown,
  options: {template: string; sourceEvidence?: unknown; discoverFixes?: boolean},
): {validate: () => void; renderSvg: () => string; repairSceneFits: unknown; buildLayoutReport: () => unknown}
