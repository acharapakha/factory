// Temporal declarations, `./temporal`, `implementActivity` and `catalogue.json`:
// - the `temporal` check through the contracts CLI on broken copies of the package;
// - `./temporal` imports types only (workflow-safe);
// - `catalogue.json` lists every declaration with its published schema digests;
// - `implementActivity` and `registerActivities` reject invalid inputs and invalid results.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  ActivityContractError,
  implementActivity,
  registerActivities,
  validateAttemptRequest,
  validateFence,
  validateLogicalTurn,
  validateStepProbeRequest,
} from "../src/index.ts";
import {
  activities,
  activityNames,
  childNames,
  children,
  signalNames,
  signals,
  updateNames,
  updates,
} from "../src/temporal.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const CATALOGUE = join(PACKAGE, "documents", "catalogue.json");
const TEMPORAL_DOC = join(PACKAGE, "documents", "temporal.ts");
const TEMPORAL_ENTRY = join(PACKAGE, "src", "temporal.ts");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A copy of the package files the temporal and freshness checks read. */
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), "contracts-temporal-"));
  for (const part of ["package.json", "schemas", "settings", "generated", "events", "mcp", "temporal", "documents"]) {
    cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
  }
  return dir;
}

/** Runs `contracts check --only <check>` on `root` and returns exit code and `rule file` pairs. */
function findings(
  root: string,
  check = "temporal",
): { readonly code: number | null; readonly found: readonly string[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", check, "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: unknown = JSON.parse(r.stdout);
  assert.ok(isRecord(parsed) && Array.isArray(parsed.findings), r.stdout + r.stderr);
  return {
    code: r.status,
    found: parsed.findings.map((f: unknown) => (isRecord(f) ? `${String(f.rule)} ${String(f.file)}` : "")),
  };
}

/** Runs `check --only temporal` on a copy after editing one declaration file. */
function withDeclEdit(relPath: string, edit: (text: string) => string): ReturnType<typeof findings> {
  const dir = copyOfPackage();
  try {
    const file = join(dir, relPath);
    writeFileSync(file, edit(readFileSync(file, "utf8")));
    return findings(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

interface CatalogueSchema {
  readonly family: string;
  readonly name: string;
  readonly major: number;
  readonly digest: string;
}

interface CatalogueDeclaration {
  readonly id: string;
  readonly kind: "activity" | "child" | "signal" | "update";
  readonly input: string;
  readonly inputDigest: string;
  readonly output: readonly string[];
  readonly outputDigests: Readonly<Record<string, string>>;
}

interface Catalogue {
  readonly version: number;
  readonly schemas: Readonly<Record<string, CatalogueSchema>>;
  readonly declarations: readonly CatalogueDeclaration[];
  readonly rules: readonly string[];
}

// Why: C6 and preflight depend on catalogue.json carrying every Temporal declaration with its
// RFC 8785 schema digests; a missing declaration or mismatched digest would hide wire drift.
test("catalogue.json lists every declaration with its published schema digests", () => {
  const catalogue = JSON.parse(readFileSync(CATALOGUE, "utf8")) as Catalogue;
  assert.equal(catalogue.version, 1);
  assert.ok(catalogue.declarations.length >= 79);
  assert.ok(catalogue.rules.length > 0);

  const byKind = {
    activity: catalogue.declarations.filter((d) => d.kind === "activity").map((d) => d.id),
    child: catalogue.declarations.filter((d) => d.kind === "child").map((d) => d.id),
    signal: catalogue.declarations.filter((d) => d.kind === "signal").map((d) => d.id),
    update: catalogue.declarations.filter((d) => d.kind === "update").map((d) => d.id),
  };
  assert.deepEqual([...activityNames], byKind.activity);
  assert.deepEqual([...childNames], byKind.child);
  assert.deepEqual([...signalNames], byKind.signal);
  assert.deepEqual([...updateNames], byKind.update);

  const digestPattern = /^sha256:[0-9a-f]{64}$/;
  for (const decl of catalogue.declarations) {
    const inSchema = catalogue.schemas[decl.input];
    assert.ok(inSchema !== undefined, `missing input schema ${decl.input} for ${decl.id}`);
    assert.match(decl.inputDigest, digestPattern);
    assert.equal(decl.inputDigest, inSchema.digest);
    for (const outId of decl.output) {
      const outSchema = catalogue.schemas[outId];
      assert.ok(outSchema !== undefined, `missing output schema ${outId} for ${decl.id}`);
      const outDigest = decl.outputDigests[outId];
      assert.ok(outDigest !== undefined, `missing outputDigest for ${outId} in ${decl.id}`);
      assert.match(outDigest, digestPattern);
      assert.equal(outDigest, outSchema.digest);
    }
  }
});

// Why: workflow bundles import `./temporal`; any runtime import (validators, node:*, ajv, Temporal SDK)
// would break workflow determinism or bloat the workflow bundle allowlist.
test("./temporal imports types only and exports typed refs for every kind", () => {
  const entrySource = readFileSync(TEMPORAL_ENTRY, "utf8");
  const entryImports = entrySource.match(/^\s*import\b.*$/gm) ?? [];
  assert.deepEqual(entryImports, []);
  assert.match(entrySource, /export \* from "\.\.\/documents\/temporal\.ts";/);

  const docSource = readFileSync(TEMPORAL_DOC, "utf8");
  const docImports = (docSource.match(/^[ \t]*import\b.*$/gm) ?? []).map((l) => l.trim());
  assert.ok(docImports.length > 0, "documents/temporal.ts should have type imports");
  for (const line of docImports) {
    assert.match(line, /^import type \{ [^}]+ \} from "\.\.\/generated\/types\/[^"]+\.ts";$/, line);
  }
  assert.equal(activities["session.commitTurn.v1"].execution, "control");
  assert.equal(activities["session.runTurn.v1"].execution, "host");
  assert.equal(children["session.RunWorkflow.v1"].execution, "workflow");
  assert.equal(signals["session.runFenced.v1"].kind, "signal");
  assert.equal(updates["pipeline.ownerCommand.v1"].kind, "update");
});

// Why: only session.commitTurn.v1 holds the single-writer co_writes exception; a second checkpoint
// writer must be rejected by the declaration lint.
test("co_writes on any declaration other than session.commitTurn.v1 fails the temporal check", () => {
  const rel = "temporal/activities/session.reserveTurn.v1.yaml";
  const r = withDeclEdit(rel, (text) => `${text}co_writes:\n  tables:\n    - deliveries\n`);
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, [`co-writes-forbidden ${rel}`]);
});

// Why: declaration metadata must use closed identity, authority and ProblemCode vocabularies so
// typos never silently disable authority checks or error mapping.
test("unknown identity, authority, failure code or schema each fail the temporal check", () => {
  const rel = "temporal/activities/session.fenceAttempt.v1.yaml";

  const badIdentity = withDeclEdit(rel, (t) => t.replace("identity: none", "identity: inventedKey"));
  assert.equal(badIdentity.code, 1);
  assert.deepEqual(badIdentity.found, [`malformed ${rel}`]);

  const badAuthority = withDeclEdit(rel, (t) => t.replace("authority: workflowControl", "authority: rootAdmin"));
  assert.equal(badAuthority.code, 1);
  assert.deepEqual(badAuthority.found, [`malformed ${rel}`]);

  const badFailure = withDeclEdit(rel, (t) => t.replace("attempt_superseded", "not_a_problem_code"));
  assert.equal(badFailure.code, 1);
  assert.deepEqual(badFailure.found, [`unknown-failure ${rel}`]);

  const badSchema = withDeclEdit(rel, (t) => t.replace("urn:factory:common:Fence:1", "urn:factory:common:NoSuch:1"));
  assert.equal(badSchema.code, 1);
  assert.deepEqual(badSchema.found, [`unknown-schema ${rel}`]);
});

// Why: signals carry no execution or output and must name receivers; breaking any of those breaks C6.
test("kind-specific rules reject a signal with an output or an activity without execution", () => {
  const sig = "temporal/signals/session.runFenced.v1.yaml";
  const sigWithOut = withDeclEdit(sig, (t) => `${t}output: urn:factory:common:Fence:1\n`);
  assert.equal(sigWithOut.code, 1);
  assert.deepEqual(sigWithOut.found, [`output-kind ${sig}`]);

  const act = "temporal/activities/session.fenceAttempt.v1.yaml";
  const actNoExec = withDeclEdit(act, (t) => t.replace("execution: control\n", ""));
  assert.equal(actNoExec.code, 1);
  assert.deepEqual(actNoExec.found, [`execution-kind ${act}`]);
});

// Why: generated Temporal outputs must stay fresh; hand-editing temporal.ts or catalogue.json or
// deleting temporal/ must fail the gate.
test("edited temporal outputs fail freshness and deleting temporal/ fails the temporal check", () => {
  const dir = copyOfPackage();
  try {
    writeFileSync(
      join(dir, "documents", "catalogue.json"),
      `${readFileSync(join(dir, "documents", "catalogue.json"), "utf8")} `,
    );
    const stale = findings(dir, "freshness");
    assert.equal(stale.code, 1);
    assert.deepEqual(stale.found, ["stale documents/catalogue.json"]);

    rmSync(join(dir, "temporal"), { recursive: true, force: true });
    const missing = findings(dir, "temporal");
    assert.equal(missing.code, 1);
    assert.deepEqual(missing.found, ["missing temporal"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: implementActivity is the runtime boundary around every activity; valid input and result must
// pass through, while invalid input must fail as non-retryable invalid_request before fn runs, and
// an invalid result must fail as non-retryable contract_violation.
test("implementActivity accepts valid I/O and rejects invalid input and invalid result", async () => {
  const rawInput: unknown = {
    variant: "new_attempt",
    projectId: "proj-1",
    runId: "run-1",
    attemptId: "att-2",
  };
  assert.ok(validateAttemptRequest(rawInput));

  let called = 0;
  const wrapped = implementActivity(activities["session.fenceAttempt.v1"], async (input) => {
    called += 1;
    const rawFence: unknown = {
      runId: input.runId,
      attemptId: input.variant === "new_attempt" ? input.attemptId : "att-0",
      generation: 3,
    };
    assert.ok(validateFence(rawFence));
    return rawFence;
  });

  const out = await wrapped.run(rawInput);
  assert.deepEqual(out, { runId: "run-1", attemptId: "att-2", generation: 3 });
  assert.equal(called, 1);

  // Invalid input (missing required variant + extra field): must reject before invoking fn.
  const invokeRaw: (input: unknown) => Promise<unknown> = wrapped.run as (input: unknown) => Promise<unknown>;
  await assert.rejects(
    () => invokeRaw({ runId: "run-1", extra: true }),
    (err: unknown) => {
      assert.ok(err instanceof ActivityContractError);
      assert.equal(err.code, "invalid_request");
      assert.equal(err.nonRetryable, true);
      assert.equal(err.activity, "session.fenceAttempt.v1");
      assert.ok(err.details.length > 0);
      return true;
    },
  );
  assert.equal(called, 1, "handler must not run when input is invalid");

  // Invalid result returned by handler: must reject as contract_violation.
  const badResult = implementActivity("session.fenceAttempt.v1", (async () => ({
    runId: "run-1",
    attemptId: "att-2",
    generation: -5,
  })) as unknown as Parameters<typeof implementActivity<"session.fenceAttempt.v1">>[1]);
  await assert.rejects(
    () => badResult.run(rawInput),
    (err: unknown) => {
      assert.ok(err instanceof ActivityContractError);
      assert.equal(err.code, "contract_violation");
      assert.equal(err.nonRetryable, true);
      assert.equal(err.activity, "session.fenceAttempt.v1");
      assert.ok(err.details.length > 0);
      return true;
    },
  );
});

// Why: effect.probe.v1 returns a union of two schemas (ProbeResult | ProbeFailure); the wrapper
// must accept either valid member and reject anything that matches neither.
test("implementActivity supports multi-schema union outputs such as effect.probe.v1", async () => {
  const rawProbeInput: unknown = {
    operationId: "op-1",
    stepId: "s-1",
    scope: { projectId: "proj-1", itemId: "item-1" },
    from: "observed",
  };
  assert.ok(validateStepProbeRequest(rawProbeInput));

  const presentProbe = implementActivity("effect.probe.v1", async () => ({
    variant: "absent" as const,
    authoritative: true,
    observedAt: "2026-12-22T10:05:00.000Z",
    evidenceRef: "ev-3",
  }));
  const failureProbe = implementActivity("effect.probe.v1", async () => ({
    code: "probe_timeout",
    retryable: true,
    observationRef: "obs-1",
  }));
  const brokenProbe = implementActivity("effect.probe.v1", (async () => ({
    variant: "unknown",
  })) as unknown as Parameters<typeof implementActivity<"effect.probe.v1">>[1]);

  const present = await presentProbe.run(rawProbeInput);
  assert.ok("variant" in present && present.variant === "absent");
  const failure = await failureProbe.run(rawProbeInput);
  assert.ok("code" in failure && failure.code === "probe_timeout");
  await assert.rejects(
    () => brokenProbe.run(rawProbeInput),
    (err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation",
  );
});

// Why: registerActivities builds the activities object keyed by declared name so a worker registers
// only wrapped activities and refuses duplicate registrations.
test("registerActivities builds a keyed activities object and rejects duplicates", async () => {
  const a1 = implementActivity("session.fenceAttempt.v1", async (input) => {
    const raw: unknown = {
      runId: input.runId,
      attemptId: input.variant === "new_attempt" ? input.attemptId : "att-0",
      generation: 1,
    };
    assert.ok(validateFence(raw));
    return raw;
  });
  const a2 = implementActivity("session.reserveTurn.v1", async (input) => {
    const raw: unknown = {
      projectId: input.projectId,
      assignmentId: input.assignmentId,
      logicalTurnSeq: 1,
    };
    assert.ok(validateLogicalTurn(raw));
    return raw;
  });

  const registered = registerActivities([a1, a2]);
  assert.deepEqual(Object.keys(registered).sort(), ["session.fenceAttempt.v1", "session.reserveTurn.v1"]);
  const rawInput: unknown = {
    variant: "new_attempt",
    projectId: "proj-1",
    runId: "run-1",
    attemptId: "att-1",
  };
  assert.ok(validateAttemptRequest(rawInput));
  const fence = await registered["session.fenceAttempt.v1"](rawInput);
  assert.equal(fence.generation, 1);

  assert.throws(() => registerActivities([a1, a1]), /duplicate activity registration/);
});
