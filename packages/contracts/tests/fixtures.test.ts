// The family fixtures, black box: through the contracts CLI's `fixtures` check, and through the
// generated validators the package exports.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import * as contracts from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const FIXTURES = join(PACKAGE, "fixtures");

interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly what: string;
}

function fixtureFindings(root: string): { code: number | null; findings: Finding[] } {
  const r = spawnSync(process.execPath, [CLI, "check", "--only", "fixtures", "--root", root, "--json"], {
    encoding: "utf8",
  });
  const parsed: { findings: Finding[] } = JSON.parse(r.stdout);
  return { code: r.status, findings: parsed.findings };
}

/** A copy of this package's schemas and family fixtures, to change without touching the real tree. */
function withCopy(body: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "contracts-fixtures-"));
  try {
    cpSync(join(PACKAGE, "schemas"), join(dir, "schemas"), { recursive: true });
    for (const kind of ["valid", "invalid"]) {
      cpSync(join(FIXTURES, kind), join(dir, "fixtures", kind), { recursive: true });
    }
    body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Moves an invalid fixture into the valid set, without its rejectedBy, so the gate shows what rejects it. */
function claimValid(dir: string, family: string, name: string, file: string): void {
  const from = join(dir, "fixtures", "invalid", family, name, file);
  const { rejectedBy: _rejectedBy, ...rest } = JSON.parse(readFileSync(from, "utf8"));
  rmSync(from);
  writeFileSync(join(dir, "fixtures", "valid", family, name, file), JSON.stringify(rest));
}

// Why: the done-when of P03-T05: each negative fixture must be rejected by its own rule and by nothing
// else, or a rule that never fires (or one masked by a schema error) would pass unnoticed.
test("nx-missing-sensitive-source and nx-cross-project-ref each fail alone, on their own rule", () => {
  for (const [name, file, rule] of [
    ["Labels", "nx-missing-sensitive-source.json", "sensitive-sources"],
    ["Ref", "nx-cross-project-ref.json", "ref-in-project"],
  ] as const) {
    withCopy((dir) => {
      claimValid(dir, "common", name, file);
      const r = fixtureFindings(dir);
      assert.equal(r.code, 1, file);
      assert.deepEqual(
        r.findings.map((f) => [f.rule, f.file, f.what]),
        [["valid-rejected", `fixtures/valid/common/${name}/${file}`, `rejected by ${rule}`]],
      );
    });
  }
});

// Why: an invalid fixture proves nothing unless the gate fails when it is accepted, or rejected for a
// different reason; and a schema with no valid fixture has no proof that it accepts anything.
test("the gate fails an accepted invalid fixture, a rejection by the wrong check, and a schema with no valid fixture", () => {
  withCopy((dir) => {
    const invalid = join(dir, "fixtures", "invalid", "common");
    const labels = join(invalid, "Labels", "nx-missing-sensitive-source.json");
    const fixture = JSON.parse(readFileSync(labels, "utf8"));
    writeFileSync(labels, JSON.stringify({ ...fixture, value: { ...fixture.value, sSources: ["src-1"] } }));
    const ref = join(invalid, "Ref", "nx-cross-project-ref.json");
    writeFileSync(ref, JSON.stringify({ ...JSON.parse(readFileSync(ref, "utf8")), rejectedBy: "sensitive-sources" }));
    renameSync(join(dir, "fixtures", "valid", "common", "Fence"), join(dir, "fence-aside"));

    const r = fixtureFindings(dir);
    assert.equal(r.code, 1);
    assert.deepEqual(
      r.findings.map((f) => [f.rule, f.file]),
      [
        ["invalid-not-alone", "fixtures/invalid/common/Labels/nx-missing-sensitive-source.json"],
        ["invalid-not-alone", "fixtures/invalid/common/Ref/nx-cross-project-ref.json"],
        ["missing", "schemas/common/Fence.schema.yaml"],
      ],
    );
    assert.match(r.findings[0]?.what ?? "", /expected rejection by sensitive-sources alone, got none/);
    assert.match(r.findings[1]?.what ?? "", /expected rejection by sensitive-sources alone, got ref-in-project/);
  });
});

// Why: a fixture the gate cannot read, or one filed under a template or an unknown schema, must fail
// loudly rather than be skipped.
test("the gate rejects malformed fixtures and folders that name no schema", () => {
  withCopy((dir) => {
    const labels = join(dir, "fixtures", "valid", "common", "Labels");
    writeFileSync(join(labels, "broken.json"), "{");
    writeFileSync(join(labels, "claims.json"), JSON.stringify({ value: {}, rejectedBy: "schema" }));
    mkdirSync(join(dir, "fixtures", "valid", "common", "Content"));
    const r = fixtureFindings(dir);
    assert.deepEqual(
      r.findings.map((f) => [f.rule, f.file]),
      [
        ["unknown-schema", "fixtures/valid/common/Content"],
        ["malformed", "fixtures/valid/common/Labels/broken.json"],
        ["malformed", "fixtures/valid/common/Labels/claims.json"],
      ],
    );
  });
});

function isValidator(v: unknown): v is (data: unknown) => boolean {
  return typeof v === "function";
}

// Why: the gate compiles validators in-process; services run the committed standalone modules, which
// import src/formats.ts. Both must give the same schema verdict on every fixture, or the gate proves
// something the runtime does not do.
test("the generated validators give the gate's schema verdict on every family fixture", () => {
  const exported = new Map<string, unknown>(Object.entries(contracts));
  let count = 0;
  for (const kind of ["valid", "invalid"] as const) {
    for (const family of readdirSync(join(FIXTURES, kind))) {
      for (const name of readdirSync(join(FIXTURES, kind, family))) {
        const validate = exported.get(`validate${name}`);
        assert.ok(isValidator(validate), `validate${name} is exported`);
        for (const file of readdirSync(join(FIXTURES, kind, family, name))) {
          const { value, rejectedBy } = JSON.parse(readFileSync(join(FIXTURES, kind, family, name, file), "utf8"));
          assert.equal(validate(value), rejectedBy !== "schema", `${kind}/${family}/${name}/${file}`);
          count += 1;
        }
      }
    }
  }
  assert.ok(count >= 40, `only ${count} fixtures`);
});

// Why: Content is a template with no fixtures of its own; a field that instantiates it must accept a
// value typed with the hand-written Content<T> (so the TS generic and the YAML template agree) and
// reject a wrong argument or a cross-project reference inside it.
test("a Content<Instant> field accepts a typed Content value, by value or by reference, and rejects a bad one", () => {
  withCopy((dir) => {
    mkdirSync(join(dir, "schemas", "t"));
    writeFileSync(
      join(dir, "schemas", "t", "Note.schema.yaml"),
      [
        "$schema: https://json-schema.org/draft/2020-12/schema",
        "$id: urn:factory:t:Note:1",
        "type: object",
        "additionalProperties: false",
        "required: [projectId, at]",
        "properties:",
        '  projectId: { $ref: "urn:factory:common:ProjectId:1" }',
        '  at: { x-factory-generic: { of: Content, arg: "urn:factory:common:Instant:1" } }',
        "",
      ].join("\n"),
    );
    const labels = { untrusted: true, sensitive: false, uSources: ["prov-1"], sSources: [] };
    const inline: contracts.Content<contracts.Instant> = {
      value: { variant: "inline", data: "2026-12-22T10:00:00.000Z" },
      labels,
      provenanceRef: "prov-1",
      disclosureScopeRef: "ds-1",
    };
    const byRef: contracts.Content<contracts.Instant> = {
      ...inline,
      value: {
        variant: "ref",
        ref: {
          projectId: "proj-1" as contracts.ProjectId,
          kind: "artifact",
          id: "art-1",
          schemaId: "urn:factory:common:Instant:1",
          labels,
          provenanceRef: "prov-1",
        },
      },
      released: "rr-1",
    };
    const write = (kind: string, file: string, body: object): void => {
      mkdirSync(join(dir, "fixtures", kind, "t", "Note"), { recursive: true });
      writeFileSync(join(dir, "fixtures", kind, "t", "Note", file), JSON.stringify(body));
    };
    write("valid", "inline.json", { value: { projectId: "proj-1", at: inline } });
    write("valid", "by-ref.json", { projectId: "proj-1", value: { projectId: "proj-1", at: byRef } });
    write("invalid", "bad-arg.json", {
      rejectedBy: "schema",
      value: { projectId: "proj-1", at: { ...inline, value: { variant: "inline", data: "today" } } },
    });
    write("invalid", "cross-project.json", {
      rejectedBy: "ref-in-project",
      projectId: "proj-2",
      value: { projectId: "proj-2", at: byRef },
    });
    assert.deepEqual(fixtureFindings(dir), { code: 0, findings: [] });
  });
});
