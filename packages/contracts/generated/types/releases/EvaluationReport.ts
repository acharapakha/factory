import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The result of releases.runEvaluations.v1: one result per golden task of the suite, run in the named isolated project.
 */
export interface EvaluationReport {
  suiteRef: Id;
  manifestRef: Id;
  isolatedProjectId: ProjectId;
  /**
   * @minItems 1
   */
  results: {
    taskId: Id;
    result: "pass" | "fail" | "inconclusive";
    observedTransitionsRef: Id;
    usageRef: Id;
    failureSignature?: Id;
  }[];
}
