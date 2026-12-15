import {defineConfig} from 'vite'
import {rendererConfig} from '@githubnext/projections-renderer-sdk/vite'
import {accepts} from './src/accepts.js'
import {archifyInBrowser, drawingWorker} from './vite.archify.js'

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
  worker: drawingWorker,
  esbuild: {jsx: 'automatic'},
})
