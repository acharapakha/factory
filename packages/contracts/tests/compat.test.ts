// Black-box tests for `contracts baseline` and `contracts compat` through the contracts CLI.
// Covers fail-closed oasdiff handling, baseline generation, purely added contracts, draft freedom,
// directional fixtures, semantic-change detection, lifecycle transitions and historical_only checks.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");

interface CliFinding {
  readonly check: string;
  readonly rule: string;
  readonly file: string;
  readonly what: string;
  readonly fix: string;
}

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function compatJson(args: readonly string[]): {
  readonly code: number | null;
  readonly findings: readonly CliFinding[];
} {
  const r = run(["compat", ...args, "--json"]);
  assert.equal(r.err, "", `unexpected stderr: ${r.err}`);
  const parsed: { findings: CliFinding[] } = JSON.parse(r.out);
  return { code: r.code, findings: parsed.findings };
}

/**
 * Writes an executable stub oasdiff script in `dir` that records every invocation to `logFile`
 * and exits with `exitCode` (printing `stdout` when non-zero).
 */
function writeOasdiffStub(dir: string, logFile: string, exitCode = 0, stdout = ""): string {
  const script = join(dir, "oasdiff-stub.mjs");
  const body = `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");
if (${exitCode} !== 0) {
  process.stdout.write(${JSON.stringify(stdout)});
  process.exit(${exitCode});
}
`;
  writeFileSync(script, body);
  chmodSync(script, 0o755);
  return script;
}

/** Builds a minimal self-contained contracts tree suitable for `baseline` and `compat`. */
function withMiniPackage(body: (dir: string, stub: string, logFile: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-compat-"));
  const logFile = join(dir, "oasdiff.log");
  const stub = writeOasdiffStub(dir, logFile, 0);
  try {
    mkdirSync(join(dir, "schemas", "demo"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Item"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Status"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "DraftNote"), { recursive: true });
    mkdirSync(join(dir, "temporal", "activities"), { recursive: true });
    mkdirSync(join(dir, "documents"), { recursive: true });
    mkdirSync(join(dir, "machines"), { recursive: true });

    cpSync(
      join(PACKAGE, "machines", "contract_lifecycle.machine.json"),
      join(dir, "machines", "contract_lifecycle.machine.json"),
    );

    writeFileSync(
      join(dir, "schemas", "demo", "Status.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Status:1
title: Status
description: Closed status enum.
type: string
enum: [open, closed]
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "Item.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Item:1
title: Item
description: A published demo shape.
type: object
additionalProperties: false
required: [id, status]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
  note: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(
      join(dir, "schemas", "demo", "DraftNote.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DraftNote:1
$comment: "lifecycle: draft. Free to change until published."
title: DraftNote
description: A draft demo shape.
type: object
additionalProperties: false
required: [text]
properties:
  text: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(join(dir, "fixtures", "valid", "demo", "Status", "open.json"), JSON.stringify({ value: "open" }));
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Item", "base.json"),
      JSON.stringify({ value: { id: "item-1", status: "open", note: "hello" } }),
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DraftNote", "base.json"),
      JSON.stringify({ value: { text: "draft" } }),
    );
    writeFileSync(
      join(dir, "temporal", "activities", "demo.getItem.v1.yaml"),
      `id: demo.getItem.v1
kind: activity
execution: control
owner: demo
callers: [demo.Worker]
input: urn:factory:demo:Item:1
output: urn:factory:demo:Status:1
identity: none
authority: none
evidence: []
failures: []
lifecycle: published
version: 1.0.0
semantics: "open means active; closed means finished"
`,
    );

    const minimalOas = (title: string) =>
      JSON.stringify({
        openapi: "3.1.0",
        info: { title, version: "1.0.0" },
        paths: {},
        components: { schemas: {} },
      });
    writeFileSync(join(dir, "documents", "openapi.public.v1.json"), minimalOas("Public"));
    writeFileSync(join(dir, "documents", "openapi.instance.v1.json"), minimalOas("Instance"));

    const baseRes = run(["baseline", "--root", dir]);
    assert.equal(baseRes.code, 0, `baseline failed: ${baseRes.out}\n${baseRes.err}`);

    body(dir, stub, logFile);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Why: a missing oasdiff binary must never silently pass; local runs without oasdiff must fail closed.
test("compat reports unavailable and exits 1 when oasdiff cannot run", () => {
  const r = compatJson(["--oasdiff", "/nonexistent/oasdiff-binary"]);
  assert.equal(r.code, 1);
  assert.ok(r.findings.some((f) => f.check === "compat" && f.rule === "unavailable"));
});

// Why: on the real package with committed baselines, compat passes with a stub oasdiff and invokes
// oasdiff with --fail-on WARN and --severity-levels on all three OpenAPI documents.
test("compat passes on the real package and invokes oasdiff on public, instance and synthetic compat docs", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-real-stub-"));
  try {
    const logFile = join(dir, "oasdiff.log");
    const stub = writeOasdiffStub(dir, logFile, 0);
    const r = compatJson(["--oasdiff", stub]);
    assert.equal(r.code, 0, `unexpected findings: ${JSON.stringify(r.findings, null, 2)}`);
    assert.deepEqual(r.findings, []);

    const calls = readFileSync(logFile, "utf8")
      .trim()
      .split("\n")
      .map((line): string[] => JSON.parse(line));
    assert.equal(calls.length, 3);
    for (const argv of calls) {
      assert.equal(argv[0], "breaking");
      assert.ok(argv.includes("--fail-on"));
      assert.ok(argv.includes("WARN"));
      assert.ok(argv.includes("--severity-levels"));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: several open PRs add new contracts; a purely added schema + fixture must pass compat
// without regenerating baselines by hand.
test("a purely added schema and fixture passes compat without touching published baselines", () => {
  withMiniPackage((dir, stub) => {
    writeFileSync(
      join(dir, "schemas", "demo", "Added.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Added:1
title: Added
description: Purely added shape.
type: object
additionalProperties: false
required: [code]
properties:
  code: { type: string, minLength: 1 }
`,
    );
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Added"), { recursive: true });
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Added", "one.json"),
      JSON.stringify({ value: { code: "ok" } }),
    );

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 0, JSON.stringify(r.findings));
    assert.deepEqual(r.findings, []);
  });
});

// Why: draft schemas are free to evolve before publication; compat must not block changes to them.
test("changing a draft schema does not fail compat", () => {
  withMiniPackage((dir, stub) => {
    writeFileSync(
      join(dir, "schemas", "demo", "DraftNote.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:DraftNote:1
$comment: "lifecycle: draft. Free to change until published."
title: DraftNote
description: Changed draft shape.
type: object
additionalProperties: false
required: [body]
properties:
  body: { type: string, maxLength: 50 }
`,
    );
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "DraftNote", "base.json"),
      JSON.stringify({ value: { body: "draft" } }),
    );

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 0, JSON.stringify(r.findings));
    assert.deepEqual(r.findings, []);
  });
});

// Why: removing a published property breaks consumers whose stored payloads carry it.
test("compat rejects a removed field via directional fixtures", () => {
  withMiniPackage((dir, stub) => {
    writeFileSync(
      join(dir, "schemas", "demo", "Item.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Item:1
title: Item
description: Removed optional note field.
type: object
additionalProperties: false
required: [id, status]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
`,
    );

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "directional-old-to-new"));
  });
});

// Why: adding a required input field breaks existing callers that do not send it.
test("compat rejects a new required property via directional fixtures", () => {
  withMiniPackage((dir, stub) => {
    writeFileSync(
      join(dir, "schemas", "demo", "Item.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Item:1
title: Item
description: Added required owner field.
type: object
additionalProperties: false
required: [id, status, owner]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
  note: { type: string, maxLength: 100 }
  owner: { type: string, minLength: 1 }
`,
    );

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "directional-old-to-new"));
  });
});

// Why: adding a member to a closed output enum breaks older consumers that validate the response.
test("compat rejects a new closed enum member via directional fixtures", () => {
  withMiniPackage((dir, stub) => {
    writeFileSync(
      join(dir, "schemas", "demo", "Status.schema.yaml"),
      `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:Status:1
title: Status
description: Closed status enum with an added member.
type: string
enum: [open, closed, paused]
`,
    );
    writeFileSync(join(dir, "fixtures", "valid", "demo", "Status", "paused.json"), JSON.stringify({ value: "paused" }));

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "directional-new-to-old"));
  });
});

// Why: a semantic change with unchanged structure cannot be detected structurally; changing a
// published declaration's semantics text without a major bump must fail compat.
test("compat rejects a semantics text change without a major bump", () => {
  withMiniPackage((dir, stub) => {
    const declPath = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    const text = readFileSync(declPath, "utf8");
    writeFileSync(declPath, text.replace("closed means finished", "closed means cancelled"));

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "semantics-changed"));
  });
});

// Why: a published declaration cannot move backwards to draft; lifecycle transitions must follow
// the contract_lifecycle state machine.
test("compat rejects an invalid lifecycle transition such as published to draft", () => {
  withMiniPackage((dir, stub) => {
    const declPath = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    const text = readFileSync(declPath, "utf8");
    writeFileSync(declPath, text.replace("lifecycle: published", "lifecycle: draft"));

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "invalid-lifecycle-transition"));
  });
});

// Why: a historical_only major must retain its baseline fixtures so historical readers remain tested.
test("compat rejects a historical_only major that has no baseline fixtures", () => {
  withMiniPackage((dir, stub) => {
    const declPath = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
    const text = readFileSync(declPath, "utf8");
    writeFileSync(declPath, text.replace("lifecycle: published", "lifecycle: historical_only"));
    writeFileSync(join(dir, "published", "demo", "v1", "fixtures.json"), JSON.stringify({}));

    const r = compatJson(["--root", dir, "--oasdiff", stub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "missing-historical-fixtures"));
  });
});

// Why: oasdiff breaking output must surface as a compat breaking finding and fail the gate.
test("compat surfaces oasdiff breaking findings", () => {
  withMiniPackage((dir) => {
    const logFile = join(dir, "oasdiff-fail.log");
    const failingStub = writeOasdiffStub(dir, logFile, 1, "error at /schemas/demo/Item/v1: removed property");

    const r = compatJson(["--root", dir, "--oasdiff", failingStub]);
    assert.equal(r.code, 1);
    assert.ok(r.findings.some((f) => f.rule === "breaking"));
  });
});

// Why: regenerating baselines must never alter the frozen bootstrap v1 baseline.
test("baseline leaves published/bootstrap/v1 untouched", () => {
  withMiniPackage((dir) => {
    mkdirSync(join(dir, "published", "bootstrap", "v1"), { recursive: true });
    const sentinel = join(dir, "published", "bootstrap", "v1", "sentinel.json");
    writeFileSync(sentinel, '{"keep":true}\n');

    const res = run(["baseline", "--root", dir]);
    assert.equal(res.code, 0, res.err);
    assert.ok(existsSync(sentinel));
    assert.equal(readFileSync(sentinel, "utf8"), '{"keep":true}\n');
  });
});
