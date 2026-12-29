// Black-box tests for the negative fixture matrix: one table of compat negative cases and one
// table of package-gate negative cases, each verified by its named check.

import { describe, expect, it } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runChecks } from "../scripts/checks.ts";
import { documentsFreshness, writeDocuments } from "../scripts/documents.ts";
import { HTTP_DOCUMENTS } from "../scripts/http.ts";
import { verifyStepScopeDigest } from "../src/digest.ts";
import { checkStagedAdoption, validateApprovalStepScope, validateStagedRequest } from "../src/index.ts";
import { COMPAT_CASES, run, withCompatBase } from "./negative-fixture.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const GATE_CASES: readonly {
  readonly name: string;
  readonly check: string;
  readonly inputs: readonly string[];
  readonly rule: string;
  readonly mutate: (dir: string) => void;
}[] = [
  {
    name: "nx-stale-sdk",
    check: "freshness",
    inputs: ["schemas", "settings", "http"],
    rule: "stale",
    mutate: (dir) => {
      const p = join(dir, "documents", "sdk.ts");
      writeFileSync(p, `${readFileSync(p, "utf8")}\n// stale edit\n`);
    },
  },
  {
    name: "nx-second-checkpoint-writer",
    check: "temporal",
    inputs: ["schemas", "settings", "temporal"],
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
    inputs: [],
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

describe("negative matrix", () => {
  // Why: every compat negative case must fail compat against the committed git baseline.
  for (const c of COMPAT_CASES) {
    it(`compat matrix: ${c.name} fails with ${c.rule}`, () => {
      withCompatBase((dir, stub) => {
        c.mutate(dir);
        const r = run(["compat", "--root", dir, "--base", "HEAD", "--oasdiff", stub, "--json"]);
        expect(r.code, `expected ${c.name} to fail, got ${r.out} ${r.err}`).toBe(1);
        if (!r.findings.some((f) => f.rule === c.rule))
          expect.unreachable(`expected ${c.rule} in ${JSON.stringify(r.findings)}`);
      });
    });
  }

  // The CLI tests cover combined success and failure. Exercise each named
  // check here so an unrelated failure cannot satisfy a matrix case.
  for (const c of GATE_CASES) {
    it(`gate matrix: ${c.name} fails ${c.check} with ${c.rule}`, async () => {
      const dir = mkdtempSync(join(tmpdir(), `contracts-${c.name}-`));
      try {
        for (const part of c.inputs) {
          if (part === "temporal") cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
          else symlinkSync(join(PACKAGE, part), join(dir, part), "dir");
        }
        const raw = (text: string) => text;
        const documents = c.check === "freshness" ? HTTP_DOCUMENTS.build(dir) : undefined;
        const sources = documents ? [{ source: HTTP_DOCUMENTS.source, build: () => documents }] : [];
        if (documents) writeDocuments(dir, sources, raw);
        c.mutate(dir);
        const findings =
          c.check === "freshness" ? documentsFreshness(dir, sources, raw) : await runChecks(dir, c.check);
        expect(findings.map(({ check, rule }) => [check, rule])).toStrictEqual([[c.check, c.rule]]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  // Why: family invalid fixtures, staged-adoption and step-scope negative fixtures must all exist and bite.
  it("all family, staged-adoption and step-scope negative matrix fixtures exist and bite", async () => {
    for (const rel of [
      "fixtures/invalid/common/Ref/nx-cross-project-ref.json",
      "fixtures/invalid/common/Labels/nx-missing-sensitive-source.json",
      "fixtures/invalid/messaging/TurnCommit/nx-run-scoped-turn.json",
      "fixtures/invalid/messaging/StagedRequest/nx-stale-fence.json",
      "fixtures/invalid/security/ReleaseReceipt/nx-unbound-release-receipt.json",
      "fixtures/invalid/security/AuthState/nx-replayed-step-approval.json",
    ]) {
      if (!existsSync(join(PACKAGE, rel))) expect.unreachable(`missing ${rel}`);
    }
    expect(await runChecks(PACKAGE, "fixtures")).toStrictEqual([]);

    const adoption: { stored: unknown; adopted: unknown; rejectedBy: string } = JSON.parse(
      readFileSync(join(PACKAGE, "fixtures", "negative", "messaging", "nx-changed-staged-digest.json"), "utf8"),
    );
    if (!validateStagedRequest(adoption.stored)) expect.unreachable();
    if (!validateStagedRequest(adoption.adopted)) expect.unreachable();
    expect<unknown>(checkStagedAdoption(adoption.stored, adoption.adopted).map((v) => v.rule)).toStrictEqual([
      adoption.rejectedBy,
    ]);

    const stepScope: { value: unknown } = JSON.parse(
      readFileSync(join(PACKAGE, "fixtures", "negative", "step-scope", "nx-step-scope-digest-mismatch.json"), "utf8"),
    );
    if (!validateApprovalStepScope(stepScope.value)) expect.unreachable();
    expect(verifyStepScopeDigest(stepScope.value)).toBe(false);
  }, 15_000);
});
