import type { Transition } from "@acharapakha/factory-contracts/kernel";
import { type Builders, type InvalidTransition, machine, type Step } from "./machine.ts";
import {
  type ConnectorEnrollmentGuard,
  type ConnectorEnrollmentTransitionId,
  connectorEnrollmentStep,
} from "./machines/connector_enrollment.generated.ts";

interface Candidate {
  readonly instanceId: string;
  readonly generation: number;
}

interface Progress extends Candidate {
  readonly required: readonly string[];
  readonly completed: readonly string[];
  readonly installationPresent: boolean;
  readonly attempt: number;
}

const checkFailures = [
  "pending_account",
  "no_credential",
  "wrong_identity",
  "scope_mismatch",
  "unsupported",
  "unavailable",
] as const;
type CheckFailure = (typeof checkFailures)[number];

export type EnrollmentState =
  | (Progress & { readonly tag: "draft" })
  | (Progress & { readonly tag: "waiting"; readonly reason?: CheckFailure })
  | (Progress & { readonly tag: "writing"; readonly purpose: string })
  | (Progress & { readonly tag: "write_uncertain"; readonly purpose: string })
  | (Progress & { readonly tag: "checking" })
  | (Progress & { readonly tag: "verified" })
  | (Candidate & { readonly tag: "selected" })
  | (Candidate & { readonly tag: "retired" });

export type EnrollmentEvent =
  | { readonly type: "prepared"; readonly installationPresent: boolean }
  | {
      readonly type: "upload_claimed";
      readonly purpose: string;
      readonly nonceMatches: boolean;
      readonly sessionMatches: boolean;
      readonly generation: number;
    }
  | { readonly type: "put_confirmed"; readonly purpose: string }
  | { readonly type: "put_uncertain" }
  | { readonly type: "read_back"; readonly outcome: "present" | "missing" | "inconclusive" }
  | { readonly type: "verification_requested" }
  | { readonly type: "checked"; readonly attempt: number; readonly status: "ok" | CheckFailure }
  | {
      readonly type: "published";
      readonly evidenceFresh: boolean;
      readonly revisionsMatch: boolean;
      readonly targetLive: boolean;
    }
  | { readonly type: "evidence_changed" }
  | { readonly type: "disabled" }
  | { readonly type: "cancelled" };

export type EnrollmentEffect =
  | (Candidate & {
      readonly type: "consume_slot" | "read_back_slot" | "isolate_orphaned_bytes";
      readonly purpose: string;
    })
  | (Candidate & { readonly type: "start_check"; readonly attempt: number })
  | (Candidate & { readonly type: "refuse_publication"; readonly reason: "stale_evidence" })
  | (Candidate & { readonly type: "start_fresh_generation" | "select_generation" | "invalidate_access" });

export function openEnrollment({
  instanceId,
  generation,
  required,
}: Candidate & { readonly required: readonly string[] }): EnrollmentState {
  return {
    tag: "draft",
    instanceId,
    generation,
    required: [...required],
    completed: [],
    installationPresent: false,
    attempt: 0,
  };
}

type StateAt<T> = Extract<EnrollmentState, { readonly tag: T }>;

const claimedPurpose = (state: EnrollmentState, event: EnrollmentEvent): boolean =>
  state.tag === "writing" && event.type === "put_confirmed" && state.purpose === event.purpose;

const complete = (state: Progress, additionallyCompleted?: string): boolean =>
  state.required.every((purpose) => purpose === additionallyCompleted || state.completed.includes(purpose));

const guards: Record<ConnectorEnrollmentGuard, (state: EnrollmentState, event: EnrollmentEvent) => boolean> = {
  ready_on_prepare: (state, event) =>
    state.tag === "draft" && event.type === "prepared" && event.installationPresent === true && complete(state),
  unused_authorized_slot: (state, event) =>
    state.tag === "waiting" &&
    event.type === "upload_claimed" &&
    event.nonceMatches === true &&
    event.sessionMatches === true &&
    Number.isSafeInteger(event.generation) &&
    event.generation > 0 &&
    event.generation === state.generation &&
    state.required.includes(event.purpose) &&
    !state.completed.includes(event.purpose),
  claimed_purpose: claimedPurpose,
  last_confirmed_with_installation: (state, event) =>
    state.tag === "writing" &&
    claimedPurpose(state, event) &&
    state.installationPresent &&
    complete(state, state.purpose),
  slot_present: (_, event) => event.type === "read_back" && event.outcome === "present",
  last_present_with_installation: (state, event) =>
    state.tag === "write_uncertain" &&
    event.type === "read_back" &&
    event.outcome === "present" &&
    state.installationPresent &&
    complete(state, state.purpose),
  slot_unresolved: (_, event) =>
    event.type === "read_back" && (event.outcome === "missing" || event.outcome === "inconclusive"),
  uploads_complete: (state) => state.tag === "waiting" && complete(state),
  current_success: (state, event) =>
    state.tag === "checking" && event.type === "checked" && event.attempt === state.attempt && event.status === "ok",
  current_failure: (state, event) =>
    state.tag === "checking" &&
    event.type === "checked" &&
    event.attempt === state.attempt &&
    event.status !== "ok" &&
    checkFailures.includes(event.status),
  publish_ready: (_, event) =>
    event.type === "published" &&
    event.evidenceFresh === true &&
    event.revisionsMatch === true &&
    event.targetLive === true,
  stale_evidence: (_, event) => event.type === "published" && event.evidenceFresh === false,
};

const candidate = ({ instanceId, generation }: Candidate): Candidate => ({ instanceId, generation });

function waiting(
  { instanceId, generation, required, completed, installationPresent, attempt }: Progress,
  reason?: CheckFailure,
): Step<StateAt<"waiting">, EnrollmentEffect> {
  const state = { tag: "waiting", instanceId, generation, required, completed, installationPresent, attempt } as const;
  return { state: reason === undefined ? state : { ...state, reason }, effects: [] };
}

function check({
  instanceId,
  generation,
  required,
  completed,
  installationPresent,
  attempt,
}: Progress): Step<StateAt<"checking">, EnrollmentEffect> {
  return {
    state: { tag: "checking", instanceId, generation, required, completed, installationPresent, attempt: attempt + 1 },
    effects: [{ type: "start_check", instanceId, generation, attempt: attempt + 1 }],
  };
}

function completeSlot(state: Progress & { readonly purpose: string }): Progress {
  return { ...state, completed: [...state.completed, state.purpose] };
}

function retired(state: Candidate, effects: readonly EnrollmentEffect[]): Step<StateAt<"retired">, EnrollmentEffect> {
  return { state: { tag: "retired", ...candidate(state) }, effects };
}

function cancel(
  state: Exclude<EnrollmentState, StateAt<"selected" | "retired">>,
): Step<StateAt<"retired">, EnrollmentEffect> {
  const purposes =
    state.tag === "writing" || state.tag === "write_uncertain" ? [...state.completed, state.purpose] : state.completed;
  return retired(
    state,
    purposes.map((purpose) => ({ type: "isolate_orphaned_bytes", ...candidate(state), purpose })),
  );
}

const build: Builders<EnrollmentState, EnrollmentEvent, EnrollmentEffect, ConnectorEnrollmentTransitionId> = {
  "draft.prepared.checking": (state) => check({ ...state, installationPresent: true }),
  "draft.prepared.waiting": (state, { installationPresent }) =>
    waiting({ ...state, installationPresent: installationPresent === true }),
  "waiting.upload_claimed.writing": (state, { purpose }) => ({
    state: { ...state, tag: "writing", purpose },
    effects: [{ type: "consume_slot", ...candidate(state), purpose }],
  }),
  "writing.put_confirmed.checking": (state) => check(completeSlot(state)),
  "writing.put_confirmed.waiting": (state) => waiting(completeSlot(state)),
  "writing.put_uncertain.write_uncertain": (state) => ({
    state: { ...state, tag: "write_uncertain" },
    effects: [{ type: "read_back_slot", ...candidate(state), purpose: state.purpose }],
  }),
  "write_uncertain.read_back.checking": (state) => check(completeSlot(state)),
  "write_uncertain.read_back.waiting": (state) => waiting(completeSlot(state)),
  "write_uncertain.read_back.retired": (state) =>
    retired(state, [{ type: "start_fresh_generation", ...candidate(state) }]),
  "waiting.verification_requested.checking": check,
  "checking.checked.verified": (state) => ({
    state: { ...state, tag: "verified", installationPresent: true },
    effects: [],
  }),
  "checking.checked.waiting": (state, { status }) => waiting(state, status === "ok" ? undefined : status),
  "verified.published.selected": (state) => ({
    state: { tag: "selected", ...candidate(state) },
    effects: [{ type: "select_generation", ...candidate(state) }],
  }),
  "verified.published.checking": (state) => {
    const next = check(state);
    return {
      state: next.state,
      effects: [{ type: "refuse_publication", ...candidate(state), reason: "stale_evidence" }, ...next.effects],
    };
  },
  "verified.evidence_changed.checking": check,
  "selected.disabled.retired": (state) => retired(state, [{ type: "invalidate_access", ...candidate(state) }]),
  "draft.cancelled.retired": cancel,
  "waiting.cancelled.retired": cancel,
  "writing.cancelled.retired": cancel,
  "write_uncertain.cancelled.retired": cancel,
  "checking.cancelled.retired": cancel,
  "verified.cancelled.retired": cancel,
};

export const enrollmentTransition: Transition<EnrollmentState, EnrollmentEvent, EnrollmentEffect, InvalidTransition> =
  machine(connectorEnrollmentStep, guards, build);
