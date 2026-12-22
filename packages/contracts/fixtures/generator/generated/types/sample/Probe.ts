import type { ProjectId as Kernel_ProjectId } from "@acharapakha/factory-contracts/kernel";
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
      projectId: Kernel_ProjectId;
      tags: string[];
    }
  | {
      variant: "none";
    };
