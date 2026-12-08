import type {RendererAccepts} from '@githubnext/projections-renderer-sdk/protocol'

/** The extractions this renderer presents: a joined feature model (`feature-model`). */
export const accepts = [{schema: 'architecture/v0'}] as const satisfies readonly RendererAccepts[]
