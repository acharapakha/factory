/**
 * The closed message vocabulary: twelve user kinds (question to ack) and the two system kinds (no_answer, redirect_notice), which only a system identity may carry (rule message-identity in src/rules.ts). ack is a communication body and never stands in for the fenced delivery acknowledgement.
 */
export type MessageKind =
  | "question"
  | "answer"
  | "status_request"
  | "status"
  | "steer"
  | "decision"
  | "handoff"
  | "blocker"
  | "check_in"
  | "finding"
  | "human_step_report"
  | "ack"
  | "no_answer"
  | "redirect_notice";
