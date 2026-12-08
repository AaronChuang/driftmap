import {defineConfig} from 'vite'
import {rendererConfig} from '@githubnext/projections-renderer-sdk/vite'
import {accepts} from './src/accepts.js'

export default defineConfig({
  ...rendererConfig({
    entry: 'src/main.tsx',
    name: 'feature-slice',
    accepts,
    title: 'Feature slice',
    handles: ['feature-slice'],
    comparisonModes: ['diff'],
  }),
  esbuild: {jsx: 'automatic'},
})
