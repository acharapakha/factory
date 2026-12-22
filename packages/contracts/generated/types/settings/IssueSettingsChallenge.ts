import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Request one proof for a settings command or for an atomic grant and write.
 */
export type IssueSettingsChallenge =
  | {
      variant: "settings_write";
      operation: "UpdateUserSettings" | "UpdateMachineSettings" | "UpdateProjectSettings" | "ControlProjectLifecycle";
      targetCommandId: CommandId;
      expectedDigest: Digest;
    }
  | {
      variant: "privileged_grant";
      operation: "UpdateUserSettings" | "UpdateMachineSettings" | "UpdateProjectSettings" | "ControlProjectLifecycle";
      targetCommandId: CommandId;
      expectedDigest: Digest;
      citationRef: Id;
    };
