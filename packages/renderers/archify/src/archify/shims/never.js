// A module archify's renderer imports for features it doesn't use in the browser (re-rendering a whole HTML page to
// verify a suggested fix, writing files): any export it reaches fails loudly.
import unavailable from './unavailable.js'
export const checkRenderOutputHtml = unavailable('checkRenderOutputHtml')
export const renderDiagramHtml = unavailable('renderDiagramHtml')
export const loadDiagramWithBrandMarks = unavailable('loadDiagramWithBrandMarks')
export const writeDiagram = unavailable('writeDiagram')
