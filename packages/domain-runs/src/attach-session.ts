// The owner's control of a run's attach view. Authorization and audit are supplied by the caller.
import type { Transition } from "@acharapakha/factory-kernel";
import { type Builders, type Each, type EachType, type InvalidTransition, machine } from "./machine.ts";
import {
  type AttachSessionGuard,
  type AttachSessionTag,
  type AttachSessionTransitionId,
  attachSessionStep,
} from "./machines/attach_session.generated.ts";
import type { RunsEffect } from "./types.ts";

export type AttachSessionState = Each<AttachSessionTag, unknown>;

export type AttachSessionEvent =
  /** Sent after the read-only open is authorized and durably audited. */
  | EachType<"attach" | "disconnect" | "owner_instruction" | "detach" | "run_ended">
  | { readonly type: "request_interactive"; readonly interactiveTierAuthorized: boolean }
  | {
      readonly type: "interrupted";
      readonly reason: "wait" | "stop" | "cancel" | "fence" | "revoked" | "expired" | "handover";
    };

const guards: { readonly [G in AttachSessionGuard]: (s: AttachSessionState, e: AttachSessionEvent) => boolean } = {
  interactive_tier_authorized: (_s, e) => e.type === "request_interactive" && e.interactiveTierAuthorized === true,
  access_lost: (_s, e) => e.type === "interrupted" && (e.reason === "revoked" || e.reason === "expired"),
};

const detached = () => ({ state: { tag: "detached" } as const, effects: [] });

const build: Builders<AttachSessionState, AttachSessionEvent, RunsEffect, AttachSessionTransitionId> = {
  "detached.attach.read_only": () => ({ state: { tag: "read_only" }, effects: [] }),
  "read_only.disconnect.detached": detached,
  "read_only.request_interactive.interactive": () => ({ state: { tag: "interactive" }, effects: [] }),
  "interactive.owner_instruction.interactive": (s) => ({ state: s, effects: [] }),
  "interactive.detach.detached": detached,
  "read_only.run_ended.detached": detached,
  "interactive.run_ended.detached": detached,
  "interactive.disconnect.detached": detached,
  "interactive.interrupted.detached": detached,
  "read_only.interrupted.detached": detached,
  "detached.run_ended.detached": detached,
};

export const attachSessionTransition: Transition<
  AttachSessionState,
  AttachSessionEvent,
  RunsEffect,
  InvalidTransition
> = machine(attachSessionStep, guards, build);
