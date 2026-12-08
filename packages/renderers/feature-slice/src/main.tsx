import '@githubnext/projections-renderer-kit/react.css'
import './styles.css'
import {mountRenderer} from '@githubnext/projections-renderer-kit/react'
import {FeatureSliceView} from './view.js'
import {accepts} from './accepts.js'

mountRenderer(FeatureSliceView, {
  name: 'feature-slice',
  accepts,
  capabilities: {changeHighlighting: 'supported', comparisonModes: ['diff']},
})
