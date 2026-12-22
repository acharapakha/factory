import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * A source object as one connector instance knows it; (projectId, connectorInstanceId, sourceObjectId) is the intake-record key. Equal local IDs under different connector instances are different objects.
 */
export interface SourceObject {
  projectId: ProjectId;
  connectorInstanceId: Id;
  sourceObjectId: Id;
}
