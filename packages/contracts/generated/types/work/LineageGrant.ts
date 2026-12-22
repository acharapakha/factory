import type { Id } from "../common/Id.ts";

/**
 * A bounded lineage extension, approved with a plan review: it covers only the reviewed children named here, up to maximumDepth, and never resets ancestry or counts or authorizes grandchildren. In a reviewed plan it is bound to the plan's revision and nodes (rule lineage-grant-bound in src/rules-work.ts).
 */
export interface LineageGrant {
  planRevision: Id;
  /**
   * @minItems 1
   */
  permittedChildren: Id[];
  maximumDepth: number;
  citationRef: Id;
}
