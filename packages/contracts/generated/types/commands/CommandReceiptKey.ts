import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The whole key of a command receipt: project (instanceId, projectId, principalScopeId, commandId) or machine (instanceId, principalScopeId, commandId). commandKey in ./digest is a UUIDv5 over its canonical form, variant included, so two principals, two projects or the two namespaces never share a key.
 */
export type CommandReceiptKey =
  | {
      variant: "project";
      instanceId: Id;
      projectId: ProjectId;
      principalScopeId: Id;
      commandId: CommandId;
    }
  | {
      variant: "machine";
      instanceId: Id;
      principalScopeId: Id;
      commandId: CommandId;
    };
