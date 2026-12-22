// The MCP tool catalogue: the tools check through the contracts CLI on broken copies of the package.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");
const TOOLS = join("mcp", "tools.yaml");
const CATALOGUE = join("documents", "mcp-catalogue.v1.json");

function isRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A copy of what the tools check reads, to break without touching the real tree. */
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), "contracts-tools-"));
  for (const part of [
    "package.json",
    "schemas",
    "settings",
    "generated",
    "events",
    "mcp",
    "http",
    "temporal",
    "documents",
  ]) {
    cpSync(join(PACKAGE, part), join(dir, part), { recursive: true });
  }
  return dir;
}

/** The rule and file of each finding of `check --only <check>` on `root`. */
function findings(root: string, check = "tools"): { readonly code: number | null; readonly found: readonly string[] } {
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

/** Runs `check --only tools` on a copy whose tools.yaml has `from` replaced by `to`. */
function withTools(from: string, to: string, edit?: (dir: string) => void): ReturnType<typeof findings> {
  const dir = copyOfPackage();
  try {
    edit?.(dir);
    const text = readFileSync(join(dir, TOOLS), "utf8");
    assert.ok(text.includes(from), `tools.yaml holds ${from}`);
    writeFileSync(join(dir, TOOLS), text.replace(from, to));
    return findings(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RECORD_EVIDENCE = "  - name: record_evidence\n";

// Why: only the evidence journal may run while the policy store is down; a second outage-safe tool, under
// another name or as a second record_evidence entry, would be admitted without a live policy check.
test("a second outage-safe tool fails the tools check", () => {
  const other = withTools("  - name: evidence_read\n", "  - name: evidence_read\n    outageSafe: true\n");
  assert.equal(other.code, 1);
  assert.deepEqual(other.found, ["tool-outage-safe mcp/tools.yaml"]);

  const entry = readFileSync(join(PACKAGE, TOOLS), "utf8").split(RECORD_EVIDENCE)[1]?.split("  - name:")[0];
  assert.ok(entry !== undefined);
  const twice = withTools(RECORD_EVIDENCE, `${RECORD_EVIDENCE}${entry}${RECORD_EVIDENCE}`);
  assert.equal(twice.code, 1);
  assert.deepEqual(twice.found, ["duplicate-tool mcp/tools.yaml"]);
});

// Why: a human tool in the run audience would reach every run's catalogue: a privileged one (force release)
// by its reserved audience, whatever it is called, any other by its actors.
test("a human tool in the run audience fails the tools check", () => {
  const privileged = withTools(
    "    requiredScope: lease.force_release\n    actors: [human]\n    audience: human\n",
    "    requiredScope: lease.force_release\n    actors: [run]\n    audience: run\n",
  );
  assert.equal(privileged.code, 1);
  assert.deepEqual(privileged.found, ["tool-privileged mcp/tools.yaml"]);

  const renamedForRun = withTools(
    "  - name: lease_force_release\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:LeaseForceReleaseInput:1\n    outputSchemaId: urn:factory:tools:LeaseStatus:1\n    owner: resources\n    requiredScope: lease.force_release\n    actors: [human]\n    audience: human\n",
    "  - name: force_release\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:LeaseForceReleaseInput:1\n    outputSchemaId: urn:factory:tools:LeaseStatus:1\n    owner: resources\n    requiredScope: lease.force_release\n    actors: [run]\n    audience: run\n",
  );
  assert.equal(renamedForRun.code, 1);
  assert.deepEqual(renamedForRun.found, ["tool-privileged mcp/tools.yaml"]);

  const human = withTools(
    "    requiredScope: channel.read\n    actors: [run]\n",
    "    requiredScope: channel.read\n    actors: [human]\n",
  );
  assert.equal(human.code, 1);
  assert.deepEqual(human.found, ["tool-audience mcp/tools.yaml"]);
});

// Why: the gateway validates each call against the tool's schemas; a served tool needs both to exist.
test("serving a tool whose shapes are not authored fails the tools check", () => {
  const r = withTools("  - name: knowledge_search\n    pending: true\n", "  - name: knowledge_search\n");
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["unknown-schema mcp/tools.yaml"]);
});

// Why: the host supplies project, labels, actor, fence and approvals; an input that accepts them lets the
// caller choose its own authority (check_in's draft CheckInReport refs carry projectId and labels).
test("serving a tool whose input holds an authority field fails the tools check", () => {
  const r = withTools("  - name: check_in\n    pending: true\n", "  - name: check_in\n");
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["input-authority mcp/tools.yaml"]);
});

// Why: callers reference stored project objects through InputRef so the host resolves projectId and labels
// itself; serving a tool whose input is InputRef must pass input-authority and the rest of the tools check.
test("serving a tool whose input is InputRef passes the tools check", () => {
  const r = withTools(
    "  - name: knowledge_search\n    pending: true\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
    "  - name: knowledge_search\n    version: 1.0.0\n    inputSchemaId: urn:factory:common:InputRef:1\n    outputSchemaId: urn:factory:evidence:EvidenceAcceptance:1\n",
  );
  assert.equal(r.code, 0);
  assert.deepEqual(r.found, []);
});

// Why: an input can admit an authority field without naming it: here through a map whose key pattern matches
// projectId and labels (a condition whose parameters take any name).
test("serving a tool whose input admits an authority field by pattern fails the tools check", () => {
  const condition = join("schemas", "security", "DeterministicCondition.schema.yaml");
  const r = withTools(
    "  - name: knowledge_search\n    pending: true\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
    "  - name: knowledge_search\n    version: 1.0.0\n    inputSchemaId: urn:factory:security:DeterministicCondition:1\n    outputSchemaId: urn:factory:tools:AssessmentOutcome:1\n",
    (dir) => {
      const text = readFileSync(join(dir, condition), "utf8");
      const open = text.replace(/key: "[^"]*"/, 'key: "^[\\\\s\\\\S]*$"');
      assert.notEqual(open, text, "the condition's parameters are a map");
      writeFileSync(join(dir, condition), open);
    },
  );
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["input-authority mcp/tools.yaml"]);
});

// Why: an array with no item schema admits objects of any members, so a closed union branch holding one
// still lets the caller send [{"actor":"owner"}].
test("serving a tool whose input holds an array without items fails the tools check", () => {
  const probe = join("schemas", "tools", "ItemlessProbe.schema.yaml");
  const r = withTools(
    "  - name: knowledge_search\n    pending: true\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
    "  - name: knowledge_search\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:ItemlessProbe:1\n    outputSchemaId: urn:factory:tools:AssessmentOutcome:1\n",
    (dir) =>
      writeFileSync(
        join(dir, probe),
        [
          "$schema: https://json-schema.org/draft/2020-12/schema",
          "$id: urn:factory:tools:ItemlessProbe:1",
          "title: ItemlessProbe",
          "description: A closed union whose branch holds an array without items.",
          "type: object",
          "discriminator: { propertyName: variant }",
          "oneOf:",
          "  - type: object",
          "    additionalProperties: false",
          "    required: [variant, values]",
          "    properties:",
          "      variant: { const: list }",
          "      values: { type: array }",
          "",
        ].join("\n"),
      ),
  );
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["input-authority mcp/tools.yaml"]);
});

// Why: pending must not hide a tool that could be served; once its shapes are clean it has to be served.
test("a pending tool whose shapes are servable fails the tools check", () => {
  const r = withTools(
    "    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
    "    inputSchemaId: urn:factory:common:Text:1\n    outputSchemaId: urn:factory:tools:AssessmentOutcome:1\n",
  );
  assert.equal(r.code, 1);
  assert.deepEqual(r.found, ["pending-resolved mcp/tools.yaml"]);
});

// Why: documents/ is generated; a hand edit, a forgotten regeneration or a stray file must fail freshness.
test("an edited or extra catalogue fails the freshness check", () => {
  const dir = copyOfPackage();
  try {
    writeFileSync(join(dir, CATALOGUE), `${readFileSync(join(dir, CATALOGUE), "utf8")} `);
    writeFileSync(join(dir, "documents", "mcp-catalogue.v2.json"), "{}\n");
    const r = findings(dir, "freshness");
    assert.equal(r.code, 1);
    assert.deepEqual(r.found, ["stale documents/mcp-catalogue.v1.json", "extra documents/mcp-catalogue.v2.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: the tool contract must not disappear silently, whether the catalogue is left behind or deleted too.
test("deleting tools.yaml fails the gate, with or without the generated catalogue", () => {
  const dir = copyOfPackage();
  try {
    rmSync(join(dir, TOOLS));
    assert.deepEqual(findings(dir).found, ["missing mcp/tools.yaml"]);
    assert.deepEqual(findings(dir, "freshness").found, [
      "stale documents/catalogue.json",
      "extra documents/mcp-catalogue.v1.json",
    ]);
    rmSync(join(dir, CATALOGUE));
    const r = findings(dir);
    assert.equal(r.code, 1);
    assert.deepEqual(r.found, ["missing mcp/tools.yaml"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
