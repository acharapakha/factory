import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Problem } from "../common/Problem.ts";

/**
 * The result of session.provision.v1: the session is ready under its fence, with the credential-isolation evidence and the versions it runs; or the provider cannot isolate credentials; or a provisioning check failed.
 */
export type ProvisionDisposition =
  | {
      variant: "ready";
      fence: Fence;
      sessionId: Id;
      credentialProbe: "isolated" | "readable_compensated";
      credentialIsolationEvidenceRef: Id;
      adapterVersion: Id;
      cliVersion: Id;
      cliImageDigest: Digest;
      nativeResume?: boolean;
    }
  | {
      variant: "auth_isolation_unsupported";
      credentialIsolationEvidenceRef: Id;
    }
  | {
      variant: "provision_failed";
      failingCheck: string;
      problem: Problem;
    };
