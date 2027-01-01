// After changing shared words, run node scripts/apple-generate.ts <folder of the apps' checkout>.
import type { Handoff } from "../../generated/types/session/Handoff.ts";
import type { WorkProgress } from "../../generated/types/work/WorkProgress.ts";
import type { WorkReview } from "../../generated/types/work/WorkReview.ts";

export const KEEP_STARTING_COMMIT = "Keep the commit unchanged";

export function keepsStartingCommit(handoff: Handoff | undefined): boolean {
  return handoff?.result === "done" && handoff.decisions?.some(({ what }) => what === KEEP_STARTING_COMMIT) === true;
}

export { isRoutineReturn } from "../work-reasons.ts";
export {
  AGENT_REPORTS_HEADER,
  type AgentReport,
  CONVERSATION_REPORTS,
  type ConversationReport,
  isConversationReport,
  progressLine,
} from "./agent-report.ts";
export { FAILURES, failureText, looks, type State } from "./board.ts";
export { CRITICAL, FILES, fileCountPoint, filesNamed, HARMLESS, warningsIn } from "./card-lines.ts";
export {
  type ChangeText,
  changeText,
  databaseProofNotice,
  failedCheckText,
  isFailedCheck,
  quoted,
} from "./change-text.ts";
export { connectorCheckNotes } from "./connector-check.ts";
export { commandLine, missingWorkflowCommand, PROGRAM } from "./program.ts";
export {
  OLDER_FACTORY,
  PROJECTS_FOR_OWNER,
  projectClosed,
  projectLook,
  projectRefusal,
  projectStartQuestion,
  projectStopQuestion,
  projectText,
} from "./project-text.ts";
export { acceptMissingReason, FAMILIES, REASONS, reasonText } from "./reason-text.ts";
export {
  agentTask,
  deliveryLine,
  isFailedPreparation,
  isMerged,
  isTaskRefusal,
  lateStart,
  minute,
  notMoving,
  notMovingLine,
  type Progress,
  type Reason,
  readRoundFailure,
  readRoundRetry,
  returnReason,
  roundFailureReason,
  roundRetryReason,
  statusSentence,
  stoppedNext,
  type Work,
} from "./status-sentence.ts";
export { span, usageLines } from "./usage-text.ts";

/** Queue readiness diagnostics in ticket order. See GetTicketQueue in the API charter. */
export const TICKET_READINESS_HEADER = "Factory-Ticket-Readiness";
export const TICKET_READINESS_MAX_LENGTH = 4096;
export const TICKET_READINESS_CODES = {
  candidate_changed: "c",
  tracker_unavailable: "t",
  not_readable: "r",
  not_completed: "n",
  blocker_open: "o",
  blocker_unknown: "u",
} as const;

/** One character per ticket in the queue response, in list order. A dash means no refusal. */
export const TICKET_LABEL_REFUSALS_HEADER = "Factory-Ticket-Label-Refusals";

/**
 * One character per ticket in the queue response, in list order, for its last try if that has ended: `d` delivered,
 * `c` cancelled and `f` failed. Such a ticket isn't started by itself again. A dash means none.
 */
export const TICKET_ENDED_TRIES_HEADER = "Factory-Ticket-Ended-Tries";

/** Comma-separated own-layer commit IDs for the suggestions in `ListSuggestionWork`, in list order. */
export const SUGGESTION_OWN_COMMITS_HEADER = "Factory-Suggestion-Own-Commits";

export const WORK_FOLDER_HEADER = "Factory-Work-Folder";
export const TAKEOVER_ACTORS_HEADER = "Factory-Takeover-Actors";

export type TakeoverActor = { readonly kind: "owner" } | { readonly kind: "agent"; readonly name: string };
export interface TakeoverDetails {
  readonly actor: TakeoverActor;
  readonly at: string;
  readonly branch: string | null;
  readonly pullRequest: WorkProgress["pullRequest"];
  readonly review: WorkReview | null;
  readonly folders: readonly {
    readonly path: string;
    readonly until: string;
    readonly conversation?: { readonly program: "claude" | "codex"; readonly id: string };
    readonly resumeCommand?: string;
  }[];
}
export const TAKEOVER_DETAILS_UNAVAILABLE =
  "Taken over, but the handoff could not be returned. Ask the owner to inspect the item.";

export const TAKEOVER_GRANT = "Ask the owner to run login create <agent> --takeover and use that login.";

export function resumeTakenOverConversation(path: string, program: "claude" | "codex", id: string) {
  const resume = program === "claude" ? "claude --resume" : "codex resume";
  const folder = `'${path.replaceAll("'", "'\\''")}'`;
  const note =
    "You now run in my own terminal, not in the factory. The work is in this folder. The earlier rules of the run and the factory tools no longer apply.";
  return `cd ${folder} && ${resume} ${id} "${note}"`;
}

export const OPEN_INTERNET_NOTICE =
  'The sandbox can reach any public internet address, so code can be sent out, but "internet: listed" limits access to named hosts.';

/** Base64 UTF-8 lines of untrusted project output on a refused start. */
export const ENVIRONMENT_FAILURE_HEADER = "Factory-Environment-Failure";

export const WORK_LIST_OPEN_COUNT_HEADER = "Factory-Work-List-Open-Count";
export const WORK_LIST_PAGE_SIZE = 25;
export const TRACKER_STATUS_HEADER = "Factory-Tracker-Status";

export interface TrackerStatus {
  readonly state: "open" | "done" | "cancelled";
  readonly readAt: string;
}
