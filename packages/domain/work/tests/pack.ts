// Feed each real traversal exit to the resolver and carry the selected stage and counters forward.
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { checkRules, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { parseDocument } from "yaml";
import {
  type EdgeCounters,
  resolveRoutingOutcome,
  route,
  type StageEvent,
  type StageState,
  stageTransition,
  type TraversalSignals,
  validateWorkType,
} from "../src/index.ts";
import { itemId } from "./ids.ts";

const packs = new URL("../../../packs/", import.meta.url);

export function readPack(path: string) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(new URL(path, packs)));
  const doc = parseDocument(text, { stringKeys: true });
  expect([...doc.errors, ...doc.warnings]).toStrictEqual([]);
  const entry: unknown = doc.toJS({ maxAliasCount: 0 });
  if (!validateWorkTypePackEntry(entry)) expect.unreachable(JSON.stringify(validateWorkTypePackEntry.errors));
  return entry;
}

export function incident() {
  const entry = readPack("pack-core/work-types/secret-incident.yaml");
  const { stageBindings } = entry;
  expect(checkRules(entry.definition)).toStrictEqual([]);
  const result = validateWorkType(entry.definition);
  if (!result.ok) expect.unreachable(JSON.stringify(result));
  const def = result.value;
  const { definition } = def;
  if (definition.typeId !== "secret_incident") expect.unreachable();
  let current = definition.initialStage;
  let traversalSeq = 0;
  let counters: EdgeCounters = {};

  function binding(stageId: string) {
    const matches = stageBindings.filter((stage) => stage.stageId === stageId);
    expect(matches.length, stageId).toBe(1);
    const [stage] = matches;
    if (!stage) expect.unreachable();
    return stage;
  }

  function step(state: StageState, event: StageEvent) {
    const next = stageTransition(state, event);
    if (!next.ok) expect.unreachable(`rejected ${event.type} in ${state.tag}`);
    return next.value.state;
  }

  function take(stageId: string, signals: TraversalSignals = { findings: [] }) {
    if (current !== stageId) expect.unreachable();
    const stage = binding(stageId);
    expect(stage.allowedDetourRoles).toStrictEqual([]);
    const traversal = { itemId: itemId("item-1"), stageId, traversalSeq: ++traversalSeq };
    const runtime = { runtimeDigest: "set-1", componentDigests: ["component-1"] };
    const resolving = step(
      { tag: "pending", traversal, fanOut: stage.parallelism === "fan_out", previousRuntimeDigest: null },
      { type: "stage_entered" },
    );
    const running = step(resolving, { type: "runtime_resolved", ...runtime });
    const gating = step(running, { type: "all_tasks_done" });
    const findings = signals.findings.map((f) => f.findingId);
    const exited = step(gating, { type: "all_gates_resolved", findings });
    if (exited.tag !== "exited") expect.unreachable();
    expect(exited.findings).toStrictEqual(findings);
    const { outcome, reason } = resolveRoutingOutcome(exited, signals);
    const decision = route({ def, stageId: exited.traversal.stageId, outcome, counters, extensions: [] });
    if (!(decision.ok && decision.value.decision === "take")) expect.unreachable(JSON.stringify(decision));
    counters = decision.value.counters;
    return { ...decision.value, reason };
  }

  return {
    def,
    binding,
    permits(...actions: string[]) {
      for (const action of actions) {
        if (!definition.permittedEffectClasses.includes(action)) expect.unreachable(action);
        if (!binding(current).permittedEffectClasses.includes(action)) expect.unreachable(action);
      }
    },
    advance(stageId: string, next: string, signals?: TraversalSignals) {
      const taken = take(stageId, signals);
      if (taken.edge.to.variant !== "stage") expect.unreachable();
      current = taken.edge.to.stageId;
      if (current !== next) expect.unreachable();
      return taken;
    },
    finish(stageId: string, outcomeId: string, successful: boolean, signals?: TraversalSignals) {
      const taken = take(stageId, signals);
      expect(taken.edge.to).toStrictEqual({ variant: "terminate", outcomeId });
      expect(definition.terminationOutcomes.filter((o) => o.outcomeId === outcomeId)).toStrictEqual([
        { outcomeId, successful },
      ]);
      return taken;
    },
    checkpoint(stageId: string, checkpointId: string) {
      if (current !== stageId) expect.unreachable();
      if (!binding(stageId).gates.includes("human_checkpoint")) expect.unreachable();
      if (!definition.humanCheckpoints.some((c) => c.stageId === stageId && c.checkpointId === checkpointId))
        expect.unreachable();
      if (
        !definition.completionPredicates.some(
          (p) => p.variant === "checkpoint_passed" && p.checkpointId === checkpointId,
        )
      )
        expect.unreachable();
    },
    output(stageId: string, outputId: string) {
      if (current !== stageId) expect.unreachable();
      if (!definition.requiredOutputs.some((o) => o.stageId === stageId && o.outputId === outputId))
        expect.unreachable();
      if (!definition.completionPredicates.some((p) => p.variant === "output_committed" && p.outputId === outputId))
        expect.unreachable();
    },
  };
}
