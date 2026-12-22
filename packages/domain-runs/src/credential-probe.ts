// The credential probe machine per (adapter, CLI version, image, config) tuple with probe generations.
import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import type { Builders, Step } from "./machine.ts";
import {
  type CredentialProbeGuard,
  type CredentialProbeTransitionId,
  credentialProbeStep,
} from "./machines/credential_probe.generated.ts";

export interface ProbeTuple {
  readonly adapter: string;
  readonly cliVersion: string;
  readonly image: string;
  readonly config: string;
}

export type CredentialProbeVerdict = "isolated" | "readable_compensated" | "failed";

interface ProbeBase {
  readonly tuple: ProbeTuple;
  readonly probeGeneration: number;
}

export type CredentialProbeState =
  | (ProbeBase & { readonly tag: "unprobed" })
  | (ProbeBase & { readonly tag: "probing" })
  | (ProbeBase & { readonly tag: "isolated"; readonly evidenceRef: Id })
  | (ProbeBase & { readonly tag: "readable_compensated"; readonly evidenceRef: Id })
  | (ProbeBase & { readonly tag: "failed"; readonly evidenceRef?: Id });

export type CredentialProbeEvent =
  | { readonly type: "probe_started"; readonly tuple: ProbeTuple; readonly probeGeneration?: number }
  | {
      readonly type: "result_isolated";
      readonly tuple: ProbeTuple;
      readonly probeGeneration: number;
      readonly evidenceRef: Id;
    }
  | {
      readonly type: "result_readable";
      readonly tuple: ProbeTuple;
      readonly probeGeneration: number;
      readonly evidenceRef: Id;
    }
  | {
      readonly type: "result_failed";
      readonly tuple: ProbeTuple;
      readonly probeGeneration: number;
      readonly evidenceRef?: Id;
    }
  | { readonly type: "material_change"; readonly tuple: ProbeTuple };

export interface ProbeObservation {
  readonly tuple: ProbeTuple;
  readonly probeGeneration: number;
  readonly outcome: "isolated" | "readable_compensated" | "failed" | "timeout" | "inconclusive";
  readonly evidenceRef?: Id;
}

/** `late_completion`: a probe completion for an older tuple or probe generation, discarded without touching state. */
export type CredentialProbeRejection = "invalid_transition" | "late_completion";

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
const isNonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isPosInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;

/** True when `tuple` carries non-empty adapter, CLI version, image and config identifiers. */
export function isProbeTuple(tuple: unknown): tuple is ProbeTuple {
  return (
    isRecord(tuple) &&
    "adapter" in tuple &&
    "cliVersion" in tuple &&
    isText(tuple.cliVersion) &&
    "image" in tuple &&
    "config" in tuple &&
    isText(tuple.adapter) &&
    isText(tuple.image) &&
    isText(tuple.config)
  );
}

/** True when both tuples are well formed and name the same adapter, CLI version, image and config. */
export function sameProbeTuple(a: ProbeTuple, b: ProbeTuple): boolean {
  return (
    isProbeTuple(a) &&
    isProbeTuple(b) &&
    a.adapter === b.adapter &&
    a.cliVersion === b.cliVersion &&
    a.image === b.image &&
    a.config === b.config
  );
}

/** Opens a fresh probe tracker in `unprobed` for `tuple` at generation 0. */
export function createCredentialProbe(tuple: ProbeTuple): CredentialProbeState {
  if (!isProbeTuple(tuple))
    throw new RangeError("probe tuple requires non-empty adapter, CLI version, image and config");
  return {
    tag: "unprobed",
    tuple: { ...tuple },
    probeGeneration: 0,
  };
}

/**
 * Turns a probe observation into its machine completion event. Missing evidence, timeouts and
 * inconclusive runs always become `result_failed`.
 */
export function probeOutcomeEvent(
  observation: ProbeObservation,
): Extract<CredentialProbeEvent, { readonly type: "result_isolated" | "result_readable" | "result_failed" }> {
  const { tuple, probeGeneration, outcome, evidenceRef } = observation;
  if (outcome === "isolated" && isText(evidenceRef))
    return { type: "result_isolated", tuple, probeGeneration, evidenceRef };
  if (outcome === "readable_compensated" && isText(evidenceRef)) {
    return { type: "result_readable", tuple, probeGeneration, evidenceRef };
  }
  return isText(evidenceRef)
    ? { type: "result_failed", tuple, probeGeneration, evidenceRef }
    : { type: "result_failed", tuple, probeGeneration };
}

type StateAt<T extends CredentialProbeState["tag"]> = Extract<CredentialProbeState, { readonly tag: T }>;
type EventFor<T extends CredentialProbeEvent["type"]> = Extract<CredentialProbeEvent, { readonly type: T }>;

const resetTuple = (
  state: CredentialProbeState,
  event: EventFor<"material_change">,
): Step<StateAt<"unprobed">, never> => ({
  state: {
    tag: "unprobed",
    tuple: { ...event.tuple },
    probeGeneration: state.probeGeneration,
  },
  effects: [],
});

const keepState = <S extends CredentialProbeState>(s: S): Step<S, never> => ({ state: s, effects: [] });

const build: Builders<CredentialProbeState, CredentialProbeEvent, never, CredentialProbeTransitionId> = {
  "unprobed.probe_started.probing": (s, e) => ({
    state: { tag: "probing", tuple: s.tuple, probeGeneration: e.probeGeneration ?? s.probeGeneration + 1 },
    effects: [],
  }),
  "unprobed.material_change.unprobed": resetTuple,
  "probing.result_isolated.isolated": (s, e) => ({
    state: { tag: "isolated", tuple: s.tuple, probeGeneration: s.probeGeneration, evidenceRef: e.evidenceRef },
    effects: [],
  }),
  "probing.result_readable.readable_compensated": (s, e) => ({
    state: {
      tag: "readable_compensated",
      tuple: s.tuple,
      probeGeneration: s.probeGeneration,
      evidenceRef: e.evidenceRef,
    },
    effects: [],
  }),
  "probing.result_failed.failed": (s, e) => ({
    state: isText(e.evidenceRef)
      ? { tag: "failed", tuple: s.tuple, probeGeneration: s.probeGeneration, evidenceRef: e.evidenceRef }
      : { tag: "failed", tuple: s.tuple, probeGeneration: s.probeGeneration },
    effects: [],
  }),
  "probing.material_change.unprobed": resetTuple,
  "isolated.result_isolated.isolated": keepState,
  "isolated.material_change.unprobed": resetTuple,
  "readable_compensated.result_readable.readable_compensated": keepState,
  "readable_compensated.material_change.unprobed": resetTuple,
  "failed.result_failed.failed": keepState,
  "failed.material_change.unprobed": resetTuple,
};

const stepTable = (
  tag: CredentialProbeState["tag"],
  type: CredentialProbeEvent["type"],
  guard: (g: CredentialProbeGuard) => boolean,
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

function isExactRepeat(state: CredentialProbeState, event: CredentialProbeEvent): boolean {
  if (!isCompletion(event) || event.probeGeneration !== state.probeGeneration) return false;
  if (state.tag === "isolated" && event.type === "result_isolated") return state.evidenceRef === event.evidenceRef;
  if (state.tag === "readable_compensated" && event.type === "result_readable")
    return state.evidenceRef === event.evidenceRef;
  if (state.tag === "failed" && event.type === "result_failed") {
    return (state.evidenceRef ?? undefined) === (isText(event.evidenceRef) ? event.evidenceRef : undefined);
  }
  return false;
}

export const credentialProbeTransition: Transition<
  CredentialProbeState,
  CredentialProbeEvent,
  never,
  CredentialProbeRejection
> = (state, event) => {
  if (
    !isRecord(state) ||
    !isProbeTuple(state.tuple) ||
    !isNonNegInt(state.probeGeneration) ||
    !isRecord(event) ||
    !isProbeTuple(event.tuple)
  ) {
    return err({ rejected: "invalid_transition", state, event });
  }
  if (isCompletion(event)) {
    if (!isPosInt(event.probeGeneration)) return err({ rejected: "invalid_transition", state, event });
    if (
      !sameProbeTuple(state.tuple, event.tuple) ||
      event.probeGeneration < state.probeGeneration ||
      (state.tag === "unprobed" && event.probeGeneration <= state.probeGeneration)
    ) {
      return err({ rejected: "late_completion", state, event });
    }
    if (event.probeGeneration > state.probeGeneration) return err({ rejected: "invalid_transition", state, event });
  }
  if (event.type === "probe_started") {
    const generation = event.probeGeneration ?? state.probeGeneration + 1;
    if (!sameProbeTuple(state.tuple, event.tuple) || !isPosInt(generation) || generation <= state.probeGeneration)
      return err({ rejected: "invalid_transition", state, event });
  }
  if (event.type === "material_change" && sameProbeTuple(state.tuple, event.tuple)) {
    return err({ rejected: "invalid_transition", state, event });
  }
  // Missing evidence on an isolated or readable report fails closed instead of recording an unsupported pass.
  const effectiveEvent: CredentialProbeEvent =
    (event.type === "result_isolated" || event.type === "result_readable") && !isText(event.evidenceRef)
      ? { type: "result_failed", tuple: event.tuple, probeGeneration: event.probeGeneration }
      : event;

  const hit = stepTable(state.tag, effectiveEvent.type, () => isExactRepeat(state, effectiveEvent));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok(fire(hit.id, state, effectiveEvent));
};
