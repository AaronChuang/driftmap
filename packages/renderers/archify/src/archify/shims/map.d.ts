/** The replacement module URL for `specifier` imported by `parent`, or undefined to keep it. */
export function replacement(specifier: string, parent?: string): string | undefined

/** Archify's module source as the browser runs it. */
export function rewrite(code: string): string
