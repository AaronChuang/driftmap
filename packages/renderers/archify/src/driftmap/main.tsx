import '@githubnext/projections-renderer-kit/react.css'
import '../../vendor/archify/viewer/css/14-canvas.css'
import '../styles.css'
import '../diagram.css'
import '../detail.css'
import '../summary.css'
import '../scope.css'
import '../tree.css'
import '../relations.css'
import '../analysis.css'
import '../entries.css'
import '../jump.css'
import '../slices/slices.css'
import '../palette.css'
import './page.css'
import {createRoot} from 'react-dom/client'
import {applyEnvironment} from '@githubnext/projections-renderer-sdk/client'
import {App} from './app.js'
import {startDiagnostics} from './diagnostics.js'

startDiagnostics()

const root = document.getElementById('root')
if (!root) throw new Error('The page has no #root element')
// The theme's tokens, with the defaults for every one, as a host's frame would set them.
applyEnvironment({
  theme: {colorMode: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', tokens: {}},
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  locale: navigator.language,
})
// The kit's root class carries the names the view's styles read (`--text`, `--border` and the rest).
createRoot(root).render(
  <div className="pk dm-page">
    <App />
  </div>,
)
