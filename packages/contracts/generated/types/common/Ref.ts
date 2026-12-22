import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * A reference to a stored object. It carries its project (a reference never crosses projects: rule ref-in-project in src/rules.ts), its labels and its provenance. An opaque ID gives no access.
 */
export interface Ref {
  projectId: ProjectId;
  kind: string;
  id: Id;
  revision?: Id;
  digest?: Digest;
  schemaId: string;
  labels: Labels;
  provenanceRef: Id;
  released?: Id;
}
