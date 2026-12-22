import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The input of session.probe.v1 (host): run the credential-isolation probe for one pinned runtime tuple bound to a profile and probe generation. Carries no credential material and no authority-granting fields.
 */
export interface SessionProbeRequest {
  requestId: Id;
  projectId: ProjectId;
  profileId: Id;
  provider: string;
  adapterVersion: Id;
  cliVersion: Id;
  imageDigest: Digest;
  configDigest: Digest;
  authMode: "native" | "proxy_injected";
  layer: "L1" | "L2";
  probeGeneration: number;
  trigger: "initial" | "material_change" | "rerun";
}
