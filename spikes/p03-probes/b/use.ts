import type { EffectStep } from "./generated/effects/EffectStep.ts";
import type { StepId } from "./generated/kernel/ids.ts";

const id = "s1" as StepId;
export const ok: EffectStep = { stepId: id, at: "2026-12-22T10:00:00.000Z", result: { variant: "stop", reason: "r" } };
export const okNull: EffectStep = { stepId: id, at: "x", note: null, result: { variant: "continue" } };
export function narrow(s: EffectStep): string {
  return s.result.variant === "stop" ? s.result.reason : "continue";
}
