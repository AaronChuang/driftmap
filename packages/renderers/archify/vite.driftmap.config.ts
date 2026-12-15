import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vite'
import {archifyInBrowser, drawingWorker} from './vite.archify.js'

/**
 * Driftmap's own page (driftmap/index.html): the diagrams drawn without a host frame, for the desktop app to load. Built
 * as the renderer is (sdk/vite `rendererConfig`), as one script with its assets inlined, but as a page of its own.
 */
export default defineConfig({
  root: fileURLToPath(new URL('driftmap', import.meta.url)),
  base: './',
  publicDir: false,
  define: {'process.env.NODE_ENV': JSON.stringify('production')},
  plugins: [archifyInBrowser()],
  worker: drawingWorker,
  esbuild: {jsx: 'automatic'},
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: () => true,
    sourcemap: false,
    rollupOptions: {output: {inlineDynamicImports: true}},
  },
})
