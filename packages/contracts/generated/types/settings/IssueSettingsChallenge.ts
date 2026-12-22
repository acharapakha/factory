import type { CommandId } from "../common/CommandId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Request one proof for a project settings or lifecycle command, or for an atomic grant and project settings write.
 */
export type IssueSettingsChallenge =
  | {
      variant: "settings_write";
      operation: "UpdateProjectSettings" | "ControlProjectLifecycle";
      targetCommandId: CommandId;
      expectedDigest: Digest;
    }
  | {
      variant: "privileged_grant";
      operation: "UpdateProjectSettings";
      targetCommandId: CommandId;
      expectedDigest: Digest;
      citationRef: Id;
    };
