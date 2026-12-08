import {replacement, rewrite} from '../src/archify/shims/map.js'

// Only archify's own modules get the replacements; the test itself reads its inputs from disk.
export async function resolve(specifier, context, next) {
  const parent = context.parentURL ?? ''
  const swapped = parent.includes('/vendor/archify/') ? replacement(specifier, parent) : undefined
  return swapped ? {url: swapped, shortCircuit: true} : next(specifier, context)
}

export async function load(url, context, next) {
  const loaded = await next(url, context)
  if (!url.includes('/vendor/archify/') || !url.endsWith('.mjs')) return loaded
  return {...loaded, source: rewrite(String(loaded.source)), shortCircuit: true}
}
