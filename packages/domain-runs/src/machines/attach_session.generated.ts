// generated from machines/attach_session.machine.json by `sim gen`; do not edit

export const ATTACH_SESSION_STATES = [
  "detached",
  "read_only",
  "interactive",
] as const;
export const ATTACH_SESSION_FINAL = [] as const;
export const ATTACH_SESSION_EVENTS = [
  "attach",
  "disconnect",
  "request_interactive",
  "owner_instruction",
  "detach",
  "run_ended",
  "interrupted",
] as const;
export const ATTACH_SESSION_GUARDS = [
  "interactive_tier_authorized",
  "access_lost",
] as const;

export type AttachSessionTag = (typeof ATTACH_SESSION_STATES)[number];
export type AttachSessionEventType = (typeof ATTACH_SESSION_EVENTS)[number];
export type AttachSessionGuard = (typeof ATTACH_SESSION_GUARDS)[number];
export type AttachSessionTransitionId =
  | "detached.attach.read_only"
  | "read_only.disconnect.detached"
  | "read_only.request_interactive.interactive"
  | "interactive.owner_instruction.interactive"
  | "interactive.detach.detached"
  | "read_only.run_ended.detached"
  | "interactive.run_ended.detached"
  | "interactive.disconnect.detached"
  | "interactive.interrupted.detached"
  | "read_only.interrupted.detached"
  | "detached.run_ended.detached";

export const ATTACH_SESSION_INITIAL = "detached" satisfies AttachSessionTag;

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
export function attachSessionStep(
  tag: AttachSessionTag,
  type: AttachSessionEventType,
  guard: (g: AttachSessionGuard) => boolean,
): { id: AttachSessionTransitionId; to: AttachSessionTag } | null {
  switch (tag) {
    case "detached":
      if (type === "attach") {
        return { id: "detached.attach.read_only", to: "read_only" };
      }
      if (type === "run_ended") {
        return { id: "detached.run_ended.detached", to: "detached" };
      }
      return null;
    case "read_only":
      if (type === "disconnect") {
        return { id: "read_only.disconnect.detached", to: "detached" };
      }
      if (type === "request_interactive") {
        if (guard("interactive_tier_authorized")) return { id: "read_only.request_interactive.interactive", to: "interactive" };
        return null;
      }
      if (type === "run_ended") {
        return { id: "read_only.run_ended.detached", to: "detached" };
      }
      if (type === "interrupted") {
        if (guard("access_lost")) return { id: "read_only.interrupted.detached", to: "detached" };
        return null;
      }
      return null;
    case "interactive":
      if (type === "owner_instruction") {
        return { id: "interactive.owner_instruction.interactive", to: "interactive" };
      }
      if (type === "detach") {
        return { id: "interactive.detach.detached", to: "detached" };
      }
      if (type === "run_ended") {
        return { id: "interactive.run_ended.detached", to: "detached" };
      }
      if (type === "disconnect") {
        return { id: "interactive.disconnect.detached", to: "detached" };
      }
      if (type === "interrupted") {
        return { id: "interactive.interrupted.detached", to: "detached" };
      }
      return null;
    default:
      return null;
  }
}
