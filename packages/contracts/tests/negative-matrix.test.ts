// Black-box tests for the negative fixture matrix: one table of compat negative cases and one
// table of package-gate negative cases, each verified alone and in the actual combined gate.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { verifyStepScopeDigest } from "../src/digest.ts";
import { checkStagedAdoption, validateApprovalStepScope, validateStagedRequest } from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const OASDIFF_BIN = process.env.OASDIFF_BIN;
const SKIP_REAL_OASDIFF = OASDIFF_BIN || process.env.CI ? false : "OASDIFF_BIN environment variable is not set";

interface CliFinding {
  readonly check: string;
  readonly rule: string;
  readonly file: string;
}

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function git(dir: string, args: readonly string[]): void {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
}

function makePassStub(dir: string): string {
  const script = join(dir, "oasdiff-ok.mjs");
  writeFileSync(
    script,
    "#!/usr/bin/env node\nif (process.argv[2] === '--version') console.log('oasdiff version 1.46.0');\n",
  );
  chmodSync(script, 0o755);
  return script;
}

/** Builds a minimal git-tracked contracts package with baseline committed at HEAD. */
function withCompatBase(body: (dir: string, stub: string) => void): void {
  const outer = mkdtempSync(join(tmpdir(), "contracts-nx-compat-"));
  const dir = join(outer, "pkg");
  const stub = makePassStub(outer);
  try {
    mkdirSync(join(dir, "schemas", "demo"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Item"), { recursive: true });
    mkdirSync(join(dir, "fixtures", "valid", "demo", "Status"), { recursive: true });
    mkdirSync(join(dir, "temporal", "activities"), { recursive: true });
    mkdirSync(join(dir, "documents"), { recursive: true });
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
description: Demo item.
type: object
additionalProperties: false
required: [id, status]
properties:
  id: { type: string, pattern: "^[a-z0-9-]+$" }
  status: { $ref: "urn:factory:demo:Status:1" }
  note: { type: string, maxLength: 100 }
`,
    );
    writeFileSync(join(dir, "fixtures", "valid", "demo", "Status", "open.json"), JSON.stringify({ value: "open" }));
    writeFileSync(
      join(dir, "fixtures", "valid", "demo", "Item", "base.json"),
      JSON.stringify({ value: { id: "item-1", status: "open", note: "hello" } }),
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
    const emptyOas = (title: string) =>
      JSON.stringify({ openapi: "3.1.0", info: { title, version: "1.0.0" }, paths: {}, components: { schemas: {} } });
    writeFileSync(join(dir, "documents", "openapi.public.v1.json"), emptyOas("Public"));
    writeFileSync(join(dir, "documents", "openapi.instance.v1.json"), emptyOas("Instance"));

    git(dir, ["init"]);
    git(dir, ["config", "user.email", "test@example.com"]);
    git(dir, ["config", "user.name", "Test"]);
    git(dir, ["config", "commit.gpgsign", "false"]);
    const base = run(["baseline", "--root", dir]);
    assert.equal(base.code, 0, base.err);
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "--no-verify", "-m", "base"]);

    body(dir, stub);
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
}

const COMPAT_CASES: readonly {
  readonly name: string;
  readonly rule: string;
  readonly oasdiffBreaks: boolean;
  readonly mutate: (dir: string) => void;
}[] = [
  {
    name: "nx-removed-field",
    rule: "directional-old-to-new",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Item.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace(/ {2}note:.*\n/, ""));
    },
  },
  {
    name: "nx-new-required-input",
    rule: "directional-old-to-new",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Item.schema.yaml");
      writeFileSync(
        p,
        readFileSync(p, "utf8")
          .replace("required: [id, status]", "required: [id, status, owner]")
          .concat("  owner: { type: string, minLength: 1 }\n"),
      );
    },
  },
  {
    name: "nx-changed-enum-meaning",
    rule: "semantics-changed",
    oasdiffBreaks: false,
    mutate: (dir) => {
      const p = join(dir, "temporal", "activities", "demo.getItem.v1.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("closed means finished", "closed means cancelled"));
    },
  },
  {
    name: "nx-new-output-enum-member",
    rule: "directional-new-to-old",
    oasdiffBreaks: true,
    mutate: (dir) => {
      const p = join(dir, "schemas", "demo", "Status.schema.yaml");
      writeFileSync(p, readFileSync(p, "utf8").replace("[open, closed]", "[open, closed, paused]"));
      writeFileSync(
        join(dir, "fixtures", "valid", "demo", "Status", "paused.json"),
        JSON.stringify({ value: "paused" }),
      );
    },
  },
];

// Why: every compat negative case must fail compat against the committed git baseline.
for (const c of COMPAT_CASES) {
  test(`compat matrix: ${c.name} fails with ${c.rule}`, () => {
    withCompatBase((dir, stub) => {
      c.mutate(dir);
      const r = run(["compat", "--root", dir, "--base", "HEAD", "--oasdiff", stub, "--json"]);
      assert.equal(r.code, 1, `expected ${c.name} to fail, got ${r.out} ${r.err}`);
      const parsed: { findings: CliFinding[] } = JSON.parse(r.out);
      assert.ok(
        parsed.findings.some((f) => f.rule === c.rule),
        `expected ${c.rule} in ${JSON.stringify(parsed.findings)}`,
      );
    });
  });

  if (c.oasdiffBreaks) {
    test(`compat matrix (real oasdiff): ${c.name} fails with breaking`, { skip: SKIP_REAL_OASDIFF }, () => {
      assert.ok(OASDIFF_BIN);
      withCompatBase((dir) => {
        c.mutate(dir);
        const r = run(["compat", "--root", dir, "--base", "HEAD", "--oasdiff", OASDIFF_BIN, "--json"]);
        assert.equal(r.code, 1, `expected ${c.name} to fail with real oasdiff, got ${r.out} ${r.err}`);
        const parsed: { findings: CliFinding[] } = JSON.parse(r.out);
        assert.ok(
          parsed.findings.some((f) => f.rule === "breaking"),
          `expected breaking in ${JSON.stringify(parsed.findings)}`,
        );
      });
    });
  }
}

const GATE_CASES: readonly {
  readonly name: string;
  readonly check: string;
  readonly rule: string;
  readonly mutate: (dir: string) => void;
}[] = [
  {
    name: "nx-stale-sdk",
    check: "freshness",
    rule: "stale",
    mutate: (dir) => {
      const p = join(dir, "documents", "sdk.ts");
      writeFileSync(p, `${readFileSync(p, "utf8")}\n// stale edit\n`);
    },
  },
  {
    name: "nx-second-checkpoint-writer",
    check: "temporal",
    rule: "co-writes-forbidden",
    mutate: (dir) => {
      cpSync(
        join(PACKAGE, "fixtures", "negative", "temporal", "nx-second-checkpoint-writer.yaml"),
        join(dir, "temporal", "activities", "demo.secondWriter.v1.yaml"),
      );
    },
  },
  {
    name: "nx-arbitrary-string-dispatch",
    check: "profile",
    rule: "closed-objects",
    mutate: (dir) => {
      mkdirSync(join(dir, "schemas", "demo"), { recursive: true });
      writeFileSync(
        join(dir, "schemas", "demo", "OpenDispatch.schema.yaml"),
        `$schema: https://json-schema.org/draft/2020-12/schema
$id: urn:factory:demo:OpenDispatch:1
title: OpenDispatch
description: Open object missing additionalProperties false.
type: object
properties:
  target: { type: string, minLength: 1 }
`,
      );
    },
  },
];

// Why: every gate negative case must fail both its targeted check alone and the full combined gate.
for (const c of GATE_CASES) {
  test(`gate matrix: ${c.name} fails ${c.check} alone and in the combined gate`, () => {
    const dir = mkdtempSync(join(tmpdir(), `contracts-${c.name}-`));
    try {
      cpSync(PACKAGE, dir, { recursive: true, filter: (src) => !src.includes("node_modules") });
      c.mutate(dir);

      const alone = run(["check", "--root", dir, "--only", c.check, "--json"]);
      assert.equal(alone.code, 1, `expected ${c.name} to fail --only ${c.check}`);
      const aloneF: { findings: CliFinding[] } = JSON.parse(alone.out);
      assert.ok(
        aloneF.findings.some((f) => f.check === c.check && f.rule === c.rule),
        `expected ${c.check}/${c.rule} in ${JSON.stringify(aloneF.findings)}`,
      );

      const combined = run(["check", "--root", dir, "--json"]);
      assert.equal(combined.code, 1, `expected ${c.name} to fail combined check`);
      const combinedF: { findings: CliFinding[] } = JSON.parse(combined.out);
      assert.ok(
        combinedF.findings.some((f) => f.check === c.check && f.rule === c.rule),
        `expected ${c.check}/${c.rule} in combined ${JSON.stringify(combinedF.findings)}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

// Why: family invalid fixtures, staged-adoption and step-scope negative fixtures must all exist and bite.
test("all family, staged-adoption and step-scope negative matrix fixtures exist and bite", () => {
  for (const rel of [
    "fixtures/invalid/common/Ref/nx-cross-project-ref.json",
    "fixtures/invalid/common/Labels/nx-missing-sensitive-source.json",
    "fixtures/invalid/messaging/TurnCommit/nx-run-scoped-turn.json",
    "fixtures/invalid/messaging/StagedRequest/nx-stale-fence.json",
    "fixtures/invalid/security/ReleaseReceipt/nx-unbound-release-receipt.json",
    "fixtures/invalid/security/AuthState/nx-replayed-step-approval.json",
  ]) {
    assert.ok(existsSync(join(PACKAGE, rel)), `missing ${rel}`);
  }
  const fx = run(["check", "--only", "fixtures", "--json"]);
  assert.equal(fx.code, 0, fx.out);

  const adoption: { stored: unknown; adopted: unknown; rejectedBy: string } = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures", "negative", "messaging", "nx-changed-staged-digest.json"), "utf8"),
  );
  assert.ok(validateStagedRequest(adoption.stored));
  assert.ok(validateStagedRequest(adoption.adopted));
  assert.deepEqual(
    checkStagedAdoption(adoption.stored, adoption.adopted).map((v) => v.rule),
    [adoption.rejectedBy],
  );

  const stepScope: { value: unknown } = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures", "negative", "step-scope", "nx-step-scope-digest-mismatch.json"), "utf8"),
  );
  assert.ok(validateApprovalStepScope(stepScope.value));
  assert.equal(verifyStepScopeDigest(stepScope.value), false);
});
