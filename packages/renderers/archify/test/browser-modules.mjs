// Loads archify's vendored renderer with the browser's replacements for Node built-ins (src/archify/shims/map.js),
// as the bundle does, so a Node test exercises the same module graph: `node --import ./test/browser-modules.mjs …`.
import {register} from 'node:module'

register(new URL('./browser-hooks.mjs', import.meta.url))

// A renderer frame isn't cross-origin isolated, so it has no SharedArrayBuffer.
delete globalThis.SharedArrayBuffer
