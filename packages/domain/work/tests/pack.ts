// Feed each real traversal exit to the resolver and carry the selected stage and counters forward.
import assert from "node:assert/strict";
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
  assert.deepEqual([...doc.errors, ...doc.warnings], []);
  const entry: unknown = doc.toJS({ maxAliasCount: 0 });
  assert.ok(validateWorkTypePackEntry(entry), JSON.stringify(validateWorkTypePackEntry.errors));
  return entry;
}

export function incident() {
  const entry = readPack("pack-core/work-types/secret-incident.yaml");
  const { stageBindings } = entry;
  assert.deepEqual(checkRules(entry.definition), []);
  const result = validateWorkType(entry.definition);
  assert.ok(result.ok, JSON.stringify(result));
  const def = result.value;
  const { definition } = def;
  assert.equal(definition.typeId, "secret_incident");
  let current = definition.initialStage;
  let traversalSeq = 0;
  let counters: EdgeCounters = {};

  function binding(stageId: string) {
    const matches = stageBindings.filter((stage) => stage.stageId === stageId);
    assert.equal(matches.length, 1, stageId);
    const [stage] = matches;
    assert.ok(stage);
    return stage;
  }

  function step(state: StageState, event: StageEvent) {
    const next = stageTransition(state, event);
    assert.ok(next.ok, `rejected ${event.type} in ${state.tag}`);
    return next.value.state;
  }

  function take(stageId: string, signals: TraversalSignals = { findings: [] }) {
    assert.equal(current, stageId);
    const stage = binding(stageId);
    assert.deepEqual(stage.allowedDetourRoles, []);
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
    assert.equal(exited.tag, "exited");
    assert.deepEqual(exited.findings, findings);
    const { outcome, reason } = resolveRoutingOutcome(exited, signals);
    const decision = route({ def, stageId: exited.traversal.stageId, outcome, counters, extensions: [] });
    assert.ok(decision.ok && decision.value.decision === "take", JSON.stringify(decision));
    counters = decision.value.counters;
    return { ...decision.value, reason };
  }

  return {
    def,
    binding,
    permits(...actions: string[]) {
      for (const action of actions) {
        assert.ok(definition.permittedEffectClasses.includes(action), action);
        assert.ok(binding(current).permittedEffectClasses.includes(action), action);
      }
    },
    advance(stageId: string, next: string, signals?: TraversalSignals) {
      const taken = take(stageId, signals);
      assert.equal(taken.edge.to.variant, "stage");
      current = taken.edge.to.stageId;
      assert.equal(current, next);
      return taken;
    },
    finish(stageId: string, outcomeId: string, successful: boolean, signals?: TraversalSignals) {
      const taken = take(stageId, signals);
      assert.deepEqual(taken.edge.to, { variant: "terminate", outcomeId });
      assert.deepEqual(
        definition.terminationOutcomes.filter((o) => o.outcomeId === outcomeId),
        [{ outcomeId, successful }],
      );
      return taken;
    },
    checkpoint(stageId: string, checkpointId: string) {
      assert.equal(current, stageId);
      assert.ok(binding(stageId).gates.includes("human_checkpoint"));
      assert.ok(definition.humanCheckpoints.some((c) => c.stageId === stageId && c.checkpointId === checkpointId));
      assert.ok(
        definition.completionPredicates.some(
          (p) => p.variant === "checkpoint_passed" && p.checkpointId === checkpointId,
        ),
      );
    },
    output(stageId: string, outputId: string) {
      assert.equal(current, stageId);
      assert.ok(definition.requiredOutputs.some((o) => o.stageId === stageId && o.outputId === outputId));
      assert.ok(
        definition.completionPredicates.some((p) => p.variant === "output_committed" && p.outputId === outputId),
      );
    },
  };
}
