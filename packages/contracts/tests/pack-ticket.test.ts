import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { parse } from "yaml";

const CONTRACTS = resolve(import.meta.dirname, "..");
const TICKET = resolve(CONTRACTS, "../packs/pack-ticket");

// Package-scoped tests use the same authoring gate as pack contributors.
test("the shipped ticket pack passes check-pack", () => {
  const result = spawnSync(process.execPath, [join(CONTRACTS, "scripts/cli.ts"), "check-pack", TICKET], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /^packs ok \(authoring, 3 files,/);
});

test("the ticket pack keeps its shipping and execution policies", () => {
  const entry: unknown = parse(readFileSync(join(TICKET, "work-types/ticket.yaml"), "utf8"));
  assert.ok(validateWorkTypePackEntry(entry));
  const { definition, stageBindings } = entry;
  const validator = stageBindings.find(({ stageId }) => stageId === "validate");
  const ship = stageBindings.find(({ stageId }) => stageId === "ship");
  assert.ok(validator && ship);

  const retries = Object.fromEntries(
    definition.edges
      .filter(({ cap }) => cap !== undefined)
      .map(({ edgeId, cap, onCap }) => [
        edgeId,
        [cap, onCap, definition.edges.find((edge) => edge.edgeId === onCap)?.to],
      ]),
  );
  const escalated = { variant: "terminate", outcomeId: "escalated" };
  const policies = [
    [
      "reserve merge for shipping and tracker updates for closure",
      Object.fromEntries(stageBindings.map(({ stageId, permittedEffectClasses }) => [stageId, permittedEffectClasses])),
      {
        intake: [],
        implement: ["git_push", "open_pr", "update_pr"],
        validate: [],
        ship: ["git_push", "open_pr", "update_pr", "merge"],
        close: ["tracker_update"],
      },
    ],
    [
      "keep validation independent and read-only",
      [validator.primaryRole, validator.tools, entry.workTypeTools],
      ["validator", [], []],
    ],
    [
      "require approval and hosted CI for shipping",
      [ship.gates, ship.hostedCiPolicy],
      [["ship_gate", "hosted_ci", "human_checkpoint"], "after_ship_approval"],
    ],
    [
      "bind delivery evidence and approval to shipping",
      [
        definition.requiredOutputs.find(({ outputId }) => outputId === "shipping_verification")?.stageId,
        definition.humanCheckpoints.find(({ checkpointId }) => checkpointId === "ship_approval")?.stageId,
      ],
      ["ship", "ship"],
    ],
    ["route merge through the ship gate", entry.mergePolicy, "ship_gate"],
    [
      "escalate when research or rework is exhausted",
      retries,
      {
        intake_research: [2, "intake_escalate", escalated],
        impl_research: [3, "impl_escalate", escalated],
        validate_fix: [3, "validate_escalate", escalated],
        ship_ci_failed: [3, "ship_escalate", escalated],
        ship_fix: [3, "ship_escalate", escalated],
      },
    ],
    [
      "bound routing, lineage, and runtime",
      [definition.limits.maxTransitions, definition.lineageRules.maximumDepth, entry.defaultBudget.maxDurationMs],
      [30, 3, 604_800_000],
    ],
    ["keep stages serial", new Set(stageBindings.map(({ parallelism }) => parallelism)), new Set(["single"])],
  ] as const;
  for (const [reason, actual, expected] of policies) assert.deepEqual(actual, expected, reason);
});
