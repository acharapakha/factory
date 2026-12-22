import type { ProjectId } from "@acharapakha/factory-kernel";
import type { Instant } from "../common/Instant.ts";

/**
 * A tagged union with an empty variant.
 */
export type Probe =
  | {
      variant: "absent";
      authoritative: boolean;
      at: Instant;
    }
  | {
      variant: "present";
      projectId: ProjectId;
      tags: string[];
    }
  | {
      variant: "none";
    };
