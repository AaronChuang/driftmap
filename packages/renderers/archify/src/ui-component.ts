// Which types belong to a page rather than to an API: Angular's components and directives, whose public members are
// bound by their template, not called by other code as a contract.
import type {Type} from './model-types.js'

/** The decorators that make a type part of a page (Angular's components and directives), not an API others call. */
const uiDecorators: ReadonlySet<string> = new Set(['Component', 'Directive'])

/** Whether a type is a page's component or directive, whose public members are the page's, not an API. */
export const isUiComponent = (type: Pick<Type, 'data'> | undefined) =>
  typeof type?.data.decorator === 'string' && uiDecorators.has(type.data.decorator)
