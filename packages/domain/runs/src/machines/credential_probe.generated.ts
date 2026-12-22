// generated from machines/credential_probe.machine.json by `sim gen`; do not edit

export const CREDENTIAL_PROBE_STATES = [
  "unprobed",
  "probing",
  "isolated",
  "readable_compensated",
  "failed",
] as const;
export const CREDENTIAL_PROBE_FINAL = [] as const;
export const CREDENTIAL_PROBE_EVENTS = [
  "probe_started",
  "result_isolated",
  "result_readable",
  "result_failed",
  "material_change",
] as const;
export const CREDENTIAL_PROBE_GUARDS = [
  "exact_repeat",
] as const;

export type CredentialProbeTag = (typeof CREDENTIAL_PROBE_STATES)[number];
export type CredentialProbeEventType = (typeof CREDENTIAL_PROBE_EVENTS)[number];
export type CredentialProbeGuard = (typeof CREDENTIAL_PROBE_GUARDS)[number];
export type CredentialProbeTransitionId =
  | "unprobed.probe_started.probing"
  | "unprobed.material_change.unprobed"
  | "probing.result_isolated.isolated"
  | "probing.result_readable.readable_compensated"
  | "probing.result_failed.failed"
  | "probing.material_change.unprobed"
  | "isolated.result_isolated.isolated"
  | "isolated.material_change.unprobed"
  | "readable_compensated.result_readable.readable_compensated"
  | "readable_compensated.material_change.unprobed"
  | "failed.result_failed.failed"
  | "failed.material_change.unprobed";

export const CREDENTIAL_PROBE_INITIAL = "unprobed" satisfies CredentialProbeTag;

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
export function credentialProbeStep(
  tag: CredentialProbeTag,
  type: CredentialProbeEventType,
  guard: (g: CredentialProbeGuard) => boolean,
): { id: CredentialProbeTransitionId; to: CredentialProbeTag } | null {
  switch (tag) {
    case "unprobed":
      if (type === "probe_started") {
        return { id: "unprobed.probe_started.probing", to: "probing" };
      }
      if (type === "material_change") {
        return { id: "unprobed.material_change.unprobed", to: "unprobed" };
      }
      return null;
    case "probing":
      if (type === "result_isolated") {
        return { id: "probing.result_isolated.isolated", to: "isolated" };
      }
      if (type === "result_readable") {
        return { id: "probing.result_readable.readable_compensated", to: "readable_compensated" };
      }
      if (type === "result_failed") {
        return { id: "probing.result_failed.failed", to: "failed" };
      }
      if (type === "material_change") {
        return { id: "probing.material_change.unprobed", to: "unprobed" };
      }
      return null;
    case "isolated":
      if (type === "result_isolated") {
        if (guard("exact_repeat")) return { id: "isolated.result_isolated.isolated", to: "isolated" };
        return null;
      }
      if (type === "material_change") {
        return { id: "isolated.material_change.unprobed", to: "unprobed" };
      }
      return null;
    case "readable_compensated":
      if (type === "result_readable") {
        if (guard("exact_repeat")) return { id: "readable_compensated.result_readable.readable_compensated", to: "readable_compensated" };
        return null;
      }
      if (type === "material_change") {
        return { id: "readable_compensated.material_change.unprobed", to: "unprobed" };
      }
      return null;
    case "failed":
      if (type === "result_failed") {
        if (guard("exact_repeat")) return { id: "failed.result_failed.failed", to: "failed" };
        return null;
      }
      if (type === "material_change") {
        return { id: "failed.material_change.unprobed", to: "unprobed" };
      }
      return null;
    default:
      return null;
  }
}
