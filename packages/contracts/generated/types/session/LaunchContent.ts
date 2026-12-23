import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Host input pinned by AssemblyReceipt.launchContentDigest. Omit workspace for a run without a clone. Resolve each skill by ID and verify its bytes before mounting it read-only. With review, the run only reads: workspace is then required, and its baseRevision is the commit under review.
 */
export interface LaunchContent {
  workspace?: {
    repository: Id;
    baseRevision: string;
  };
  /**
   * The finished change that this run reviews. journalId names the host's sealed copy of it, which is cloned instead of the repository. diffDigest is the one of the change's stored summary.
   */
  review?: {
    baseRevision: string;
    diffDigest: Digest;
    journalId: string;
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
