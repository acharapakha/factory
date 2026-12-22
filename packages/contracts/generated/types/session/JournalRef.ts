import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The result of session.readJournal.v1 and the input of recovery.ingestJournal.v1: a journal found, by reference and digest, or missing. kind says whether it is the runner's turn journal or the gateway's evidence journal, which the design names with one type.
 */
export type JournalRef =
  | {
      variant: "found";
      kind: "turn" | "evidence";
      projectId: ProjectId;
      runId: RunId;
      logicalTurn?: LogicalTurn;
      journalId: Id;
      digest: Digest;
    }
  | {
      variant: "missing";
      kind: "turn" | "evidence";
      projectId: ProjectId;
      runId: RunId;
      logicalTurn?: LogicalTurn;
    };
