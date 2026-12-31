// After changing shared words, run node scripts/apple-generate.ts <folder of the apps' checkout>.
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
export { type ChangeText, changeText, failedCheckText, quoted } from "./change-text.ts";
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
  isMerged,
  lateStart,
  minute,
  notMoving,
  notMovingLine,
  type Progress,
  type Reason,
  readRoundRetry,
  returnReason,
  roundRetryReason,
  statusSentence,
  stoppedNext,
  type Work,
} from "./status-sentence.ts";
export { span, usageLines } from "./usage-text.ts";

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
