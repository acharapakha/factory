// The MCP tool catalogue: the tools check on modified catalogues.

import { describe, expect, it } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkRules, validateToolInput } from "@acharapakha/factory-contracts";
import catalogue from "../documents/mcp-catalogue.v1.json" with { type: "json" };
import ask from "../fixtures/invalid/tools/PipelineAskInput/nx-human-deadline.json" with { type: "json" };
import send from "../fixtures/invalid/tools/PipelineSendInput/nx-mismatched-body.json" with { type: "json" };
import { toolsCheck } from "../scripts/tools.ts";
import { copyInputs, documentFindings, inputs } from "./document-fixture.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const TOOLS = join("mcp", "tools.yaml");
const CATALOGUE = join("documents", "mcp-catalogue.v1.json");

/** The rule and file of each finding of `check --only <check>` on `root`. */
function findings(root: string, edited = false): { readonly code: number | null; readonly found: readonly string[] } {
  const findings = toolsCheck(root, edited ? undefined : inputs);
  return { code: findings.length ? 1 : 0, found: findings.map((f) => `${f.rule} ${f.file}`) };
}

/** Runs `check --only tools` on a copy whose tools.yaml has `from` replaced by `to`. */
function withTools(from: string, to: string, edit?: (dir: string) => void): ReturnType<typeof findings> {
  const dir = copyInputs("mcp", { editSchemas: !!edit });
  try {
    edit?.(dir);
    const text = readFileSync(join(dir, TOOLS), "utf8");
    if (!text.includes(from)) expect.unreachable(`tools.yaml holds ${from}`);
    writeFileSync(join(dir, TOOLS), text.replace(from, to));
    return findings(dir, !!edit);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RECORD_EVIDENCE = "  - name: record_evidence\n";

describe("mcp catalogue", () => {
  // Why: the summary also costs a reference lookup, so it counts toward the check-in limit.
  it("check-in counts the summary toward the reference limit", () => {
    const evidenceRefs = Array.from({ length: 32 }, (_, i) => ({ kind: "artifact", id: `evidence-${i}` }));
    const report = { schemaVersion: 1, triggerId: "trigger-1", evidenceRefs };
    const summaryRef = { kind: "artifact", id: "summary-1" };
    if (validateToolInput("check_in", report).ok !== true) expect.unreachable();
    if (validateToolInput("check_in", { ...report, summaryRef, evidenceRefs: evidenceRefs.slice(1) }).ok !== true)
      expect.unreachable();
    if (validateToolInput("check_in", { ...report, summaryRef }).ok !== false) expect.unreachable();
    expect(checkRules([{ ...report, summaryRef }]).map((v) => v.rule)).toStrictEqual(["check-in-reference-limit"]);
  });

  // Why: callers can check nested inputs without supplying a root schema ID.
  it("send and ask rules recognize nested inputs", () => {
    expect(checkRules([send.value, ask.value]).map((v) => [v.path, v.rule])).toStrictEqual([
      ["/0", send.rejectedBy],
      ["/1", ask.rejectedBy],
    ]);
  });

  // Why: discovery must include every supported run tool while leaving unfinished tools out and
  // preserving the published lease and resource tools.
  it("the catalogue publishes the run tools and the existing lease and resource tools", () => {
    const runTools = [
      "check_in",
      "checkpoint",
      "delegate",
      "evidence_read",
      "get_work_context",
      "own_tool",
      "pipeline_ask",
      "pipeline_read",
      "pipeline_send",
      "propose_deploy",
      "propose_git_push",
      "propose_open_pr",
      "record_evidence",
      "request_approval",
      "request_human_step",
      "usage_get",
    ];
    expect(
      catalogue.tools
        .filter((tool) => tool.audience === "run")
        .map((tool) => tool.name)
        .sort(),
    ).toStrictEqual(
      [...runTools, "lease_acquire", "lease_list", "lease_queue_position", "lease_release", "lease_renew"].sort(),
    );
    expect(
      catalogue.tools
        .filter((tool) => tool.audience !== "run")
        .map((tool) => tool.name)
        .sort(),
    ).toStrictEqual(["lease_force_release", "resource_register", "resource_retire"]);
    expect(catalogue.tools.filter((tool) => tool.outageSafe).map((tool) => tool.name)).toStrictEqual([
      "record_evidence",
    ]);
  });

  // Why: admission can fail before dispatch, and resolving a caller's reference can reject its digest.
  it("run tools advertise admission, reference and operation failures in order", () => {
    const admission = ["invalid_request", "access_denied", "attempt_superseded"];
    const policy = ["quarantined", "POLICY_STORE_UNAVAILABLE"];
    const read = [...admission, ...policy];
    const refs = [...admission, "stale_revision", ...policy];
    const write = [...refs, "IDEMPOTENCY_CONFLICT"];
    const tools = new Map(catalogue.tools.map((tool) => [tool.name, tool]));
    for (const [name, failures] of [
      ["checkpoint", read],
      ["delegate", [...read, "IDEMPOTENCY_CONFLICT"]],
      ["pipeline_send", [...write, "unroutable"]],
      ["pipeline_ask", [...write, "unroutable"]],
      ["pipeline_read", [...refs, "cursor_expired"]],
      ["check_in", write],
      ["get_work_context", read],
      ["own_tool", read],
      ["evidence_read", [...refs, "cursor_expired"]],
      ["record_evidence", refs],
      ["usage_get", read],
      ["request_approval", read],
      ["request_human_step", write],
      ["propose_git_push", write],
      ["propose_open_pr", write],
      ["propose_deploy", write],
    ] as const) {
      expect<unknown>(tools.get(name)?.failures, name).toStrictEqual(failures);
    }
  });

  // Why: only the evidence journal may run while the policy store is down; a second outage-safe tool, under
  // another name or as a second record_evidence entry, would be admitted without a live policy check.
  it("a second outage-safe tool fails the tools check", () => {
    const other = withTools("  - name: evidence_read\n", "  - name: evidence_read\n    outageSafe: true\n");
    if (other.code !== 1) expect.unreachable();
    expect(other.found).toStrictEqual(["tool-outage-safe mcp/tools.yaml"]);

    const entry = readFileSync(join(PACKAGE, TOOLS), "utf8").split(RECORD_EVIDENCE)[1]?.split("  - name:")[0];
    if (!(entry !== undefined)) expect.unreachable();
    const twice = withTools(RECORD_EVIDENCE, `${RECORD_EVIDENCE}${entry}${RECORD_EVIDENCE}`);
    if (twice.code !== 1) expect.unreachable();
    expect(twice.found).toStrictEqual(["duplicate-tool mcp/tools.yaml"]);
  });

  // Why: a human tool in the run audience would reach every run's catalogue: a privileged one (force release)
  // by its reserved audience, whatever it is called, any other by its actors.
  it("a human tool in the run audience fails the tools check", () => {
    const privileged = withTools(
      "    requiredScope: lease.force_release\n    actors: [human]\n    audience: human\n",
      "    requiredScope: lease.force_release\n    actors: [run]\n    audience: run\n",
    );
    if (privileged.code !== 1) expect.unreachable();
    expect(privileged.found).toStrictEqual(["tool-privileged mcp/tools.yaml"]);

    const renamedForRun = withTools(
      "  - name: lease_force_release\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:LeaseForceReleaseInput:1\n    outputSchemaId: urn:factory:tools:LeaseStatus:1\n    owner: resources\n    requiredScope: lease.force_release\n    actors: [human]\n    audience: human\n",
      "  - name: force_release\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:LeaseForceReleaseInput:1\n    outputSchemaId: urn:factory:tools:LeaseStatus:1\n    owner: resources\n    requiredScope: lease.force_release\n    actors: [run]\n    audience: run\n",
    );
    if (renamedForRun.code !== 1) expect.unreachable();
    expect(renamedForRun.found).toStrictEqual(["tool-privileged mcp/tools.yaml"]);

    const human = withTools(
      "    requiredScope: channel.read\n    actors: [run]\n",
      "    requiredScope: channel.read\n    actors: [human]\n",
    );
    if (human.code !== 1) expect.unreachable();
    expect(human.found).toStrictEqual(["tool-audience mcp/tools.yaml"]);
  });

  // Why: the gateway validates each call against the tool's schemas; a served tool needs both to exist.
  it("serving a tool whose shapes are not authored fails the tools check", () => {
    const r = withTools("  - name: knowledge_search\n    pending: true\n", "  - name: knowledge_search\n");
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual(["unknown-schema mcp/tools.yaml"]);
  });

  // Why: the host supplies project and labels. Accidentally exposing the stored report schema as the
  // check-in input would let the caller supply both through its references.
  it("serving a tool whose input holds an authority field fails the tools check", () => {
    const r = withTools(
      "    inputSchemaId: urn:factory:tools:CheckInInput:1\n",
      "    inputSchemaId: urn:factory:tools:CheckInReport:1\n",
    );
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual(["input-authority mcp/tools.yaml"]);
  });

  // Why: Renaming a tool must never extend the command payload exemption.
  it("only own_tool's command data is exempt from the authority check", () => {
    const shape = join("schemas", "tools", "OwnToolInput.schema.yaml");
    const tool = "  - name: own_tool\n";
    const renamed = withTools(tool, "  - name: renamed_own_tool\n");
    expect(renamed.found).toStrictEqual(["input-authority mcp/tools.yaml"]);
    const authority = withTools(tool, tool, (dir) => {
      const file = join(dir, shape);
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace("properties:\n", "properties:\n  projectId: { type: string }\n"),
      );
    });
    expect(authority.found).toStrictEqual(["input-authority mcp/tools.yaml"]);
  }, 30_000);

  // Why: callers reference stored project objects through InputRef so the host resolves projectId and labels
  // itself; serving a tool whose input is InputRef must pass input-authority and the rest of the tools check.
  it("serving a tool whose input is InputRef passes the tools check", () => {
    const r = withTools(
      "  - name: knowledge_search\n    pending: true\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
      "  - name: knowledge_search\n    version: 1.0.0\n    inputSchemaId: urn:factory:common:InputRef:1\n    outputSchemaId: urn:factory:evidence:EvidenceAcceptance:1\n",
    );
    if (r.code !== 0) expect.unreachable();
    expect(r.found).toStrictEqual([]);
  });

  // Why: an input can admit an authority field without naming it: here through a map whose key pattern matches
  // projectId and labels (a condition whose parameters take any name).
  it("serving a tool whose input admits an authority field by pattern fails the tools check", () => {
    const condition = join("schemas", "security", "DeterministicCondition.schema.yaml");
    const r = withTools(
      "  - name: knowledge_search\n    pending: true\n    version: 1.0.0\n    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
      "  - name: knowledge_search\n    version: 1.0.0\n    inputSchemaId: urn:factory:security:DeterministicCondition:1\n    outputSchemaId: urn:factory:tools:AssessmentOutcome:1\n",
      (dir) => {
        const text = readFileSync(join(dir, condition), "utf8");
        const open = text.replace(/key: "[^"]*"/, 'key: "^[\\\\s\\\\S]*$"');
        expect(open, "the condition's parameters are a map").not.toBe(text);
        writeFileSync(join(dir, condition), open);
      },
    );
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual(["input-authority mcp/tools.yaml"]);
  }, 30_000);

  // Why: an array with no item schema admits objects of any members, so a closed union branch holding one
  // still lets the caller send [{"actor":"owner"}].
  it("serving a tool whose input holds an array without items fails the tools check", () => {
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
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual(["input-authority mcp/tools.yaml"]);
  }, 30_000);

  // Why: pending must not hide a tool that could be served; once its shapes are clean it has to be served.
  it("a pending tool whose shapes are servable fails the tools check", () => {
    const r = withTools(
      "    inputSchemaId: urn:factory:tools:KnowledgeSearchInput:1\n    outputSchemaId: urn:factory:tools:KnowledgeRefs:1\n",
      "    inputSchemaId: urn:factory:common:Text:1\n    outputSchemaId: urn:factory:tools:AssessmentOutcome:1\n",
    );
    if (r.code !== 1) expect.unreachable();
    expect(r.found).toStrictEqual(["pending-resolved mcp/tools.yaml"]);
  });

  // Why: documents/ is generated; a hand edit, a forgotten regeneration or a stray file must fail freshness.
  it("an edited or extra catalogue fails the freshness check", () => {
    const dir = copyInputs("mcp", { documents: true });
    try {
      writeFileSync(join(dir, CATALOGUE), `${readFileSync(join(dir, CATALOGUE), "utf8")} `);
      writeFileSync(join(dir, "documents", "mcp-catalogue.v2.json"), "{}\n");
      expect(documentFindings(dir, "mcp")).toStrictEqual([
        "stale documents/mcp-catalogue.v1.json",
        "extra documents/mcp-catalogue.v2.json",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Why: the tool contract must not disappear silently, whether the catalogue is left behind or deleted too.
  it("deleting tools.yaml fails the gate, with or without the generated catalogue", () => {
    const dir = copyInputs("temporal", { documents: true });
    try {
      rmSync(join(dir, TOOLS));
      expect(findings(dir).found).toStrictEqual(["missing mcp/tools.yaml"]);
      expect(documentFindings(dir, "temporal")).toStrictEqual([
        "stale documents/catalogue.json",
        "extra documents/mcp-catalogue.v1.json",
      ]);
      rmSync(join(dir, CATALOGUE));
      const r = findings(dir);
      if (r.code !== 1) expect.unreachable();
      expect(r.found).toStrictEqual(["missing mcp/tools.yaml"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
