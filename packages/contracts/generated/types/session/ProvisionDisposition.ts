import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { Problem } from "../common/Problem.ts";
import type { EarlierChangeResult } from "../session/EarlierChangeResult.ts";

/**
 * A prepared session echoes the launch fence and returns only the digest of the host-generated token. Control binds it before launch. A lost secret requires a new attempt. cliDigest identifies the host executable and sandboxImageDigest identifies the workspace image.
 */
export type ProvisionDisposition =
  | {
      variant: "ready";
      fence: Fence;
      sessionId: Id;
      credentialProbe: "isolated";
      credentialIsolationEvidenceRef: Id;
      adapterVersion: Id;
      cliVersion: Id;
      cliDigest: Digest;
      sandboxImageDigest: Digest;
      tokenHash: Digest;
      nativeResume?: boolean;
      earlierChangeResult?: EarlierChangeResult;
    }
  | {
      variant: "auth_isolation_unsupported";
      credentialIsolationEvidenceRef: Id;
    }
  | {
      variant: "provision_failed";
      failingCheck: string;
      /**
       * Where the preparation stood. An earlier host doesn't say.
       */
      step?: string;
      problem: Problem;
    };
