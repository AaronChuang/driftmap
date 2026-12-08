import {fileURLToPath, pathToFileURL} from 'node:url'
import {defineConfig, type Plugin} from 'vite'
import {rendererConfig} from '@githubnext/projections-renderer-sdk/vite'
import {accepts} from './src/accepts.js'
import {replacement, rewrite} from './src/archify/shims/map.js'

/**
 * Archify's vendored renderer in the browser: the Node built-ins it imports become the modules in src/archify/shims
 * (map.js says which), and its module URLs, which only name its locale catalogs, become fixed `file:///archify/…`
 * ones, since a bundled renderer has no file of its own; `rewrite` adapts the rest of its source.
 */
function archifyInBrowser(): Plugin {
  const vendored = '/vendor/archify/'
  return {
    name: 'archify-in-browser',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer?.includes(vendored)) return null
      const swapped = replacement(source, pathToFileURL(importer).href)
      return swapped ? fileURLToPath(swapped) : null
    },
    transform(code, id) {
      const at = id.indexOf(vendored)
      if (at < 0 || !id.endsWith('.mjs')) return null
      return rewrite(code.replaceAll('import.meta.url', JSON.stringify(`file:///archify/${id.slice(at + vendored.length)}`)))
    },
  }
}

const config = rendererConfig({
  entry: 'src/main.tsx',
  name: 'archify',
  accepts,
  title: 'Archify diagrams',
  handles: ['archify'],
  comparisonModes: ['diff'],
})

export default defineConfig({
  ...config,
  plugins: [archifyInBrowser(), ...(config.plugins ?? [])],
  esbuild: {jsx: 'automatic'},
})
