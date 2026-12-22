// generated from machines/claude_session.machine.json by `sim gen`; do not edit

export const CLAUDE_SESSION_STATES = [
  "prepared",
  "launching",
  "opening",
  "streaming",
  "settling",
  "stopping",
  "completed",
  "failed",
] as const;
export const CLAUDE_SESSION_FINAL = [
  "completed",
  "failed",
] as const;
export const CLAUDE_SESSION_EVENTS = [
  "turn",
  "launched",
  "refused",
  "initialized",
  "result",
  "violation",
  "stop",
  "exited",
] as const;
export const CLAUDE_SESSION_GUARDS = [
  "clean",
] as const;

export type ClaudeSessionTag = (typeof CLAUDE_SESSION_STATES)[number];
export type ClaudeSessionEventType = (typeof CLAUDE_SESSION_EVENTS)[number];
export type ClaudeSessionGuard = (typeof CLAUDE_SESSION_GUARDS)[number];
export type ClaudeSessionTransitionId =
  | "prepared.turn.launching"
  | "prepared.stop.failed"
  | "launching.launched.opening"
  | "launching.stop.stopping"
  | "launching.refused.failed"
  | "opening.initialized.streaming"
  | "opening.violation.stopping"
  | "opening.stop.stopping"
  | "opening.exited.failed"
  | "streaming.result.settling"
  | "streaming.violation.stopping"
  | "streaming.stop.stopping"
  | "streaming.exited.failed"
  | "settling.exited.completed"
  | "settling.exited.failed"
  | "settling.violation.stopping"
  | "settling.stop.stopping"
  | "stopping.stop.stopping"
  | "stopping.violation.stopping"
  | "stopping.refused.failed"
  | "stopping.exited.failed";

export const CLAUDE_SESSION_INITIAL = "prepared" satisfies ClaudeSessionTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function claudeSessionStep(
  tag: ClaudeSessionTag,
  type: ClaudeSessionEventType,
  guard: (g: ClaudeSessionGuard) => boolean,
): { id: ClaudeSessionTransitionId; to: ClaudeSessionTag } | null {
  switch (tag) {
    case "prepared":
      if (type === "turn") {
        return { id: "prepared.turn.launching", to: "launching" };
      }
      if (type === "stop") {
        return { id: "prepared.stop.failed", to: "failed" };
      }
      return null;
    case "launching":
      if (type === "launched") {
        return { id: "launching.launched.opening", to: "opening" };
      }
      if (type === "stop") {
        return { id: "launching.stop.stopping", to: "stopping" };
      }
      if (type === "refused") {
        return { id: "launching.refused.failed", to: "failed" };
      }
      return null;
    case "opening":
      if (type === "initialized") {
        return { id: "opening.initialized.streaming", to: "streaming" };
      }
      if (type === "violation") {
        return { id: "opening.violation.stopping", to: "stopping" };
      }
      if (type === "stop") {
        return { id: "opening.stop.stopping", to: "stopping" };
      }
      if (type === "exited") {
        return { id: "opening.exited.failed", to: "failed" };
      }
      return null;
    case "streaming":
      if (type === "result") {
        return { id: "streaming.result.settling", to: "settling" };
      }
      if (type === "violation") {
        return { id: "streaming.violation.stopping", to: "stopping" };
      }
      if (type === "stop") {
        return { id: "streaming.stop.stopping", to: "stopping" };
      }
      if (type === "exited") {
        return { id: "streaming.exited.failed", to: "failed" };
      }
      return null;
    case "settling":
      if (type === "exited") {
        if (guard("clean")) return { id: "settling.exited.completed", to: "completed" };
        return { id: "settling.exited.failed", to: "failed" };
      }
      if (type === "violation") {
        return { id: "settling.violation.stopping", to: "stopping" };
      }
      if (type === "stop") {
        return { id: "settling.stop.stopping", to: "stopping" };
      }
      return null;
    case "stopping":
      if (type === "stop") {
        return { id: "stopping.stop.stopping", to: "stopping" };
      }
      if (type === "violation") {
        return { id: "stopping.violation.stopping", to: "stopping" };
      }
      if (type === "refused") {
        return { id: "stopping.refused.failed", to: "failed" };
      }
      if (type === "exited") {
        return { id: "stopping.exited.failed", to: "failed" };
      }
      return null;
    default:
      return null;
  }
}
