import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * A change summary produced by trusted host code from the repository mirror with rename detection disabled, so every rename appears as a deletion and an addition.
 */
export interface ChangeSummary {
  repository: Id;
  baseRevision: string;
  headRevision: string;
  truncated: boolean;
  files: {
    path: string;
    status: "added" | "modified" | "deleted";
    additions: number;
    deletions: number;
    binary: boolean;
  }[];
  diffRef: Id;
  diffDigest: Digest;
  commitCount: number;
  labels: Labels;
}
