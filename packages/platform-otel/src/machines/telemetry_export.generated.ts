// generated from machines/telemetry_export.machine.json by `sim gen`; do not edit

export const TELEMETRY_EXPORT_STATES = [
  "exporting",
  "degraded_drop",
  "probing",
  "closed",
] as const;
export const TELEMETRY_EXPORT_FINAL = [
  "closed",
] as const;
export const TELEMETRY_EXPORT_EVENTS = [
  "export_succeeded",
  "export_failed",
  "probe_due",
  "shutdown",
] as const;
export const TELEMETRY_EXPORT_GUARDS = [
  "below_threshold",
] as const;

export type TelemetryExportTag = (typeof TELEMETRY_EXPORT_STATES)[number];
export type TelemetryExportEventType = (typeof TELEMETRY_EXPORT_EVENTS)[number];
export type TelemetryExportGuard = (typeof TELEMETRY_EXPORT_GUARDS)[number];
export type TelemetryExportTransitionId =
  | "exporting.export_succeeded.exporting"
  | "exporting.export_failed.exporting"
  | "exporting.export_failed.degraded_drop"
  | "degraded_drop.probe_due.probing"
  | "probing.export_succeeded.exporting"
  | "probing.export_failed.degraded_drop"
  | "exporting.shutdown.closed"
  | "degraded_drop.shutdown.closed"
  | "probing.shutdown.closed";

export const TELEMETRY_EXPORT_INITIAL = "exporting" satisfies TelemetryExportTag;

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
export function telemetryExportStep(
  tag: TelemetryExportTag,
  type: TelemetryExportEventType,
  guard: (g: TelemetryExportGuard) => boolean,
): { id: TelemetryExportTransitionId; to: TelemetryExportTag } | null {
  switch (tag) {
    case "exporting":
      if (type === "export_succeeded") {
        return { id: "exporting.export_succeeded.exporting", to: "exporting" };
      }
      if (type === "export_failed") {
        if (guard("below_threshold")) return { id: "exporting.export_failed.exporting", to: "exporting" };
        return { id: "exporting.export_failed.degraded_drop", to: "degraded_drop" };
      }
      if (type === "shutdown") {
        return { id: "exporting.shutdown.closed", to: "closed" };
      }
      return null;
    case "degraded_drop":
      if (type === "probe_due") {
        return { id: "degraded_drop.probe_due.probing", to: "probing" };
      }
      if (type === "shutdown") {
        return { id: "degraded_drop.shutdown.closed", to: "closed" };
      }
      return null;
    case "probing":
      if (type === "export_succeeded") {
        return { id: "probing.export_succeeded.exporting", to: "exporting" };
      }
      if (type === "export_failed") {
        return { id: "probing.export_failed.degraded_drop", to: "degraded_drop" };
      }
      if (type === "shutdown") {
        return { id: "probing.shutdown.closed", to: "closed" };
      }
      return null;
    default:
      return null;
  }
}
