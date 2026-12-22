import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";

/**
 * Input to the administrator-only resource_retire MCP tool: drain queued waiters and retire a project resource.
 */
export interface ResourceRetireInput {
  commandId: CommandId;
  resourceId: Id;
  reason: string;
}
