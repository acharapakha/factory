import type { Id } from "../common/Id.ts";

/**
 * The result of publication.plan.v1: the recorded step plan that publication advances under its stable identity. A relation step names its edge; an issue or barrier step names its node.
 */
export interface PublicationStepPlan {
  publicationId: Id;
  operationKey: Id;
  /**
   * @minItems 1
   */
  steps: (
    | {
        variant: "issue";
        stepKey: Id;
        nodeId: Id;
        dependsOn: Id[];
      }
    | {
        variant: "relation";
        stepKey: Id;
        edgeId: Id;
        dependsOn: Id[];
      }
    | {
        variant: "read_back";
        stepKey: Id;
        dependsOn: Id[];
      }
    | {
        variant: "open_barrier";
        stepKey: Id;
        nodeId: Id;
        dependsOn: Id[];
      }
  )[];
}
