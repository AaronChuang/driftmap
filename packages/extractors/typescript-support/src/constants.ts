/** Where the helper's options (`--only`) start in `process.argv`: after Node.js, the helper, the extractor and the checkout. */
export const HELPER_OPTIONS_START = 4

// codemodel/texts.ts

/** How many constants deep a request's address is followed to the text it holds. */
export const constantDepth = 4

// codemodel/requests.ts

/** How many rounds an address passed from caller to callee is followed up the calls. */
export const relayRounds = 4

// codemodel/model.ts

/** How many type arguments deep a member's type is searched for the own types it names. */
export const namedTypeDepth = 3

// codemodel/declarations.ts

/** How many hex digits of a declaration's SHA-256 its `sourceHash` keeps. */
export const sourceHashLength = 16
