// A code model (one revision, or a comparison of two) as types with their members and the relationships between
// them, and the class diagram of one type and the types around it, in Archify's class diagram format.
export {buildModel} from './build-model.js'
export {clearLabels, focusDiagram, type ClassDiagram, type FocusDiagram} from './class-diagram.js'
export {
  isFrontend,
  placeOf,
  typesOf,
  type Member,
  type Model,
  type RelationshipKind,
  type Row,
  type Type,
  type TypeEdge,
} from './model-types.js'
export {possiblyUnused} from './possibly-unused.js'
export {parametersOf, shortType} from './signatures.js'
export {unreferencedTypes} from './unreferenced.js'
