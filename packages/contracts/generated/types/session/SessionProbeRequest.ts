import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Check the host CLI against the tool set and start settings selected for this profile. cliDigest pins the host executable. configDigest pins the host CLI start settings.
 */
export interface SessionProbeRequest {
  requestId: Id;
  projectId: ProjectId;
  profileId: Id;
  provider: string;
  adapterVersion: Id;
  cliVersion: Id;
  cliDigest: Digest;
  configDigest: Digest;
  /**
   * @minItems 1
   */
  expectedTools: Id[];
  probeGeneration: number;
  trigger: "probe_started" | "material_change";
}
