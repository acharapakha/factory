import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import {
  validatePackManifest,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { parse } from "yaml";

const CONTRACTS = resolve(import.meta.dirname, "..");
const PACKAGES = resolve(CONTRACTS, "..");
const TICKET = join(PACKAGES, "pack-ticket");
const ENTRY = "work-types/ticket.yaml";

function checkPack(dir: string) {
  return spawnSync(process.execPath, [join(CONTRACTS, "scripts/cli.ts"), "check-pack", dir], {
    encoding: "utf8",
  });
}

function readEntry(dir: string) {
  const entry: unknown = parse(readFileSync(join(dir, ENTRY), "utf8"));
  assert.ok(validateWorkTypePackEntry(entry));
  return entry;
}

function copyPack(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "contracts-ticket-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["pack-core", "pack-ticket"]) {
    cpSync(join(PACKAGES, name), join(root, name), {
      recursive: true,
      filter: (path) => !path.endsWith("/.turbo"),
    });
  }
  return join(root, "pack-ticket");
}

function edge(entry: WorkTypePackEntry, id: string) {
  const result = entry.definition.edges.find(({ edgeId }) => edgeId === id);
  assert.ok(result, `missing edge ${id}`);
  return result;
}

function binding(entry: WorkTypePackEntry, id: string) {
  const result = entry.stageBindings.find(({ stageId }) => stageId === id);
  assert.ok(result, `missing binding ${id}`);
  return result;
}

function reject(result: ReturnType<typeof checkPack>, rule: string, path: string) {
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.ok(
    result.stdout
      .split("\n")
      .some((line) => line.startsWith(`packs ${rule} `) && line.includes(`pack-ticket/${path}:`)),
    result.stdout,
  );
}

// Package-scoped tests use the same authoring gate as pack contributors.
test("the shipped ticket pack passes check-pack", () => {
  const result = checkPack(TICKET);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /^packs ok \(authoring, 2 files,/);
});

test("refuse a work-type pack without its core pack", (t) => {
  const dir = copyPack(t);
  rmSync(join(dir, "../pack-core"), { recursive: true });
  reject(checkPack(dir), "pack-core-complete", "pack.yaml");
});

const entryDefects: readonly [rule: string, reason: string, mutate: (entry: WorkTypePackEntry) => void][] = [
  ["pack-no-floats", "reject a fractional policy value", (entry) => (entry.defaultBudget.maxDurationMs += 0.5)],
  ["ids-distinct", "prevent ambiguous routing IDs", (entry) => entry.definition.edges.push(edge(entry, "ship_fix"))],
  [
    "work-refs-resolve",
    "prevent rework from targeting a missing stage",
    (entry) => {
      edge(entry, "ship_fix").to = { variant: "stage", stageId: "missing" };
    },
  ],
  [
    "work-edges",
    "prevent a return to implementation without its retry cap",
    (entry) => {
      delete edge(entry, "ship_fix").cap;
    },
  ],
  [
    "work-graph",
    "keep delivery reachable within the transition limit",
    (entry) => {
      entry.definition.limits.maxTransitions = 1;
    },
  ],
  [
    "work-predicates-cover",
    "require shipping verification before completion",
    (entry) => {
      entry.definition.completionPredicates = entry.definition.completionPredicates.filter(
        (predicate) => predicate.variant !== "output_committed" || predicate.outputId !== "shipping_verification",
      );
    },
  ],
  [
    "work-path-guarded",
    "prevent closing via a route that skips shipping",
    (entry) => {
      edge(entry, "validate_fix").to = { variant: "stage", stageId: "close" };
    },
  ],
  ["pack-stage-bindings", "require a policy binding for every stage", (entry) => entry.stageBindings.pop()],
  [
    "pack-role-exists",
    "prevent a detour from dispatching an undefined role",
    (entry) => {
      edge(entry, "close_escalate").to = { variant: "task", role: "missing" };
    },
  ],
  ["pack-tools-exist", "reject unrecognized tools", (entry) => binding(entry, "ship").tools.push("missing")],
  [
    "pack-tool-permissions",
    "keep the independent validator read-only",
    (entry) => {
      binding(entry, "validate").permittedEffectClasses.push("git_push");
    },
  ],
  [
    "pack-detour-roles",
    "require a matching role for a research detour",
    (entry) => {
      binding(entry, "intake").allowedDetourRoles = [];
    },
  ],
  [
    "pack-merge-effects",
    "refuse merge without a ship gate",
    (entry) => {
      const ship = binding(entry, "ship");
      ship.gates = ship.gates.filter((gate) => gate !== "ship_gate");
    },
  ],
];

for (const [rule, reason, mutate] of entryDefects) {
  test(reason, (t) => {
    const dir = copyPack(t);
    const entry = readEntry(dir);
    mutate(entry);
    writeFileSync(join(dir, ENTRY), JSON.stringify(entry));
    reject(checkPack(dir), rule, ENTRY);
  });
}

test("reject executable content in the data pack", (t) => {
  const dir = copyPack(t);
  writeFileSync(join(dir, "extra.js"), "");
  reject(checkPack(dir), "pack-data-only", "extra.js");
});

test("reject YAML outside the manifest inventory", (t) => {
  const dir = copyPack(t);
  cpSync(join(dir, ENTRY), join(dir, "extra.yaml"));
  reject(checkPack(dir), "pack-unlisted-file", "extra.yaml");
});

const manifestDefects = [
  ["pack-id-matches-folder", "keep the pack ID bound to its directory", "packId"],
  ["pack-manifest-kind", "require a core compatibility declaration", "requiresCorePack"],
] as const;

for (const [rule, reason, field] of manifestDefects) {
  test(reason, (t) => {
    const dir = copyPack(t);
    const path = join(dir, "pack.yaml");
    const manifest: unknown = parse(readFileSync(path, "utf8"));
    assert.ok(validatePackManifest(manifest));
    if (field === "packId") manifest.packId = "other";
    else delete manifest.requiresCorePack;
    writeFileSync(path, JSON.stringify(manifest));
    reject(checkPack(dir), rule, "pack.yaml");
  });
}

// Removing both cap fields would preserve a valid generic graph, but change the ticket's rework policy.
test("ticket rework and research detours have bounded retries and escalate at the cap", () => {
  const entry = readEntry(TICKET);
  for (const [id, cap, onCap] of [
    ["intake_research", 2, "intake_escalate"],
    ["impl_research", 3, "impl_escalate"],
    ["validate_fix", 3, "validate_escalate"],
    ["ship_ci_failed", 3, "ship_escalate"],
    ["ship_fix", 3, "ship_escalate"],
  ] as const) {
    assert.equal(edge(entry, id).cap, cap, id);
    assert.equal(edge(entry, id).onCap, onCap, id);
    assert.deepEqual(edge(entry, onCap).to, { variant: "terminate", outcomeId: "escalated" });
  }
});

// A generic pack may name different evidence. Ticket closure always depends on shipping evidence and approval.
test("ticket shipping owns the evidence and checkpoint required for delivery", () => {
  const { definition } = readEntry(TICKET);
  assert.ok(
    definition.requiredOutputs.some(
      ({ outputId, stageId }) => outputId === "shipping_verification" && stageId === "ship",
    ),
  );
  assert.ok(
    definition.humanCheckpoints.some(
      ({ checkpointId, stageId }) => checkpointId === "ship_approval" && stageId === "ship",
    ),
  );
});
