import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { InputRef } from "../common/InputRef.ts";

/**
 * Propose deploying a stored release to a target.
 */
export interface ProposeDeployInput {
  commandId: CommandId;
  releaseRef: InputRef;
  targetId: Id;
}
