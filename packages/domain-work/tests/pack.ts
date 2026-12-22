// Feed each real traversal exit to the resolver and carry the selected stage and counters forward.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkRules, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { type ApprovalStepScope, digest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import { parseDocument } from "yaml";
import {
  type EdgeCounters,
  type PlanRejection,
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
import { itemId } from "./ids.ts";

const packages = new URL("../../", import.meta.url);

export function ticket() {
  return flow("pack-ticket/work-types/ticket.yaml", "ticket");
}

export function incident() {
  return flow("pack-core/work-types/secret-incident.yaml", "secret_incident");
}

function flow(path: string, typeId: string) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(new URL(path, packages)));
  const doc = parseDocument(text, { stringKeys: true });
  assert.deepEqual([...doc.errors, ...doc.warnings], []);
  const entry: unknown = doc.toJS({ maxAliasCount: 0 });
  assert.ok(validateWorkTypePackEntry(entry), JSON.stringify(validateWorkTypePackEntry.errors));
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
    if (typeId === "secret_incident") {
      for (const effect of next.value.effects) {
        assert.ok(["select_stage_runtime", "record_fact", "request_gates"].includes(effect.kind), effect.kind);
      }
    }
    return next.value.state;
  }

  function take(stageId: string, signals: TraversalSignals = { findings: [] }, rejected?: PlanRejection) {
    assert.equal(current, stageId);
    const stage = binding(stageId);
    if (typeId === "secret_incident") assert.deepEqual(stage.allowedDetourRoles, []);
    const traversal = { itemId: itemId("item-1"), stageId, traversalSeq: ++traversalSeq };
    const runtime = { runtimeDigest: "set-1", componentDigests: ["component-1"] };
    let gating: StageState;
    if (rejected !== undefined) {
      gating = step(
        { tag: "planning", traversal, fanOut: true, ...runtime },
        { type: "plan_rejected", reason: rejected },
      );
    } else {
      const resolving = step(
        { tag: "pending", traversal, fanOut: stage.parallelism === "fan_out", previousRuntimeDigest: null },
        { type: "stage_entered" },
      );
      const selected = step(resolving, { type: "runtime_resolved", ...runtime });
      gating = step(selected, { type: "all_tasks_done" });
    }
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
    scope(
      ...[action, object, head]:
        | ["tombstone", string]
        | ["git_push" | "open_pr" | "update_pr" | "merge", string, string]
    ) {
      assert.ok(definition.permittedEffectClasses.includes(action), action);
      assert.ok(binding(current).permittedEffectClasses.includes(action), action);
      const step: Omit<ApprovalStepScope, "stepScopeDigest"> = {
        operationKey: head ?? "remediate",
        action,
        stepId: action,
        targetRef: { system: action === "tombstone" ? "ledger" : "git", object },
        ...(head === undefined ? {} : { artifactRevision: head }),
        audience: digest("owner"),
        evidenceDigest: digest("evidence"),
        finalRepresentationDigest: digest(action),
        maximumInvocations: 1,
        conditions: action === "merge" ? [{ variant: "ci_green", parameters: { head } }] : [],
      };
      return { ...step, stepScopeDigest: stepScopeDigest(step) };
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
    finish(
      stageId: string,
      outcomeId: string,
      successful: boolean,
      signals?: TraversalSignals,
      rejected?: PlanRejection,
    ) {
      const taken = take(stageId, signals, rejected);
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

// Other domains' machine files are data. Only the simulator's public CLI runs them.
const cli = fileURLToPath(new URL("../node_modules/.bin/statechart", import.meta.url));

export function simulate<T extends string>(machine: string, events: readonly string[], expected: T): T {
  const path = fileURLToPath(new URL(`${machine}.machine.json`, packages));
  const trace = execFileSync(cli, ["simulate", path, ...events, "--expect", expected], {
    encoding: "utf8",
  });
  const end = /^end: (\w+)/m.exec(trace)?.[1];
  assert.equal(end, expected);
  return end;
}
