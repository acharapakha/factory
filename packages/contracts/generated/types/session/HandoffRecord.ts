import type { AttemptId } from "../common/AttemptId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";
import type { Handoff } from "../session/Handoff.ts";
import type { HandoffResult } from "../session/HandoffResult.ts";
import type { HandoffRole } from "../session/HandoffRole.ts";
import type { HandoffSmooth } from "../session/HandoffSmooth.ts";
import type { HandoffWork } from "../session/HandoffWork.ts";
import type { ShortQuestionOutcome } from "../session/ShortQuestionOutcome.ts";
import type { CheckEnd } from "../ship/CheckEnd.ts";

/**
 * A stored handoff. claims holds what the agent said, as it gave it. It is an untrusted statement, to be shown as plain text. facts holds what the factory knows itself. If a run ended without a handoff, the factory writes one without claims. runId is absent for a question about a ticket, which belongs to no run. programStart is absent when the factory can't tell it. replaces names the earlier handoff of the same run, and only the last one is shown.
 */
export interface HandoffRecord {
  format: 1;
  handoffId: Id;
  itemId: ItemId;
  runId?: RunId;
  attemptId?: AttemptId;
  programStart?: Id;
  author: "agent" | "factory";
  role: HandoffRole;
  typeOfWork: HandoffWork;
  result: HandoffResult;
  smooth: HandoffSmooth;
  replaces?: Id;
  /**
   * The commit that the handoff speaks about.
   */
  revision?: string;
  /**
   * Places for references to two logs. Nothing records them yet.
   *
   * @maxItems 2
   */
  logRefs?: Id[];
  recordedAt: Instant;
  claims?: Handoff;
  /**
   * The agent had read something sensitive, so its text is not shown and not found.
   */
  withheld?: true;
  facts: {
    question?: ShortQuestionOutcome;
    runState?: Id;
    change?: {
      baseRevision: string;
      headRevision: string;
      commits: number;
      changedFiles: number;
      /**
       * The first changed paths.
       *
       * @maxItems 50
       */
      files: string[];
      /**
       * @maxItems 20
       */
      checks: {
        command: string;
        end: CheckEnd;
      }[];
    };
    durationMs?: number;
    /**
     * Estimated cost at list prices. Absent when it is not known.
     */
    pricedUsd?: string;
  };
}
