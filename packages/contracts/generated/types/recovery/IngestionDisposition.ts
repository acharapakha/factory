import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The result of recovery.ingestJournal.v1: each journal entry committed, in conflict, or rejected by a named rule (such as attempt_superseded); incomplete while ingestion cannot finish, so the turn commit waits.
 */
export interface IngestionDisposition {
  projectId: ProjectId;
  runId?: RunId;
  status: "complete" | "incomplete";
  entries: (
    | {
        variant: "committed";
        evidenceId: Id;
        digest: Digest;
      }
    | {
        variant: "conflict";
        evidenceId: Id;
        digest: Digest;
      }
    | {
        variant: "rejected";
        evidenceId: Id;
        digest: Digest;
        rule: string;
      }
  )[];
}
