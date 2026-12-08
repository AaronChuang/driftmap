// Which module archify's class renderer gets in place of each one it can't use in the browser, for the bundler
// (vite.config.ts) and the Node tests (test/browser-modules.mjs) alike.
const here = new URL('./', import.meta.url)
const shim = name => new URL(name, here).href
const unavailableBuiltins = ['crypto', 'child_process', 'net', 'os', 'zlib', 'util', 'timers/promises', 'dns/promises', 'http', 'https']

/** The replacement for `specifier` imported by `parent` (a URL), or undefined to keep it. */
export function replacement(specifier, parent = '') {
  if (specifier === 'node:fs' || specifier === 'fs') return shim('fs.js')
  if (specifier === 'node:path' || specifier === 'path') return shim('path.js')
  if (specifier === 'node:url' || specifier === 'url') return shim('url.js')
  if (specifier === 'node:async_hooks') return shim('async-hooks.js')
  if (unavailableBuiltins.some(name => specifier === `node:${name}`)) return shim('builtin.js')
  // Pages and files: verifying a suggested fix renders the whole HTML page, which the browser renderer never asks
  // for, and the command line reads and writes files.
  if (
    specifier.endsWith('/check-render-output.mjs') ||
    specifier.endsWith('/shared/cli.mjs') ||
    (parent.includes('/renderers/shared/') && specifier === './cli.mjs')
  ) {
    return shim('never.js')
  }
  return undefined
}

/**
 * Archify's module source as the browser runs it: its file-writing helpers make a `SharedArrayBuffer` when they load,
 * which a renderer frame (not cross-origin isolated) doesn't have, so they get a plain buffer, never waited on here.
 */
export function rewrite(code) {
  return code.replaceAll('new SharedArrayBuffer(', 'new (globalThis.SharedArrayBuffer ?? ArrayBuffer)(')
}
