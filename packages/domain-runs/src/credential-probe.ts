// The credential probe machine per (adapter, image, config) tuple.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import type { Builders, Step } from "./machine.ts";
import { type CredentialProbeTransitionId, credentialProbeStep } from "./machines/credential_probe.generated.ts";

export interface ProbeTuple {
  readonly adapter: string;
  readonly image: string;
  readonly config: string;
}

export type CredentialProbeVerdict = "isolated" | "readable_compensated" | "failed";

export type CredentialProbeState =
  | { readonly tag: "unprobed"; readonly tuple: ProbeTuple }
  | { readonly tag: "probing"; readonly tuple: ProbeTuple }
  | { readonly tag: "isolated"; readonly tuple: ProbeTuple; readonly evidenceRef: Id }
  | { readonly tag: "readable_compensated"; readonly tuple: ProbeTuple; readonly evidenceRef: Id }
  | { readonly tag: "failed"; readonly tuple: ProbeTuple; readonly evidenceRef?: Id };

export type CredentialProbeEvent =
  | { readonly type: "probe_started"; readonly tuple: ProbeTuple }
  | { readonly type: "result_isolated"; readonly tuple: ProbeTuple; readonly evidenceRef: Id }
  | { readonly type: "result_readable"; readonly tuple: ProbeTuple; readonly evidenceRef: Id }
  | { readonly type: "result_failed"; readonly tuple: ProbeTuple; readonly evidenceRef?: Id }
  | { readonly type: "material_change"; readonly tuple: ProbeTuple };

export interface ProbeObservation {
  readonly tuple: ProbeTuple;
  readonly outcome: "isolated" | "readable_compensated" | "failed" | "timeout" | "inconclusive";
  readonly evidenceRef?: Id;
}

/** `late_completion`: a probe completion for an older tuple, discarded without touching the current tuple. */
export type CredentialProbeRejection = "invalid_transition" | "late_completion";

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;

/** True when `tuple` carries non-empty adapter, image and config identifiers. */
export function isProbeTuple(tuple: unknown): tuple is ProbeTuple {
  if (!isRecord(tuple)) return false;
  return (
    "adapter" in tuple &&
    "image" in tuple &&
    "config" in tuple &&
    isText(tuple.adapter) &&
    isText(tuple.image) &&
    isText(tuple.config)
  );
}

/** True when both tuples are well formed and name the same adapter, image and config. */
export function sameProbeTuple(a: ProbeTuple, b: ProbeTuple): boolean {
  return isProbeTuple(a) && isProbeTuple(b) && a.adapter === b.adapter && a.image === b.image && a.config === b.config;
}

/** Opens a fresh probe tracker in `unprobed` for `tuple`. */
export function createCredentialProbe(tuple: ProbeTuple): CredentialProbeState {
  if (!isProbeTuple(tuple)) throw new RangeError("probe tuple requires non-empty adapter, image and config");
  return { tag: "unprobed", tuple: { adapter: tuple.adapter, image: tuple.image, config: tuple.config } };
}

/**
 * Turns a probe observation into its machine completion event. Missing evidence, timeouts and
 * inconclusive runs always become `result_failed`.
 */
export function probeOutcomeEvent(
  observation: ProbeObservation,
): Extract<CredentialProbeEvent, { readonly type: "result_isolated" | "result_readable" | "result_failed" }> {
  const { tuple, outcome, evidenceRef } = observation;
  if (outcome === "isolated" && isText(evidenceRef)) {
    return { type: "result_isolated", tuple, evidenceRef };
  }
  if (outcome === "readable_compensated" && isText(evidenceRef)) {
    return { type: "result_readable", tuple, evidenceRef };
  }
  return isText(evidenceRef) ? { type: "result_failed", tuple, evidenceRef } : { type: "result_failed", tuple };
}

type StateAt<T extends CredentialProbeState["tag"]> = Extract<CredentialProbeState, { readonly tag: T }>;
type EventFor<T extends CredentialProbeEvent["type"]> = Extract<CredentialProbeEvent, { readonly type: T }>;

const resetTuple = (
  _state: CredentialProbeState,
  event: EventFor<"material_change">,
): Step<StateAt<"unprobed">, never> => ({
  state: {
    tag: "unprobed",
    tuple: { adapter: event.tuple.adapter, image: event.tuple.image, config: event.tuple.config },
  },
  effects: [],
});

const build: Builders<CredentialProbeState, CredentialProbeEvent, never, CredentialProbeTransitionId> = {
  "unprobed.probe_started.probing": (s) => ({ state: { tag: "probing", tuple: s.tuple }, effects: [] }),
  "unprobed.material_change.unprobed": resetTuple,
  "probing.result_isolated.isolated": (s, e) => ({
    state: { tag: "isolated", tuple: s.tuple, evidenceRef: e.evidenceRef },
    effects: [],
  }),
  "probing.result_readable.readable_compensated": (s, e) => ({
    state: { tag: "readable_compensated", tuple: s.tuple, evidenceRef: e.evidenceRef },
    effects: [],
  }),
  "probing.result_failed.failed": (s, e) => ({
    state: isText(e.evidenceRef)
      ? { tag: "failed", tuple: s.tuple, evidenceRef: e.evidenceRef }
      : { tag: "failed", tuple: s.tuple },
    effects: [],
  }),
  "probing.material_change.unprobed": resetTuple,
  "isolated.material_change.unprobed": resetTuple,
  "readable_compensated.material_change.unprobed": resetTuple,
  "failed.material_change.unprobed": resetTuple,
};

const stepTable = (
  tag: CredentialProbeState["tag"],
  type: CredentialProbeEvent["type"],
  guard: (g: never) => boolean,
) => credentialProbeStep(tag, type, guard);

const leaves = <K extends CredentialProbeTransitionId>(
  id: K,
  state: CredentialProbeState,
): state is Extract<CredentialProbeState, { readonly tag: K extends `${infer F}.${string}.${string}` ? F : never }> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends CredentialProbeTransitionId>(
  id: K,
  event: CredentialProbeEvent,
): event is Extract<CredentialProbeEvent, { readonly type: K extends `${string}.${infer E}.${string}` ? E : never }> =>
  id.split(".")[1] === event.type;

function fire<K extends CredentialProbeTransitionId>(
  id: K,
  state: CredentialProbeState,
  event: CredentialProbeEvent,
): Step<CredentialProbeState, never> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

const isCompletion = (
  event: CredentialProbeEvent,
): event is Extract<CredentialProbeEvent, { readonly type: "result_isolated" | "result_readable" | "result_failed" }> =>
  event.type === "result_isolated" || event.type === "result_readable" || event.type === "result_failed";

export const credentialProbeTransition: Transition<
  CredentialProbeState,
  CredentialProbeEvent,
  never,
  CredentialProbeRejection
> = (state, event) => {
  if (!isRecord(state) || !isProbeTuple(state.tuple) || !isRecord(event) || !isProbeTuple(event.tuple)) {
    return err({ rejected: "invalid_transition", state, event });
  }
  if (isCompletion(event) && !sameProbeTuple(state.tuple, event.tuple)) {
    return err({ rejected: "late_completion", state, event });
  }
  if (event.type === "probe_started" && !sameProbeTuple(state.tuple, event.tuple)) {
    return err({ rejected: "invalid_transition", state, event });
  }
  // Missing evidence on an isolated or readable report fails closed instead of recording an unsupported pass.
  const effectiveEvent: CredentialProbeEvent =
    (event.type === "result_isolated" || event.type === "result_readable") && !isText(event.evidenceRef)
      ? { type: "result_failed", tuple: event.tuple }
      : event;

  const hit = stepTable(state.tag, effectiveEvent.type, () => false);
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok(fire(hit.id, state, effectiveEvent));
};
