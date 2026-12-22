import type { Id } from "../common/Id.ts";

/**
 * The result of releases.assessImpact.v1: the global summary and the per-project impact records it refers to, without project content; partial while the fan-out resumes.
 */
export interface ImpactAssessment {
  impactReportRef: Id;
  projectImpactRefs: Id[];
  completion: "complete" | "partial";
}
