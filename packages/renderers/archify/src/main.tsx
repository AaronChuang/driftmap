import '@githubnext/projections-renderer-kit/react.css'
import '../vendor/archify/viewer/css/14-canvas.css'
import './styles.css'
import './palette.css'
import {mountRenderer} from '@githubnext/projections-renderer-kit/react'
import {ArchifyView} from './view.js'
import {accepts} from './accepts.js'

mountRenderer(ArchifyView, {
  name: 'archify',
  accepts,
  capabilities: {changeHighlighting: 'supported', comparisonModes: ['diff']},
})
