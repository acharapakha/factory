import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * All assembly errors in evaluation order. Each variant preserves the domain rejection and its associated identifiers. No launch receipt is issued.
 */
export interface AssemblyRefusal {
  refused: true;
  /**
   * @minItems 1
   */
  errors: (
    | {
        variant: "invalid_input";
      }
    | {
        variant: "invalid_manifest";
      }
    | {
        variant: "invalid_assembly";
      }
    | {
        variant: "ceiling_mismatch";
      }
    | {
        variant: "tool_limit_exceeded";
      }
    | {
        variant: "check_in_independence_unproven";
      }
    | {
        variant: "auth_isolation_unsupported";
      }
    | {
        variant: "own_text_unusable";
      }
    | {
        variant: "missing_component";
        kind: "skill" | "tool" | "profile";
        name: Id;
      }
    | {
        variant: "missing_tool_entry";
        tool: Id;
      }
    | {
        variant: "role_ceiling_exceeded";
        tool: Id;
      }
    | {
        variant: "tool_audience_forbidden";
        tool: Id;
      }
    | {
        variant: "revoked_component";
        digest: Digest;
      }
    | {
        variant: "runtime_revoked";
        digest: Digest;
      }
    | {
        variant: "provider_independence_unproven";
        role: Id;
      }
  )[];
}
