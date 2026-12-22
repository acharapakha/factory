import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Host input pinned by AssemblyReceipt.launchContentDigest. Omit workspace for a run without a clone. Resolve each skill by ID and verify its bytes before mounting it read-only.
 */
export interface LaunchContent {
  workspace?: {
    repository: Id;
    baseRevision: string;
  };
  model: string;
  effort: Id;
  sandboxImageDigest: Digest;
  skills: {
    skillId: Id;
    digest: Digest;
  }[];
  rules: string;
}
