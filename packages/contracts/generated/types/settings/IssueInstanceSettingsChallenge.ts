import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Request one proof for a user or machine settings write, or for an atomic grant and write.
 */
export type IssueInstanceSettingsChallenge =
  | {
      variant: "settings_write";
      operation: "UpdateUserSettings" | "UpdateMachineSettings";
      targetCommandId: CommandId;
      expectedDigest: Digest;
    }
  | {
      variant: "privileged_grant";
      operation: "UpdateUserSettings" | "UpdateMachineSettings";
      targetCommandId: CommandId;
      expectedDigest: Digest;
      citationRef: Id;
    };
