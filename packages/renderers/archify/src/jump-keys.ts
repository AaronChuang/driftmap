// The keys that open the find box, as the platform writes them.

/** ⌘K on a Mac, Ctrl K elsewhere. */
export const findKeys = (): string => (/mac/iu.test(globalThis.navigator.userAgent) ? '⌘K' : 'Ctrl K')
