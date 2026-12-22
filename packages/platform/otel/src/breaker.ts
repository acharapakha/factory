// The exporter state machine of one signal, driven by its generated table: it exports while the collector
// answers, drops records after `threshold` failures in a row, and after a backoff lets one batch through as
// a probe. A success restores exporting; a failed probe doubles the backoff, up to its ceiling.

import { err, ok, type Transition } from "@acharapakha/factory-contracts/kernel";
import { type TelemetryExportEventType, telemetryExportStep } from "./machines/telemetry_export.generated.ts";

export interface BreakerLimits {
  readonly threshold: number;
  readonly probeBaseMs: number;
  readonly probeMaxMs: number;
}

export type ExportState =
  | { readonly tag: "exporting"; readonly failures: number }
  | { readonly tag: "degraded_drop"; readonly backoffMs: number }
  | { readonly tag: "probing"; readonly backoffMs: number }
  | { readonly tag: "closed" };

export interface ExportEvent {
  readonly type: TelemetryExportEventType;
}

export type ExportEffect =
  | { readonly kind: "arm_probe"; readonly delayMs: number }
  | { readonly kind: "degraded" }
  | { readonly kind: "recovered" };

export const EXPORTING: ExportState = { tag: "exporting", failures: 0 };

export function exportTransition(limits: BreakerLimits): Transition<ExportState, ExportEvent, ExportEffect> {
  return (state, event) => {
    const failures = state.tag === "exporting" ? state.failures : 0;
    const hit = telemetryExportStep(state.tag, event.type, () => failures + 1 < limits.threshold);
    if (hit === null) return err({ rejected: "invalid_transition", state, event });
    switch (hit.id) {
      case "exporting.export_succeeded.exporting":
        return ok({ state: EXPORTING, effects: [] });
      case "exporting.export_failed.exporting":
        return ok({ state: { tag: "exporting", failures: failures + 1 }, effects: [] });
      case "exporting.export_failed.degraded_drop":
        return ok({
          state: { tag: "degraded_drop", backoffMs: limits.probeBaseMs },
          effects: [{ kind: "degraded" }, { kind: "arm_probe", delayMs: limits.probeBaseMs }],
        });
      case "degraded_drop.probe_due.probing":
        return ok({ state: { tag: "probing", backoffMs: backoffOf(state) }, effects: [] });
      case "probing.export_succeeded.exporting":
        return ok({ state: EXPORTING, effects: [{ kind: "recovered" }] });
      case "probing.export_failed.degraded_drop": {
        const backoffMs = Math.min(backoffOf(state) * 2, limits.probeMaxMs);
        return ok({ state: { tag: "degraded_drop", backoffMs }, effects: [{ kind: "arm_probe", delayMs: backoffMs }] });
      }
      case "exporting.shutdown.closed":
      case "degraded_drop.shutdown.closed":
      case "probing.shutdown.closed":
        return ok({ state: { tag: "closed" }, effects: [] });
    }
  };
}

function backoffOf(state: ExportState): number {
  return state.tag === "degraded_drop" || state.tag === "probing" ? state.backoffMs : 0;
}
