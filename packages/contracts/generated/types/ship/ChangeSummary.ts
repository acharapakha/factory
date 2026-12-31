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
   * The repository's check and the build and test commands of the project's settings, as the host ran them on this commit where the writer worked. place says whether that was a sandbox or the machine itself. Older summaries have no place and can hold commands that the ticket named. fromSettings marks a build or test command of the settings, which must pass before the change can ship. The writer could change that place, so the results show mistakes and prove nothing against a hostile change. Absent when there was no command, and for a commit made outside a writer's turn. oldCode is the same command with only the change's tests on the base. A command longer than the limit is cut and ends with an ellipsis.
   *
   * @minItems 1
   * @maxItems 20
   */
  checks?: {
    command: string;
    end: CheckEnd;
    place?: "sandbox" | "machine";
    fromSettings?: true;
    oldCode?: CheckEnd;
    output?: string;
  }[];
}
