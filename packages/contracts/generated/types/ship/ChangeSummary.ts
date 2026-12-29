import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { CheckEnd } from "../ship/CheckEnd.ts";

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
  /**
   * The commands that the ticket names, as the host ran them on this commit in the writer's sandbox. The writer could change that sandbox, so they show mistakes and prove nothing against a hostile change. Absent when the ticket names none, and for a commit made outside a writer's turn. oldCode is the same command with only the change's tests on the base.
   *
   * @minItems 1
   * @maxItems 20
   */
  checks?: {
    command: string;
    end: CheckEnd;
    oldCode?: CheckEnd;
    output?: string;
  }[];
}
