// Feed each real traversal exit to the resolver and carry the selected stage and counters forward.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkRules, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { parseDocument } from "yaml";
import {
  type EdgeCounters,
  resolveRoutingOutcome,
  route,
  type SpawnIntent,
  type StageEvent,
  type StageState,
  spawnOnAsk,
  stageTransition,
  type TraversalSignals,
  validateWorkType,
} from "../src/index.ts";
import { assignmentId, itemId } from "./ids.ts";

interface Exit {
  exitFindings?: readonly string[];
  taskFailed?: boolean;
}

const packs = new URL("../../../packs/", import.meta.url);

export function ticket() {
  return flow("pack-ticket/work-types/ticket.yaml", "ticket");
}

export function incident() {
  return flow("pack-core/work-types/secret-incident.yaml", "secret_incident");
}

export function readPack(path: string) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(new URL(path, packs)));
  const doc = parseDocument(text, { stringKeys: true });
  assert.deepEqual([...doc.errors, ...doc.warnings], []);
  const entry: unknown = doc.toJS({ maxAliasCount: 0 });
  assert.ok(validateWorkTypePackEntry(entry), JSON.stringify(validateWorkTypePackEntry.errors));
  return entry;
}

function flow(path: string, typeId: string) {
  const entry = readPack(path);
  const { stageBindings } = entry;
  assert.deepEqual(checkRules(entry.definition), []);
  const result = validateWorkType(entry.definition);
  assert.ok(result.ok, JSON.stringify(result));
  const def = result.value;
  const { definition } = def;
  assert.equal(definition.typeId, typeId);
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

  function take(stageId: string, signals: TraversalSignals = { findings: [] }, exit: Exit = {}) {
    assert.equal(current, stageId);
    const stage = binding(stageId);
    if (typeId === "secret_incident") assert.deepEqual(stage.allowedDetourRoles, []);
    const traversal = { itemId: itemId("item-1"), stageId, traversalSeq: ++traversalSeq };
    const runtime = { runtimeDigest: "set-1", componentDigests: ["component-1"] };
    const resolving = step(
      { tag: "pending", traversal, fanOut: stage.parallelism === "fan_out", previousRuntimeDigest: null },
      { type: "stage_entered" },
    );
    const running = step(resolving, { type: "runtime_resolved", ...runtime });
    const gating = step(
      running,
      exit.taskFailed
        ? { type: "task_failed_after_retries", assignmentId: assignmentId("asg-1") }
        : { type: "all_tasks_done" },
    );
    const findings = exit.exitFindings ?? signals.findings.map((f) => f.findingId);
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
    ask(role: string, intent: SpawnIntent) {
      const asked = spawnOnAsk({
        def,
        stageId: current,
        counters,
        extensions: [],
        target: { variant: "task", role },
        intent,
      });
      assert.ok(asked.ok && asked.value.decision === "take");
      counters = asked.value.counters;
      return asked.value;
    },
    advance(stageId: string, next: string, signals?: TraversalSignals) {
      const taken = take(stageId, signals);
      assert.equal(taken.edge.to.variant, "stage");
      current = taken.edge.to.stageId;
      assert.equal(current, next);
      return taken;
    },
    finish(stageId: string, outcomeId: string, successful: boolean, signals?: TraversalSignals, exit?: Exit) {
      const taken = take(stageId, signals, exit);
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
