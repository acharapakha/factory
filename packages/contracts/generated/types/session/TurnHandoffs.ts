import type { Id } from "../common/Id.ts";
import type { Handoff } from "../session/Handoff.ts";
import type { HandoffResult } from "../session/HandoffResult.ts";
import type { HandoffWork } from "../session/HandoffWork.ts";
import type { ShortQuestionOutcome } from "../session/ShortQuestionOutcome.ts";

/**
 * What the host seals with a turn. programStart names the last start of the agent's program in that turn. questions lists the short runs that answered one question for the turn.
 */
export interface TurnHandoffs {
  programStart: Id;
  handoff?: Handoff;
  /**
   * @maxItems 20
   */
  questions: {
    programStart: Id;
    typeOfWork: HandoffWork;
    result: HandoffResult;
    question?: ShortQuestionOutcome;
    /**
     * The commit that the question was about.
     */
    revision?: string;
    durationMs: number;
    handoff?: Handoff;
  }[];
}
