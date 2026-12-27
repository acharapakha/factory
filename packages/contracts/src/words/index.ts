// After changing shared words, run node scripts/apple-generate.ts <folder of the apps' checkout>.
export { FAILURES, failureText, looks, type State } from "./board.ts";
export { CRITICAL, FILES, fileCountPoint, filesNamed, HARMLESS, warningsIn } from "./card-lines.ts";
export { type ChangeText, changeText, quoted } from "./change-text.ts";
export { commandLine, missingWorkflowCommand, PROGRAM } from "./program.ts";
export { acceptMissingReason, FAMILIES, REASONS, reasonText } from "./reason-text.ts";
export {
  agentTask,
  isMerged,
  lateStart,
  minute,
  type Progress,
  type Reason,
  statusSentence,
  stoppedNext,
  type Work,
} from "./status-sentence.ts";
export { span, usageLines } from "./usage-text.ts";
