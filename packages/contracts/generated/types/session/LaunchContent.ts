import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * Host input pinned by AssemblyReceipt.launchContentDigest. Omit workspace for a run without a clone. With workspace.start the clone begins at an earlier attempt's commit, read from the host's sealed mirror of that turn. The change is still counted from baseRevision, and a run that adds no commit to that start made none. Resolve each skill by ID and verify its bytes before mounting it read-only.
 */
export interface LaunchContent {
  workspace?: {
    repository: Id;
    baseRevision: string;
    start?: {
      headRevision: string;
      journalId: string;
    };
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
