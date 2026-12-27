import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * One answer per configured profile. Ready pins still match the isolation check. Scheduling compares them with the selected release and the host checks again at launch.
 */
export interface WorkerStatus {
  projectId: ProjectId;
  hostId: Id;
  profiles: (
    | {
        variant: "ready";
        profileId: Id;
        provider: string;
        providerAccountRef: Id;
        pollQuota: boolean;
        adapterVersion: Id;
        cliVersion: Id;
        cliDigest: Digest;
        configDigest: Digest;
      }
    | {
        variant: "refused";
        profileId: Id;
        reason: "check_missing" | "program_changed" | "program_unavailable";
      }
  )[];
}
