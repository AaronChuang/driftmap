import type {RendererAccepts} from '@githubnext/projections-renderer-sdk/protocol'

/** The extractions this renderer presents: code models (`code-model/v0`), one language's or a joined feature model. */
export const accepts = [{schema: 'architecture/v0', vocabulary: 'code-model/v0'}] as const satisfies readonly RendererAccepts[]
