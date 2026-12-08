// Modified from Archify 3.3.5 for the Projections Archify renderer: compileErd is exported and the command line is removed (see VENDOR.md).
import { entityBox, connectionPath as relationshipPath } from '../shared/layout-report.mjs';
import { createErdLayout } from './erd-layout.mjs';
import { createErdRouting } from './erd-routing.mjs';
import { createErdSvg } from './erd-svg.mjs';
import { createErdValidation } from './erd-validation.mjs';

export function compileErd(er, { template, sourceEvidence, discoverFixes = true }) {
  const layoutState = createErdLayout({ er, template, sourceEvidence, discoverFixes });
  const { scene, viewBox, layout, entities, relationships, cardinalityOf } = layoutState;
  let routingState;
  let svgState;
  let validationState;
  let relationshipPlan;
  routingState = createErdRouting({
    er, layoutState,
    getValidation: () => validationState,
    getSvg: () => svgState,
    getRelationshipPlan: () => relationshipPlan,
  });
  svgState = createErdSvg({
    er, discoverFixes, layoutState,
    getRouting: () => routingState,
    getValidation: () => validationState,
    getRelationshipPlan: () => relationshipPlan,
  });
  validationState = createErdValidation({
    er, template, sourceEvidence, discoverFixes, layoutState, routingState, svgState,
    getRelationshipPlan: () => relationshipPlan,
    compileErd,
  });
  relationshipPlan = routingState.buildRelationshipPlan(scene);
  const { pathFor, resolvedLabelPoints } = relationshipPlan;
  return {
    validate: () => validationState.validateEr(relationshipPlan, scene),
    repairSceneFits: validationState.repairSceneFits,
    buildLayoutReport() {
      return {
        ok: true,
        diagram_type: 'erd',
        viewBox,
        layout,
        entities: [...entities.values()].map(entityBox),
        relationships: relationships
          .filter(validationState.renderableRelationship)
          .map((relationship) => ({
            ...relationshipPath(relationship, pathFor(relationship), relationship.labelAt || resolvedLabelPoints.get(relationship)),
            fromCardinality: cardinalityOf(relationship, 'from'),
            toCardinality: cardinalityOf(relationship, 'to'),
          })),
      };
    },
    renderSvg: svgState.renderSvg,
  };
}
