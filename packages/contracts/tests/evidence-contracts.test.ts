// Black-box tests for the evidence and evidence-tool contracts, cross-field rules, and the
// served MCP catalogue entries through the public "." entry and generated catalogue document.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import * as contracts from "@acharapakha/factory-contracts";
import { evidenceKey, InvalidEvidenceKey } from "@acharapakha/factory-contracts/digest";

const CATALOGUE_PATH = resolve(import.meta.dirname, "..", "documents", "mcp-catalogue.v1.json");

const CLEAN_LABELS: contracts.Labels = {
  untrusted: false,
  sensitive: false,
  uSources: [],
  sSources: [],
};

const ACTOR_RUN: contracts.ActorRef = {
  instanceId: "inst-1",
  actorId: "run-1",
  kind: "run",
};

const ACTOR_OWNER: contracts.ActorRef = {
  instanceId: "inst-1",
  actorId: "owner-1",
  kind: "human",
};

function projectIdOf(raw: unknown): contracts.ProjectId {
  if (!contracts.validateProjectId(raw)) throw new Error(`invalid ProjectId ${String(raw)}`);
  return raw;
}

function itemIdOf(raw: unknown): contracts.ItemId {
  if (!contracts.validateItemId(raw)) throw new Error(`invalid ItemId ${String(raw)}`);
  return raw;
}

const PROJ_1 = projectIdOf("proj-1");
const ITEM_1 = itemIdOf("item-1");

function makeRef(kind: string, id: string, schemaId = "urn:factory:evidence:EvidenceBody:1"): contracts.Ref {
  return {
    projectId: PROJ_1,
    kind,
    id,
    schemaId,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
}

// Why: EvidenceBody is the stored union for machine facts and all five entry kinds; every variant,
// its text/item limits, fact typed data, and correction relation constraint must be enforced at the wire.
test("validateEvidenceBody accepts all six variants and rejects over-limit fields and invalid correction relations", () => {
  const validate = contracts.validateEvidenceBody;

  const factWithData = {
    variant: "fact",
    statement: "Ship gate assessed item-1 as pass.",
    evidence: [],
    factType: "gate_assessed",
    subjectId: "item-1",
    outcome: "passed",
    data: {
      schemaId: "urn:factory:ship:GateVerdict:1",
      value: { variant: "passed", assessmentRef: "assess-1" },
    },
  };
  const decision = {
    variant: "decision",
    statement: "Derive entry standing by folding follow-ups.",
    evidence: [{ variant: "citation", citationId: "cite-1", quote: "evidence based system" }],
    basis: { variant: "owner", citationId: "cite-1" },
    rationale: "Keeps ledger entries immutable while preserving full history.",
    alternatives: ["Mutable status column", "Separate status-event table"],
  };
  const suggestion = {
    variant: "suggestion",
    statement: "Split recovery checks into registered plugins.",
    evidence: [],
    reason: "Lets other features register checks without feature-to-feature imports.",
  };
  const interpretation = {
    variant: "interpretation",
    statement: "Every accepted prompt must be stored verbatim before interpretation.",
    evidence: [{ variant: "citation", citationId: "cite-1", quote: "stored verbatim" }],
    basis: { variant: "reported" },
    citationId: "cite-1",
    quote: "stored verbatim",
  };
  const correction = {
    variant: "correction",
    statement: "Summaries come from committed run results, not a model call.",
    evidence: [{ variant: "object", ref: makeRef("artifact", "art-1", "urn:factory:common:Text:1") }],
    basis: { variant: "verified", checkId: "chk-1" },
    reason: "No model binding exists in the initial milestone.",
    follows: { entryId: "ev-0", relation: "replaces" },
  };

  for (const valid of [factWithData, decision, suggestion, interpretation, correction]) {
    assert.equal(validate(valid), true);
    assert.deepEqual(contracts.checkRules(valid), []);
  }

  assert.equal(
    validate({ ...correction, follows: { entryId: "ev-0", relation: "confirms" } }),
    false,
    "a correction may only refute or replace, never confirm",
  );
  assert.equal(
    validate({ ...suggestion, statement: "x".repeat(4001) }),
    false,
    "statement over 4,000 characters must fail",
  );
  assert.equal(
    validate({ ...interpretation, quote: "q".repeat(2001) }),
    false,
    "quote over 2,000 characters must fail",
  );
  assert.equal(
    validate({
      ...suggestion,
      evidence: Array.from({ length: 21 }, (_, i) => ({ variant: "citation", citationId: `cite-${i}` })),
    }),
    false,
    "more than 20 evidence items must fail",
  );
});

// Why: agents call record_evidence directly, including during a policy-store outage where only the schema
// stands at the door; an agent must never be able to submit a fact, a verified basis, an owner basis, or
// a full Ref carrying projectId/labels.
test("validateRecordEvidenceInput admits unverified/reported agent entries with InputRef and rejects fact, verified, owner, and authority fields", () => {
  const validate = contracts.validateRecordEvidenceInput;

  const validClaim = {
    variant: "claim",
    statement: "Unit suite passed in the sandbox.",
    basis: { variant: "reported" },
    evidence: [
      {
        variant: "command",
        command: "pnpm test",
        exitCode: 0,
        excerpt: "all green",
        output: { kind: "artifact", id: "art-1" },
      },
    ],
    clientCallId: "call-1",
  };
  const validUnverified = {
    variant: "decision",
    statement: "Use cursor pagination over candidate batches.",
    basis: { variant: "unverified", verifyBy: "Benchmark against 5,000 entries" },
    rationale: "Standing is derived after folding follow-ups.",
    evidence: [],
  };

  assert.equal(validate(validClaim), true);
  assert.equal(validate(validUnverified), true);

  for (const [label, forbidden] of [
    [
      "fact variant",
      {
        variant: "fact",
        statement: "Gate passed",
        evidence: [],
        factType: "gate_assessed",
        subjectId: "item-1",
      },
    ],
    [
      "verified basis",
      {
        ...validClaim,
        basis: { variant: "verified", checkId: "chk-1" },
      },
    ],
    [
      "owner basis",
      {
        ...validClaim,
        basis: { variant: "owner", citationId: "cite-1" },
      },
    ],
    [
      "Ref with projectId/labels instead of InputRef",
      {
        ...validClaim,
        evidence: [{ variant: "object", ref: makeRef("artifact", "art-1", "urn:factory:common:Text:1") }],
      },
    ],
  ] as const) {
    assert.equal(validate(forbidden), false, `${label} must fail RecordEvidenceInput schema`);
  }
});

// Why: Citation, WorkSummary, LedgerEntryView, WorkContext, GetWorkContextInput, EvidenceReadInput, and
// EvidenceView form the read/storage surface for evidence and briefings at the three named depths.
test("new evidence and tool read schemas validate well-formed values and WorkContext accepts named depths without spend", () => {
  const validateCitation = contracts.validateCitation;
  const validateWorkSummary = contracts.validateWorkSummary;
  const validateLedgerEntryView = contracts.validateLedgerEntryView;
  const validateGetWorkContextInput = contracts.validateGetWorkContextInput;
  const validateEvidenceReadInput = contracts.validateEvidenceReadInput;
  const validateEvidenceView = contracts.validateEvidenceView;

  const citation = {
    citationId: "cite-1",
    projectId: "proj-1",
    kind: "owner_verbatim",
    channel: "cli",
    text: "Keep every decision tied to exact words.",
    textDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    itemId: "item-1",
    commandId: "cmd-1",
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  assert.equal(validateCitation(citation), true);
  assert.equal(validateCitation({ ...citation, text: "has\u0000nul" }), false);
  // Machine-scope citations belong to the reserved _instance tenant; other shapes do not.
  assert.equal(validateCitation({ ...citation, projectId: "_instance" }), true);
  assert.deepEqual(contracts.checkRules({ ...citation, projectId: "_instance" }), []);
  assert.equal(validateCitation({ ...citation, projectId: "_other" }), false);

  const summary = {
    summaryId: "sum-1",
    projectId: "proj-1",
    itemId: "item-1",
    runId: "run-1",
    role: "lead",
    origin: "run_result",
    text: "Implemented the contracts and vectors.",
    coversThrough: 42,
    createdAt: "2026-12-22T10:05:00.000Z",
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  assert.equal(validateWorkSummary(summary), true);
  assert.equal(validateWorkSummary({ ...summary, projectId: "_instance" }), false);

  const entryView = {
    ref: makeRef("ledger_entry", "ev-1"),
    body: {
      variant: "interpretation",
      statement: "Decisions trace back to verbatim citations.",
      evidence: [{ variant: "citation", citationId: "cite-1", quote: "tied to exact words" }],
      basis: { variant: "reported" },
      citationId: "cite-1",
      quote: "tied to exact words",
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [
      {
        entryId: "ev-2",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:02:00.000Z",
        citationId: "cite-1",
      },
    ],
    labels: CLEAN_LABELS,
  };
  assert.equal(validateLedgerEntryView(entryView), true);
  assert.equal(validateEvidenceView({ entries: [entryView], citations: [citation], nextCursor: "cur-2" }), true);

  assert.equal(validateGetWorkContextInput({ itemId: "item-1", depth: "decisions" }), true);
  assert.equal(validateGetWorkContextInput({ itemId: "item-1", depth: "standard" }), false);
  assert.equal(validateEvidenceReadInput({ itemId: "item-1", kinds: ["decision"], limit: 20 }), true);
  assert.equal(validateEvidenceReadInput({ itemId: "item-1", limit: 51 }), false);

  const context = {
    projectId: "proj-1",
    itemRef: "item-1",
    asOfRevision: "rev-3",
    depth: "decisions",
    status: "in_progress",
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-1"),
        kind: "decision",
        statement: "Fold standings from follow-up entries.",
        standing: "user_confirmed",
        disputed: false,
        observedAt: "2026-12-22T10:01:00.000Z",
        producer: ACTOR_RUN,
        rationale: "Preserves append-only history.",
        confirmedBy: {
          entryId: "ev-2",
          actor: ACTOR_OWNER,
          at: "2026-12-22T10:02:00.000Z",
          citationId: "cite-1",
          quote: "tied to exact words",
        },
      },
    ],
    approvals: [
      {
        ref: makeRef("approval", "appr-1", "urn:factory:security:ApprovalScope:1"),
        state: "approved",
        subject: "ship",
        actor: ACTOR_OWNER,
        decidedAt: "2026-12-22T10:03:00.000Z",
        citationId: "cite-1",
      },
    ],
    latestSummary: {
      ref: makeRef("summary", "sum-1", "urn:factory:evidence:WorkSummary:1"),
      text: "Implemented the contracts and vectors.",
      origin: "run_result",
      role: "lead",
      createdAt: "2026-12-22T10:05:00.000Z",
      entriesSince: 0,
    },
    omitted: [{ section: "timeline", count: 3 }],
    summaryRefs: [],
    timelineRefs: [],
    decisions: [],
    artifactRefs: [],
    sessionRefs: [],
    pullRequestRefs: [],
    checkIns: [],
    adrRefs: [],
    knowledgeRefs: [],
    openThreads: [],
    openSteers: [],
    humanSteps: [],
    linkedItems: [],
    transcriptAvailability: [{ sessionId: "ses-1", status: "expired", expiredAt: "2026-12-22T11:00:00.000Z" }],
    labels: CLEAN_LABELS,
  };
  assert.equal(contracts.validateWorkContext(context), true);
  assert.equal(contracts.validateWorkContext({ ...context, depth: 1 }), false);
});

// Why: the MCP gateway serves tools from documents/mcp-catalogue.v1.json; all three evidence tools must
// now be served with RecordEvidenceInput and stale_revision on record_evidence, while unimplemented
// knowledge tools remain pending.
test("mcp-catalogue.v1.json serves get_work_context, evidence_read and record_evidence with RecordEvidenceInput", () => {
  const catalogue: {
    readonly major: number;
    readonly tools: readonly contracts.ToolCatalogueEntry[];
  } = JSON.parse(readFileSync(CATALOGUE_PATH, "utf8"));
  const byName = new Map(catalogue.tools.map((t) => [t.name, t]));

  assert.equal(byName.get("get_work_context")?.inputSchemaId, "urn:factory:tools:GetWorkContextInput:1");
  assert.equal(byName.get("evidence_read")?.inputSchemaId, "urn:factory:tools:EvidenceReadInput:1");
  const record = byName.get("record_evidence");
  assert.ok(record !== undefined, "record_evidence is served");
  assert.equal(record.inputSchemaId, "urn:factory:tools:RecordEvidenceInput:1");
  assert.ok(record.failures.includes("stale_revision"), "record_evidence declares stale_revision");
  assert.equal(record.outageSafe, true);
  assert.equal(byName.has("knowledge_search"), false);
  assert.equal(byName.has("propose_edit"), false);
});

// Why: EvidenceReadInput is a flat object so provider CLIs that reject a top-level oneOf still load it;
// checkRules must enforce that callers pick either direct ref lookup or search filters, never neither or both,
// without rejecting empty objects of other schemas such as a settings patch.
test("evidence-read-mode accepts ref or search mode alone and rejects neither or both", () => {
  const ctx: contracts.RuleContext = { schemaId: "urn:factory:tools:EvidenceReadInput:1" };

  assert.deepEqual(contracts.checkRules({ ref: { kind: "ledger_entry", id: "ev-1" } }, ctx), []);
  assert.deepEqual(contracts.checkRules({ itemId: "item-1", limit: 20, cursor: "cur-1" }, ctx), []);
  assert.deepEqual(contracts.checkRules({ text: "verbatim" }, ctx), []);

  for (const [label, bad] of [
    ["empty input", {}],
    ["limit without filter or ref", { limit: 10 }],
    ["cursor without filter or ref", { cursor: "cur-1" }],
    ["ref combined with itemId", { ref: { kind: "ledger_entry", id: "ev-1" }, itemId: "item-1" }],
    ["ref combined with limit", { ref: { kind: "ledger_entry", id: "ev-1" }, limit: 5 }],
  ] as const) {
    assert.deepEqual(
      contracts.checkRules(bad, ctx).map((v) => v.rule),
      ["evidence-read-mode"],
      label,
    );
  }

  assert.deepEqual(
    contracts.checkRules({ ref: { kind: "ledger_entry", id: "ev-1" }, text: "query" }).map((v) => v.rule),
    ["evidence-read-mode"],
    "both modes together fail even without schemaId in context",
  );
  assert.deepEqual(
    contracts.checkRules({}, { schemaId: "urn:factory:settings:SettingsPatch:1" }),
    [],
    "an empty object of another schema is not treated as EvidenceReadInput",
  );
});

// Why: a user_confirmed or accepted brief entry must always name who confirmed it and with which citation,
// and machine facts have no standing while all other ledger entries carry one.
test("entry-standing requires confirmedBy on owner-confirmed brief entries and forbids standing on facts", () => {
  const baseContext: contracts.WorkContext = {
    projectId: PROJ_1,
    itemRef: ITEM_1,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    entries: [],
    approvals: [],
    omitted: [],
    summaryRefs: [],
    timelineRefs: [],
    decisions: [],
    artifactRefs: [],
    sessionRefs: [],
    pullRequestRefs: [],
    checkIns: [],
    adrRefs: [],
    knowledgeRefs: [],
    openThreads: [],
    openSteers: [],
    humanSteps: [],
    linkedItems: [],
    transcriptAvailability: [],
    labels: CLEAN_LABELS,
  };

  const missingConfirmedBy: contracts.WorkContext = {
    ...baseContext,
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-1"),
        kind: "decision",
        statement: "Keep append-only entries.",
        standing: "user_confirmed",
        disputed: false,
        observedAt: "2026-12-22T10:00:00.000Z",
        producer: ACTOR_RUN,
      },
    ],
  };
  assert.equal(contracts.validateWorkContext(missingConfirmedBy), true);
  assert.deepEqual(
    contracts.checkRules(missingConfirmedBy).map((v) => v.rule),
    ["entry-standing"],
  );

  const missingAcceptedConfirm: contracts.WorkContext = {
    ...baseContext,
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-2"),
        kind: "suggestion",
        statement: "Extract plugin seam.",
        standing: "accepted",
        disputed: false,
        observedAt: "2026-12-22T10:00:00.000Z",
        producer: ACTOR_RUN,
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(missingAcceptedConfirm).map((v) => v.rule),
    ["entry-standing"],
  );

  const factWithStanding: contracts.WorkContext = {
    ...baseContext,
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-3"),
        kind: "fact",
        statement: "Gate passed.",
        standing: "verified",
        disputed: false,
        observedAt: "2026-12-22T10:00:00.000Z",
        producer: { instanceId: "inst-1", actorId: "gate", kind: "service" },
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(factWithStanding).map((v) => v.rule),
    ["entry-standing"],
  );

  const claimWithoutStanding: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-4"),
    body: {
      variant: "claim",
      statement: "Tests pass.",
      evidence: [],
      basis: { variant: "unverified", verifyBy: "CI run" },
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.equal(contracts.validateLedgerEntryView(claimWithoutStanding), true);
  assert.deepEqual(
    contracts.checkRules(claimWithoutStanding).map((v) => v.rule),
    ["entry-standing"],
  );
});

// Why: readers of a historical work context must see the date an expired transcript was purged, and non-expired
// transcripts must not claim an expiry timestamp.
test("transcript-expiry requires expiredAt when and only when transcript status is expired", () => {
  const baseContext: contracts.WorkContext = {
    projectId: PROJ_1,
    itemRef: ITEM_1,
    asOfRevision: "rev-1",
    depth: "full",
    status: "delivered",
    entries: [],
    approvals: [],
    omitted: [],
    summaryRefs: [],
    timelineRefs: [],
    decisions: [],
    artifactRefs: [],
    sessionRefs: [],
    pullRequestRefs: [],
    checkIns: [],
    adrRefs: [],
    knowledgeRefs: [],
    openThreads: [],
    openSteers: [],
    humanSteps: [],
    linkedItems: [],
    transcriptAvailability: [{ sessionId: "ses-1", status: "expired" }],
    labels: CLEAN_LABELS,
  };
  assert.equal(contracts.validateWorkContext(baseContext), true);
  assert.deepEqual(
    contracts.checkRules(baseContext).map((v) => v.rule),
    ["transcript-expiry"],
  );

  const availableWithExpiry: contracts.WorkContext = {
    ...baseContext,
    transcriptAvailability: [{ sessionId: "ses-1", status: "available", expiredAt: "2026-12-22T11:00:00.000Z" }],
  };
  assert.deepEqual(
    contracts.checkRules(availableWithExpiry).map((v) => v.rule),
    ["transcript-expiry"],
  );
});

test("a fact enforces root rules of its registered payload schema even inside another fact", () => {
  const fact = {
    variant: "fact",
    statement: "Evidence read recorded.",
    factType: "evidence_read",
    subjectId: "item-1",
    evidence: [],
    data: { schemaId: "urn:factory:tools:EvidenceReadInput:1", value: {} },
  };
  const schemaId = "urn:factory:evidence:EvidenceBody:1";
  const result = contracts.validateContract(schemaId, { ...fact, data: { schemaId, value: fact } });
  assert.deepEqual(result.schemaErrors, []);
  assert.deepEqual(
    result.violations.map(({ rule, path }) => [rule, path]),
    [["evidence-read-mode", "/data/value/data/value"]],
  );
});

// Why: machine facts carry typed records; data.value must conform to the registered schema named by data.schemaId,
// unknown schema IDs must be refused, and the 64 KiB cap must count UTF-8 bytes rather than UTF-16 code units.
test("fact-data validates machine fact payloads against registered schemas, refuses unknown names, and enforces 64 KiB UTF-8", () => {
  const validFact: contracts.EvidenceBody = {
    variant: "fact",
    statement: "Ship gate assessed item-1.",
    factType: "gate_assessed",
    subjectId: "item-1",
    outcome: "passed",
    data: {
      schemaId: "urn:factory:ship:GateVerdict:1",
      value: { variant: "passed", assessmentRef: "assess-1" },
    },
    evidence: [],
  };
  assert.deepEqual(contracts.checkRules(validFact), []);

  const emptyWorkSummary: contracts.EvidenceBody = {
    ...validFact,
    data: { schemaId: "urn:factory:evidence:WorkSummary:1", value: {} },
  };
  assert.deepEqual(
    contracts.checkRules(emptyWorkSummary).map((v) => v.rule),
    ["fact-data"],
  );

  const unknownSchema: contracts.EvidenceBody = {
    ...validFact,
    data: { schemaId: "urn:factory:evidence:UnknownRecord:1", value: { ok: true } },
  };
  assert.deepEqual(
    contracts.checkRules(unknownSchema).map((v) => v.rule),
    ["fact-data"],
  );

  // 22,000 3-byte UTF-8 characters = 66,000 bytes (> 65,536) while JS string length is 22,000 (< 65,536).
  const multibyteOverLimit: contracts.EvidenceBody = {
    ...validFact,
    data: {
      schemaId: "urn:factory:ship:GateVerdict:1",
      value: {
        variant: "passed",
        assessmentRef: "assess-1",
        pad: "\u20AC".repeat(22_000),
      },
    },
  };
  assert.ok(
    contracts.checkRules(multibyteOverLimit).some((v) => v.rule === "fact-data" && v.what.includes("65536")),
    "multibyte UTF-8 payload over 65536 bytes must fail fact-data byte limit",
  );
});

// Why: callers must not be able to run a schema validator without the cross-field rules bound to its schemaId;
// one exported entry point runs both, and tool input/output checks delegate to it.
test("validateContract and tool validators run schema and rules together so empty searches cannot bypass evidence-read-mode", () => {
  const emptyBySchema = contracts.validateContract("urn:factory:tools:EvidenceReadInput:1", {});
  assert.equal(emptyBySchema.ok, false);
  assert.deepEqual(
    emptyBySchema.violations.map((v) => v.rule),
    ["evidence-read-mode"],
  );

  const emptyByTool = contracts.validateToolInput("evidence_read", {});
  assert.equal(emptyByTool.ok, false);
  assert.deepEqual(
    emptyByTool.violations.map((v) => v.rule),
    ["evidence-read-mode"],
  );

  const validByTool = contracts.validateToolInput("evidence_read", { itemId: "item-1", limit: 10 });
  assert.equal(validByTool.ok, true);

  const unknownSchema = contracts.validateContract("urn:factory:tools:NoSuchSchema:1", {});
  assert.equal(unknownSchema.ok, false);
  assert.ok(unknownSchema.schemaErrors.length > 0);

  const unknownTool = contracts.validateToolInput("no_such_tool", {});
  assert.equal(unknownTool.ok, false);
  assert.ok(unknownTool.schemaErrors.length > 0);
});

// Why: user_confirmed must never be fabricated without an owner birth basis by a human or an effective cited
// confirmation by a human, and accepted is restricted to suggestions across ledger entries, briefings, and pages.
test("entry-standing rejects fabricated owner confirmation, non-human confirmers, and accepted on non-suggestions", () => {
  const baseEntry: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-10"),
    body: {
      variant: "claim",
      statement: "Cache is warm.",
      evidence: [],
      basis: { variant: "unverified", verifyBy: "Check cache metrics." },
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };

  // Run's unverified claim with user_confirmed and no followUps
  assert.deepEqual(
    contracts.checkRules(baseEntry).map((v) => v.rule),
    ["entry-standing"],
  );

  // Inside an EvidenceView page
  const badPage: contracts.EvidenceView = { entries: [baseEntry], citations: [] };
  assert.deepEqual(
    contracts.checkRules(badPage).map((v) => v.rule),
    ["entry-standing"],
  );

  // Ineffective owner confirmation
  assert.deepEqual(
    contracts
      .checkRules({
        ...baseEntry,
        followUps: [
          {
            entryId: "ev-11",
            relation: "confirms",
            authority: "owner",
            effective: false,
            producer: ACTOR_OWNER,
            observedAt: "2026-12-22T10:02:00.000Z",
            citationId: "cite-1",
          },
        ],
      })
      .map((v) => v.rule),
    ["entry-standing"],
  );

  // Owner confirmation missing citationId
  assert.ok(
    contracts
      .checkRules({
        ...baseEntry,
        followUps: [
          {
            entryId: "ev-11",
            relation: "confirms",
            authority: "owner",
            effective: true,
            producer: ACTOR_OWNER,
            observedAt: "2026-12-22T10:02:00.000Z",
          },
        ],
      })
      .some((v) => v.rule === "entry-standing"),
  );

  // Non-human confirmer on LedgerEntryView
  assert.ok(
    contracts
      .checkRules({
        ...baseEntry,
        followUps: [
          {
            entryId: "ev-11",
            relation: "confirms",
            authority: "owner",
            effective: true,
            producer: ACTOR_RUN,
            observedAt: "2026-12-22T10:02:00.000Z",
            citationId: "cite-1",
          },
        ],
      })
      .some((v) => v.rule === "entry-standing"),
  );

  // Owner birth basis by a human passes with empty followUps
  const ownerBirthEntry: contracts.LedgerEntryView = {
    ...baseEntry,
    body: {
      variant: "decision",
      statement: "Keep append-only entries.",
      basis: { variant: "owner", citationId: "cite-1" },
      rationale: "Owner directive.",
      evidence: [],
    },
    producer: ACTOR_OWNER,
    standing: "user_confirmed",
    followUps: [],
  };
  assert.deepEqual(contracts.checkRules(ownerBirthEntry), []);

  // accepted on a non-suggestion is rejected
  const acceptedClaim: contracts.LedgerEntryView = {
    ...baseEntry,
    standing: "accepted",
    followUps: [
      {
        entryId: "ev-11",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:02:00.000Z",
        citationId: "cite-1",
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(acceptedClaim).map((v) => v.rule),
    ["entry-standing"],
  );

  // accepted on a suggestion with effective cited human confirmation passes
  const acceptedSuggestion: contracts.LedgerEntryView = {
    ...baseEntry,
    body: {
      variant: "suggestion",
      statement: "Add a cache metric.",
      reason: "Makes cold starts visible.",
      evidence: [],
    },
    standing: "accepted",
    followUps: [
      {
        entryId: "ev-11",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:02:00.000Z",
        citationId: "cite-1",
      },
    ],
  };
  assert.deepEqual(contracts.checkRules(acceptedSuggestion), []);

  // Briefing: confirmedBy.actor must be human, and accepted is only for suggestions
  const baseContext: contracts.WorkContext = {
    projectId: PROJ_1,
    itemRef: ITEM_1,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    entries: [],
    approvals: [],
    omitted: [],
    summaryRefs: [],
    timelineRefs: [],
    decisions: [],
    artifactRefs: [],
    sessionRefs: [],
    pullRequestRefs: [],
    checkIns: [],
    adrRefs: [],
    knowledgeRefs: [],
    openThreads: [],
    openSteers: [],
    humanSteps: [],
    linkedItems: [],
    transcriptAvailability: [],
    labels: CLEAN_LABELS,
  };

  const runConfirmedBrief: contracts.WorkContext = {
    ...baseContext,
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-12"),
        kind: "decision",
        statement: "Ship it.",
        standing: "user_confirmed",
        disputed: false,
        observedAt: "2026-12-22T10:00:00.000Z",
        producer: ACTOR_RUN,
        confirmedBy: {
          entryId: "ev-13",
          actor: ACTOR_RUN,
          at: "2026-12-22T10:01:00.000Z",
          citationId: "cite-1",
        },
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(runConfirmedBrief).map((v) => v.rule),
    ["entry-standing"],
  );

  const acceptedDecisionBrief: contracts.WorkContext = {
    ...baseContext,
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-14"),
        kind: "decision",
        statement: "Ship it.",
        standing: "accepted",
        disputed: false,
        observedAt: "2026-12-22T10:00:00.000Z",
        producer: ACTOR_RUN,
        confirmedBy: {
          entryId: "ev-15",
          actor: ACTOR_OWNER,
          at: "2026-12-22T10:01:00.000Z",
          citationId: "cite-1",
        },
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(acceptedDecisionBrief).map((v) => v.rule),
    ["entry-standing"],
  );
});

// Why: reported observations must carry only what a run may report (no facts, no verified or owner basis),
// and producer, classification and body must remain compatible on both Observation input and LedgerEntryView read.
test("observation-origin enforces producer, classification, and body compatibility on observations and ledger reads", () => {
  const baseObservation: contracts.Observation = {
    projectId: PROJ_1,
    evidenceId: "ev-20",
    producer: ACTOR_RUN,
    causation: { variant: "request", requestId: "req-1", correlationId: "corr-1" },
    observedAt: "2026-12-22T10:00:00.000Z",
    schemaId: "urn:factory:evidence:EvidenceBody:1",
    digest: `sha256:${"a".repeat(64)}`,
    classification: "reported",
    content: {
      schemaId: "urn:factory:evidence:EvidenceBody:1",
      value: {
        variant: "inline",
        data: {
          variant: "claim",
          statement: "Tests passed.",
          basis: { variant: "reported" },
          evidence: [{ variant: "citation", citationId: "cite-1" }],
        },
      },
      labels: CLEAN_LABELS,
      provenanceRef: "prov-1",
      disclosureScopeRef: "ds-1",
    },
  };
  assert.deepEqual(contracts.checkRules(baseObservation), []);

  const reportedFact: contracts.Observation = {
    ...baseObservation,
    content: {
      ...baseObservation.content,
      value: {
        variant: "inline",
        data: {
          variant: "fact",
          statement: "Gate passed.",
          factType: "gate_assessed",
          subjectId: "item-1",
          outcome: "passed",
          evidence: [],
        },
      },
    },
  };
  assert.deepEqual(
    contracts.checkRules(reportedFact).map((v) => v.rule),
    ["observation-origin"],
  );

  const reportedOwnerBasis: contracts.Observation = {
    ...baseObservation,
    content: {
      ...baseObservation.content,
      value: {
        variant: "inline",
        data: {
          variant: "claim",
          statement: "Owner approved.",
          basis: { variant: "owner", citationId: "cite-1" },
          evidence: [],
        },
      },
    },
  };
  assert.deepEqual(
    contracts.checkRules(reportedOwnerBasis).map((v) => v.rule),
    ["observation-origin"],
  );

  const reportedVerifiedBasis: contracts.Observation = {
    ...baseObservation,
    content: {
      ...baseObservation.content,
      value: {
        variant: "inline",
        data: {
          variant: "claim",
          statement: "Verified check.",
          basis: { variant: "verified", checkId: "chk-1" },
          evidence: [],
        },
      },
    },
  };
  assert.deepEqual(
    contracts.checkRules(reportedVerifiedBasis).map((v) => v.rule),
    ["observation-origin"],
  );

  const observedOwnerBasis: contracts.Observation = {
    ...baseObservation,
    producer: { instanceId: "inst-1", actorId: "gate", kind: "service" },
    classification: "observed",
    content: reportedOwnerBasis.content,
  };
  assert.deepEqual(
    contracts.checkRules(observedOwnerBasis).map((v) => v.rule),
    ["observation-origin"],
  );

  const runFactOnRead: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-21"),
    body: {
      variant: "fact",
      statement: "Fabricated gate pass.",
      factType: "gate_assessed",
      subjectId: "item-1",
      outcome: "passed",
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.deepEqual(
    contracts.checkRules(runFactOnRead).map((v) => v.rule),
    ["observation-origin"],
  );

  const runVerifiedOnRead: contracts.LedgerEntryView = {
    ...runFactOnRead,
    body: {
      variant: "claim",
      statement: "Fabricated verified claim.",
      basis: { variant: "verified", checkId: "chk-1" },
      evidence: [],
    },
    standing: "verified",
  };
  assert.deepEqual(
    contracts.checkRules(runVerifiedOnRead).map((v) => v.rule),
    ["observation-origin"],
  );

  const runOwnerBasisOnRead: contracts.LedgerEntryView = {
    ...runFactOnRead,
    body: {
      variant: "decision",
      statement: "Fabricated owner decision.",
      basis: { variant: "owner", citationId: "cite-1" },
      rationale: "Claimed owner.",
      evidence: [],
    },
    standing: "reported",
  };
  assert.deepEqual(
    contracts.checkRules(runOwnerBasisOnRead).map((v) => v.rule),
    ["observation-origin"],
  );
});

// Why: a read ledger entry's labels must never be weaker than any ref or nested value it contains, and a
// quoted_third_party citation must always be labelled untrusted.
test("evidence-labels-retained rejects label loss on LedgerEntryView and clean labels on quoted_third_party citations", () => {
  const sensitiveLabels: contracts.Labels = {
    untrusted: false,
    sensitive: true,
    uSources: [],
    sSources: ["src-secret"],
  };
  const untrustedLabels: contracts.Labels = {
    untrusted: true,
    sensitive: false,
    uSources: ["prov-2"],
    sSources: [],
  };

  const entryDroppingEvidenceLabel: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-30"),
    body: {
      variant: "claim",
      statement: "Checked artifact output.",
      basis: { variant: "reported" },
      evidence: [
        {
          variant: "object",
          ref: {
            ...makeRef("artifact", "art-secret", "urn:factory:common:Text:1"),
            labels: sensitiveLabels,
          },
        },
      ],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "reported",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.deepEqual(
    contracts.checkRules(entryDroppingEvidenceLabel).map((v) => v.rule),
    ["evidence-labels-retained"],
  );

  const entryDroppingRefLabel: contracts.LedgerEntryView = {
    ...entryDroppingEvidenceLabel,
    ref: { ...makeRef("ledger_entry", "ev-31"), labels: untrustedLabels },
    body: {
      variant: "claim",
      statement: "Unverified claim.",
      basis: { variant: "unverified", verifyBy: "Run check." },
      evidence: [],
    },
    standing: "unverified",
    labels: CLEAN_LABELS,
  };
  assert.deepEqual(
    contracts.checkRules(entryDroppingRefLabel).map((v) => v.rule),
    ["evidence-labels-retained"],
  );

  const entryRetainingLabel: contracts.LedgerEntryView = {
    ...entryDroppingEvidenceLabel,
    labels: sensitiveLabels,
  };
  assert.deepEqual(contracts.checkRules(entryRetainingLabel), []);

  const cleanThirdPartyCitation: contracts.Citation = {
    citationId: "cite-30",
    projectId: PROJ_1,
    kind: "quoted_third_party",
    channel: "tracker",
    text: "Pasted issue text.",
    textDigest: `sha256:${"b".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: { instanceId: "inst-1", actorId: "linear-1", kind: "connector" },
    labels: CLEAN_LABELS,
    provenanceRef: "prov-2",
  };
  assert.deepEqual(
    contracts.checkRules(cleanThirdPartyCitation).map((v) => v.rule),
    ["evidence-labels-retained"],
  );

  const untrustedThirdPartyCitation: contracts.Citation = {
    ...cleanThirdPartyCitation,
    labels: untrustedLabels,
  };
  assert.deepEqual(contracts.checkRules(untrustedThirdPartyCitation), []);
});

// Why: an EvidenceView page returning an interpretation must carry its matching citation, and the
// interpretation's quote must appear verbatim inside that citation's text.
test("interpretation-citation requires every interpretation on an EvidenceView page to carry its citation with an exact quote", () => {
  const citation: contracts.Citation = {
    citationId: "cite-40",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Keep every derived decision tied to exact words.",
    textDigest: `sha256:${"c".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  const entry: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-40"),
    body: {
      variant: "interpretation",
      statement: "Decisions trace back to exact words.",
      basis: { variant: "reported" },
      citationId: "cite-40",
      quote: "exact words",
      evidence: [{ variant: "citation", citationId: "cite-40", quote: "exact words" }],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:01.000Z",
    standing: "reported",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };

  assert.equal(contracts.validateToolOutput("evidence_read", { entries: [entry], citations: [citation] }).ok, true);

  const missingCitation = contracts.validateToolOutput("evidence_read", { entries: [entry], citations: [] });
  assert.equal(missingCitation.ok, false);
  assert.deepEqual(
    missingCitation.violations.map((v) => v.rule),
    ["interpretation-citation"],
  );

  const alteredQuote = contracts.validateToolOutput("evidence_read", {
    entries: [{ ...entry, body: { ...entry.body, quote: "Exact Words" } }],
    citations: [citation],
  });
  assert.equal(alteredQuote.ok, false);
  assert.deepEqual(
    alteredQuote.violations.map((v) => v.rule),
    ["interpretation-citation"],
  );

  // Split surrogate pairs never match well-formed emoji text.
  const emojiCitation: contracts.Citation = { ...citation, text: "Ship it 😀" };
  const loneSurrogateQuote = contracts.validateToolOutput("evidence_read", {
    entries: [{ ...entry, body: { ...entry.body, quote: "\uD83D" } }],
    citations: [emojiCitation],
  });
  assert.equal(loneSurrogateQuote.ok, false);
  assert.deepEqual(
    loneSurrogateQuote.violations.map((v) => v.rule),
    ["interpretation-citation"],
  );
});

// Why: a reported entry must carry at least one evidence item and an unverified entry must carry a non-blank
// verifyBy on both stored EvidenceBody and input RecordEvidenceInput shapes (including through evidenceKey).
test("evidence-basis and schemas require evidence on reported entries and non-blank verifyBy on unverified entries", () => {
  const reportedNoEvidenceStored: contracts.EvidenceBody = {
    variant: "claim",
    statement: "Tests passed.",
    basis: { variant: "reported" },
    evidence: [],
  };
  assert.deepEqual(
    contracts.checkRules(reportedNoEvidenceStored).map((v) => v.rule),
    ["evidence-basis"],
  );

  const reportedNoEvidenceInput: contracts.RecordEvidenceInput = {
    variant: "claim",
    statement: "Tests passed.",
    basis: { variant: "reported" },
    evidence: [],
  };
  const checkedInput = contracts.validateToolInput("record_evidence", reportedNoEvidenceInput);
  assert.equal(checkedInput.ok, false);
  assert.deepEqual(
    checkedInput.violations.map((v) => v.rule),
    ["evidence-basis"],
  );
  assert.throws(
    () =>
      evidenceKey({
        projectId: PROJ_1,
        assignmentId: "asgn-1" as contracts.AssignmentId,
        logicalTurnSeq: 1 as contracts.TurnSeq,
        input: reportedNoEvidenceInput,
      }),
    InvalidEvidenceKey,
  );

  const blankVerifyByStored: contracts.EvidenceBody = {
    variant: "claim",
    statement: "May need retry.",
    basis: { variant: "unverified", verifyBy: "   \t\n  " },
    evidence: [],
  };
  assert.equal(contracts.validateEvidenceBody(blankVerifyByStored), false);

  const blankVerifyByInput: contracts.RecordEvidenceInput = {
    variant: "claim",
    statement: "May need retry.",
    basis: { variant: "unverified", verifyBy: "   " },
    evidence: [],
  };
  assert.equal(contracts.validateToolInput("record_evidence", blankVerifyByInput).ok, false);
  assert.throws(
    () =>
      evidenceKey({
        projectId: PROJ_1,
        assignmentId: "asgn-1" as contracts.AssignmentId,
        logicalTurnSeq: 1 as contracts.TurnSeq,
        input: blankVerifyByInput,
      }),
    InvalidEvidenceKey,
  );
});

// Why: a human owner entering their own decision, claim or correction with owner basis is a valid reported
// observation, while disallowed kinds (interpretation, fact) and delegated humans remain rejected.
test("observation-origin permits reported owner-basis observations from human owners for allowed kinds", () => {
  const makeOwnerObservation = (data: contracts.EvidenceBody, producer: contracts.ActorRef = ACTOR_OWNER) => ({
    projectId: PROJ_1,
    evidenceId: "ev-50",
    producer,
    causation: { variant: "request" as const, requestId: "req-1", correlationId: "corr-1" },
    observedAt: "2026-12-22T10:00:00.000Z",
    schemaId: "urn:factory:evidence:EvidenceBody:1",
    digest: `sha256:${"a".repeat(64)}` as const,
    classification: "reported" as const,
    content: {
      schemaId: "urn:factory:evidence:EvidenceBody:1",
      value: { variant: "inline" as const, data },
      labels: CLEAN_LABELS,
      provenanceRef: "prov-1",
      disclosureScopeRef: "ds-1",
    },
  });

  const ownerDecision = makeOwnerObservation({
    variant: "decision",
    statement: "Keep append-only entries.",
    basis: { variant: "owner", citationId: "cite-1" },
    rationale: "Owner directive.",
    evidence: [],
  });
  assert.deepEqual(contracts.checkRules(ownerDecision), []);

  const ownerClaim = makeOwnerObservation({
    variant: "claim",
    statement: "Production is frozen.",
    basis: { variant: "owner", citationId: "cite-1" },
    evidence: [],
  });
  assert.deepEqual(contracts.checkRules(ownerClaim), []);

  const ownerCorrection = makeOwnerObservation({
    variant: "correction",
    statement: "Use append-only entries.",
    basis: { variant: "owner", citationId: "cite-1" },
    reason: "Clarifies the original rule.",
    follows: { entryId: "ev-1", relation: "replaces" },
    evidence: [],
  });
  assert.deepEqual(contracts.checkRules(ownerCorrection), []);

  const ownerInterpretation = makeOwnerObservation({
    variant: "interpretation",
    statement: "Interpreted text.",
    basis: { variant: "owner", citationId: "cite-1" },
    citationId: "cite-1",
    quote: "text",
    evidence: [],
  });
  assert.deepEqual(
    contracts.checkRules(ownerInterpretation).map((v) => v.rule),
    ["observation-origin"],
  );

  const delegatedOwner = makeOwnerObservation(
    {
      variant: "decision",
      statement: "Delegated decision.",
      basis: { variant: "owner", citationId: "cite-1" },
      rationale: "Acted on behalf of owner.",
      evidence: [],
    },
    { ...ACTOR_OWNER, onBehalfOf: "owner-2" },
  );
  assert.deepEqual(
    contracts.checkRules(delegatedOwner).map((v) => v.rule),
    ["observation-origin"],
  );
});

// Why: only an owner_verbatim citation authored by a human owner may substantiate owner authority or
// user_confirmed/accepted standing; third-party text and run/machine-authored citations never do.
test("owner citations require human authorship and third-party citations never substantiate user_confirmed", () => {
  const untrustedLabels: contracts.Labels = {
    untrusted: true,
    sensitive: false,
    uSources: ["prov-2"],
    sSources: [],
  };
  const ownerCitation: contracts.Citation = {
    citationId: "cite-owner-1",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Confirm this decision.",
    textDigest: `sha256:${"d".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  const thirdPartyCitation: contracts.Citation = {
    ...ownerCitation,
    kind: "quoted_third_party",
    channel: "tracker",
    actor: { instanceId: "inst-1", actorId: "linear-1", kind: "connector" },
    labels: untrustedLabels,
    provenanceRef: "prov-2",
  };

  assert.deepEqual(contracts.checkRules(ownerCitation), []);
  assert.ok(
    contracts.checkRules({ ...ownerCitation, actor: ACTOR_RUN }).length > 0,
    "owner_verbatim citation authored by a run must be rejected",
  );
  assert.ok(
    contracts.checkRules({
      ...ownerCitation,
      actor: { instanceId: "inst-1", actorId: "svc-1", kind: "service" },
    }).length > 0,
    "owner_verbatim citation authored by a service must be rejected",
  );
  assert.ok(
    contracts.checkRules({
      ...ownerCitation,
      actor: { ...ACTOR_OWNER, onBehalfOf: "owner-2" },
    }).length > 0,
    "owner_verbatim citation authored by a delegated human must be rejected",
  );

  const confirmedDecision: contracts.LedgerEntryView = {
    ref: { ...makeRef("ledger_entry", "ev-60"), labels: untrustedLabels },
    body: {
      variant: "decision",
      statement: "Fold entry standing over follow-up entries.",
      basis: { variant: "reported" },
      rationale: "Preserves append-only history.",
      evidence: [{ variant: "citation", citationId: "cite-owner-1", quote: "Confirm this decision." }],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:02.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [
      {
        entryId: "ev-61",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:03:00.000Z",
        citationId: "cite-owner-1",
      },
    ],
    labels: untrustedLabels,
  };

  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [confirmedDecision], citations: [ownerCitation] }).ok,
    true,
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [confirmedDecision], citations: [thirdPartyCitation] }).ok,
    false,
    "quoted_third_party citation must not substantiate user_confirmed via follow-up",
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [confirmedDecision],
      citations: [{ ...ownerCitation, actor: ACTOR_RUN }],
    }).ok,
    false,
    "run-authored owner_verbatim citation must not substantiate user_confirmed",
  );

  const ownerBirthDecision: contracts.LedgerEntryView = {
    ...confirmedDecision,
    body: {
      variant: "decision",
      statement: "Keep append-only entries.",
      basis: { variant: "owner", citationId: "cite-owner-1" },
      rationale: "Owner directive.",
      evidence: [],
    },
    producer: ACTOR_OWNER,
    standing: "user_confirmed",
    followUps: [],
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [ownerBirthDecision], citations: [thirdPartyCitation] })
      .ok,
    false,
    "quoted_third_party citation must not substantiate owner birth basis",
  );

  const acceptedSuggestion: contracts.LedgerEntryView = {
    ...confirmedDecision,
    body: {
      variant: "suggestion",
      statement: "Add a cache metric.",
      reason: "Makes cold starts visible.",
      evidence: [],
    },
    standing: "accepted",
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [acceptedSuggestion], citations: [thirdPartyCitation] })
      .ok,
    false,
    "quoted_third_party citation must not substantiate accepted suggestion",
  );
});

// Why: standing "verified" must require either a trusted verified birth basis or an effective trusted
// confirmation backed by a passed check of the target entry.
test("entry-standing requires verified birth or effective trusted confirmation with a passed target check for verified", () => {
  const trustedService: contracts.ActorRef = { instanceId: "inst-1", actorId: "checker-1", kind: "service" };

  const unverifiedClaimAsVerified: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-70"),
    body: {
      variant: "claim",
      statement: "Build succeeded.",
      basis: { variant: "unverified", verifyBy: "Run CI check." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "verified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.deepEqual(
    contracts.checkRules(unverifiedClaimAsVerified).map((v) => v.rule),
    ["entry-standing"],
  );

  // Trusted confirmation without a checkId cannot promote to verified.
  const trustedConfirmNoCheck: contracts.LedgerEntryView = {
    ...unverifiedClaimAsVerified,
    followUps: [
      {
        entryId: "ev-71",
        relation: "confirms",
        authority: "trusted",
        effective: true,
        producer: trustedService,
        observedAt: "2026-12-22T10:01:00.000Z",
      },
    ],
  };
  assert.deepEqual(
    contracts.checkRules(trustedConfirmNoCheck).map((v) => v.rule),
    ["entry-standing"],
  );

  // Trusted verified birth passes.
  const verifiedBirth: contracts.LedgerEntryView = {
    ...unverifiedClaimAsVerified,
    body: {
      variant: "claim",
      statement: "Build succeeded.",
      basis: { variant: "verified", checkId: "chk-70" },
      evidence: [],
    },
    producer: trustedService,
    standing: "verified",
    followUps: [],
  };
  assert.deepEqual(contracts.checkRules(verifiedBirth), []);

  // Effective trusted confirmation with a checkId passes standalone.
  const trustedCheckFollowUp: contracts.LedgerEntryView["followUps"][number] = {
    entryId: "ev-72",
    relation: "confirms",
    authority: "trusted",
    effective: true,
    producer: trustedService,
    observedAt: "2026-12-22T10:01:00.000Z",
    checkId: "chk-70",
  };
  const trustedConfirmWithCheck: contracts.LedgerEntryView = {
    ...unverifiedClaimAsVerified,
    followUps: [trustedCheckFollowUp],
  };
  assert.deepEqual(contracts.checkRules(trustedConfirmWithCheck), []);

  // Non-trusted producer claiming authority: trusted with checkId is rejected.
  assert.ok(
    contracts
      .checkRules({
        ...trustedConfirmWithCheck,
        followUps: [{ ...trustedCheckFollowUp, producer: ACTOR_RUN }],
      })
      .some((v) => v.rule === "entry-standing"),
  );

  // Inside EvidenceView, a check fact must be a passed trusted fact targeting this entry.
  const passedCheckBody: Extract<contracts.EvidenceBody, { variant: "fact" }> = {
    variant: "fact",
    statement: "CI check passed.",
    factType: "ci_check",
    subjectId: "ev-70",
    outcome: "passed",
    evidence: [],
  };
  const passedCheckFact: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "chk-70"),
    body: passedCheckBody,
    producer: trustedService,
    observedAt: "2026-12-22T10:00:30.000Z",
    committedAt: "2026-12-22T10:00:31.000Z",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [trustedConfirmWithCheck, passedCheckFact],
      citations: [],
    }).ok,
    true,
  );

  // Failed check fact does not support verified.
  const failedCheckFact: contracts.LedgerEntryView = {
    ...passedCheckFact,
    body: { ...passedCheckBody, outcome: "failed" },
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [trustedConfirmWithCheck, failedCheckFact],
      citations: [],
    }).ok,
    false,
  );

  // Passed check fact targeting a different entry does not support verified.
  const wrongTargetCheckFact: contracts.LedgerEntryView = {
    ...passedCheckFact,
    body: { ...passedCheckBody, subjectId: "other-entry" },
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [trustedConfirmWithCheck, wrongTargetCheckFact],
      citations: [],
    }).ok,
    false,
  );
});

// Why: standing must follow the last effective transition in ledger order rather than any matching follow-up;
// walking every order of confirm, refute, correct, and withdraw up to length three proves the fold matches the
// entry-standing transition table and rejects every other standing.
test("entry-standing derives standing in ledger order across all orders of confirm, refute, correct and withdraw up to length 3", () => {
  const trustedService: contracts.ActorRef = { instanceId: "inst-1", actorId: "checker-1", kind: "service" };
  type FollowUp = contracts.LedgerEntryView["followUps"][number];
  type Op = "confirm" | "refute" | "correct" | "withdraw";
  const OPS: readonly Op[] = ["confirm", "refute", "correct", "withdraw"];
  const ALL_STANDINGS: readonly contracts.EntryStanding[] = [
    "unverified",
    "reported",
    "verified",
    "user_confirmed",
    "pending",
    "accepted",
    "rejected",
    "refuted",
    "superseded",
  ];

  const makeFollowUp = (op: Op, index: number): FollowUp => {
    const base = {
      entryId: `fu-${index}`,
      effective: true,
      observedAt: `2026-12-22T10:0${index}:00.000Z`,
    };
    switch (op) {
      case "confirm":
        return { ...base, relation: "confirms", authority: "owner", producer: ACTOR_OWNER, citationId: "cite-1" };
      case "refute":
        return {
          ...base,
          relation: "refutes",
          authority: "trusted",
          producer: trustedService,
          checkId: `chk-${index}`,
        };
      case "correct":
        return { ...base, relation: "replaces", authority: "owner", producer: ACTOR_OWNER, citationId: "cite-1" };
      case "withdraw":
        return { ...base, relation: "refutes", authority: "owner", producer: ACTOR_OWNER, citationId: "cite-1" };
    }
  };

  // Independent oracle from the entry_standing transition table (starting from unverified).
  const expectedStanding = (seq: readonly Op[]): contracts.EntryStanding => {
    let state: contracts.EntryStanding = "unverified";
    for (const op of seq) {
      if (state === "refuted" || state === "superseded") continue;
      if (op === "confirm") {
        if (state === "unverified") state = "user_confirmed";
      } else if (op === "refute") {
        // Trusted failed check refutes unverified, never user_confirmed.
        if (state === "unverified") state = "refuted";
      } else if (op === "correct") {
        state = "superseded";
      } else if (op === "withdraw") {
        // Owner rejection refutes any non-final state, including user_confirmed.
        state = "refuted";
      }
    }
    return state;
  };

  const baseClaim: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-80"),
    body: {
      variant: "claim",
      statement: "Cache is warm.",
      basis: { variant: "unverified", verifyBy: "Check cache metrics." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "unverified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };

  const sequences: Op[][] = [[]];
  for (const a of OPS) {
    sequences.push([a]);
    for (const b of OPS) {
      sequences.push([a, b]);
      for (const c of OPS) sequences.push([a, b, c]);
    }
  }

  for (const seq of sequences) {
    const followUps = seq.map((op, i) => {
      const before = expectedStanding(seq.slice(0, i));
      const after = expectedStanding(seq.slice(0, i + 1));
      const disputed = before === "user_confirmed" && op === "refute";
      return { ...makeFollowUp(op, i + 1), effective: before !== after || disputed, disputed };
    });
    const disputed = followUps.some((f) => f.disputed);
    const want = expectedStanding(seq);
    assert.deepEqual(
      contracts.checkRules({ ...baseClaim, standing: want, disputed, followUps }),
      [],
      `sequence [${seq.join(", ")}] should accept derived standing ${want}`,
    );
    for (const [i, f] of followUps.entries()) {
      for (const field of ["effective", "disputed"] as const) {
        const flipped = followUps.with(i, { ...f, [field]: !f[field] });
        assert.ok(
          contracts
            .checkRules({ ...baseClaim, standing: want, disputed, followUps: flipped })
            .some((v) => v.rule === "entry-standing"),
          `sequence [${seq.join(", ")}] must reject flipped ${field} at ${i}`,
        );
      }
    }
    for (const other of ALL_STANDINGS) {
      if (other === want) continue;
      assert.ok(
        contracts
          .checkRules({ ...baseClaim, standing: other, disputed, followUps })
          .some((v) => v.rule === "entry-standing"),
        `sequence [${seq.join(", ")}] must reject standing ${other} (expected ${want})`,
      );
    }
  }
});

// Why: on an EvidenceView page, an owner basis or an effective owner follow-up must carry its citation in
// page.citations; a missing citation must be refused rather than silently accepted.
test("entry-standing refuses EvidenceView entries whose owner basis or effective owner follow-up citation is missing", () => {
  const ownerCitation: contracts.Citation = {
    citationId: "cite-owner-miss-1",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Approved.",
    textDigest: `sha256:${"e".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };

  const confirmedByFollowUp: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-90"),
    body: {
      variant: "claim",
      statement: "Release is ready.",
      basis: { variant: "unverified", verifyBy: "Owner confirmation." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [
      {
        entryId: "ev-91",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:01:00.000Z",
        citationId: "cite-owner-miss-1",
      },
    ],
    labels: CLEAN_LABELS,
  };

  const ownerBirth: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-92"),
    body: {
      variant: "decision",
      statement: "Freeze deploys on Friday.",
      basis: { variant: "owner", citationId: "cite-owner-miss-1" },
      rationale: "Owner policy.",
      evidence: [],
    },
    producer: ACTOR_OWNER,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };

  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [confirmedByFollowUp], citations: [ownerCitation] }).ok,
    true,
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [confirmedByFollowUp], citations: [] }).ok,
    false,
    "missing citation for effective owner follow-up must be refused",
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [ownerBirth], citations: [ownerCitation] }).ok,
    true,
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", { entries: [ownerBirth], citations: [] }).ok,
    false,
    "missing citation for owner birth basis must be refused",
  );
});

// Why: only authenticated owner channels may carry an owner_verbatim citation; tracker and any other
// non-owner channel must be refused even when actor is a human owner.
test("owner_verbatim citations require an authenticated owner channel and refuse tracker and other channels", () => {
  const baseCitation: contracts.Citation = {
    citationId: "cite-chan-1",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Ship it.",
    textDigest: `sha256:${"f".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };

  for (const ch of ["cli", "web", "ios", "macos", "api"]) {
    assert.deepEqual(
      contracts.checkRules({ ...baseCitation, channel: ch }),
      [],
      `authenticated owner channel ${ch} should be accepted`,
    );
  }
  for (const bad of ["tracker", "github", "email", "paste"]) {
    assert.ok(
      contracts.checkRules({ ...baseCitation, channel: bad }).some((v) => v.rule === "observation-origin"),
      `non-owner channel ${bad} must be refused for owner_verbatim`,
    );
  }

  const confirmed: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-95"),
    body: {
      variant: "claim",
      statement: "Ship approved.",
      basis: { variant: "unverified", verifyBy: "Owner confirmation." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [
      {
        entryId: "ev-96",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:01:00.000Z",
        citationId: "cite-chan-1",
      },
    ],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [confirmed],
      citations: [{ ...baseCitation, channel: "tracker" }],
    }).ok,
    false,
    "tracker-origin owner_verbatim citation must not substantiate user_confirmed",
  );
});

// Why: duplicate citation IDs, duplicate entry IDs on a page, and duplicate follow-up entry IDs allow
// conflicting records to shadow one another and must be refused.
test("keys-distinct refuses duplicate citation IDs, duplicate entry IDs, and duplicate followUp entry IDs", () => {
  const ownerCitation: contracts.Citation = {
    citationId: "cite-dup-1",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Confirmed.",
    textDigest: `sha256:${"1".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  const thirdPartyDup: contracts.Citation = {
    ...ownerCitation,
    kind: "quoted_third_party",
    channel: "tracker",
    actor: { instanceId: "inst-1", actorId: "linear-1", kind: "connector" },
    labels: { untrusted: true, sensitive: false, uSources: ["prov-2"], sSources: [] },
    provenanceRef: "prov-2",
  };
  const entryA: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-dup-1"),
    body: {
      variant: "claim",
      statement: "Build passed.",
      basis: { variant: "unverified", verifyBy: "Run CI." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "unverified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };

  assert.ok(
    contracts
      .checkRules({ entries: [entryA], citations: [thirdPartyDup, ownerCitation] })
      .some((v) => v.rule === "keys-distinct"),
    "duplicate citationId on a page must be refused",
  );
  assert.ok(
    contracts.checkRules({ entries: [entryA, entryA], citations: [] }).some((v) => v.rule === "keys-distinct"),
    "duplicate entry ref.id on a page must be refused",
  );
  const dupFollowUp: contracts.LedgerEntryView = {
    ...entryA,
    standing: "user_confirmed",
    followUps: [
      {
        entryId: "fu-dup-1",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:01:00.000Z",
        citationId: "cite-dup-1",
      },
      {
        entryId: "fu-dup-1",
        relation: "confirms",
        authority: "owner",
        effective: false,
        producer: ACTOR_OWNER,
        observedAt: "2026-12-22T10:02:00.000Z",
        citationId: "cite-dup-1",
      },
    ],
  };
  assert.ok(
    contracts.checkRules(dupFollowUp).some((v) => v.rule === "keys-distinct"),
    "duplicate followUp entryId must be refused",
  );
});

// Why: a verified birth check present on the page must bind to the entry's follows target with the matching
// outcome (passed for confirms, failed for refutes) or, otherwise, pass for one of the entry's own evidence items.
test("entry-standing enforces verified birth check outcome and subject binding when the check is on the page", () => {
  const trustedService: contracts.ActorRef = { instanceId: "inst-1", actorId: "checker-1", kind: "service" };

  const makeCheck = (id: string, subjectId: string, outcome: "passed" | "failed"): contracts.LedgerEntryView => ({
    ref: makeRef("ledger_entry", id),
    body: {
      variant: "fact",
      statement: `Check ${outcome} on ${subjectId}.`,
      factType: "ci_check",
      subjectId,
      outcome,
      evidence: [],
    },
    producer: trustedService,
    observedAt: "2026-12-22T10:00:30.000Z",
    committedAt: "2026-12-22T10:00:31.000Z",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  });

  // 1. Verified correction refuting ev-1: requires failed check with subjectId === "ev-1".
  const refutingCorrection: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-100"),
    body: {
      variant: "correction",
      statement: "Original claim is false.",
      reason: "Verification check failed.",
      basis: { variant: "verified", checkId: "chk-100" },
      follows: { entryId: "ev-1", relation: "refutes" },
      evidence: [],
    },
    producer: trustedService,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:01.000Z",
    standing: "verified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [refutingCorrection, makeCheck("chk-100", "ev-1", "failed")],
      citations: [],
    }).ok,
    true,
    "verified refuting correction with failed check on target must pass",
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [refutingCorrection, makeCheck("chk-100", "ev-1", "passed")],
      citations: [],
    }).ok,
    false,
    "verified refuting correction with passed check must be refused",
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [refutingCorrection, makeCheck("chk-100", "ev-other", "failed")],
      citations: [],
    }).ok,
    false,
    "verified refuting correction with check on wrong target must be refused",
  );

  // 2. Verified claim confirming ev-1: requires passed check with subjectId === "ev-1".
  const confirmingClaim: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-101"),
    body: {
      variant: "claim",
      statement: "Original claim holds.",
      basis: { variant: "verified", checkId: "chk-101" },
      follows: { entryId: "ev-1", relation: "confirms" },
      evidence: [],
    },
    producer: trustedService,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:01.000Z",
    standing: "verified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [confirmingClaim, makeCheck("chk-101", "ev-1", "passed")],
      citations: [],
    }).ok,
    true,
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [confirmingClaim, makeCheck("chk-101", "ev-1", "failed")],
      citations: [],
    }).ok,
    false,
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [confirmingClaim, makeCheck("chk-101", "ev-other", "passed")],
      citations: [],
    }).ok,
    false,
  );

  // 3. Verified claim without confirms/refutes: requires passed check whose subjectId is one of its own evidence items.
  const standaloneClaimEmptyEvidence: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-102"),
    body: {
      variant: "claim",
      statement: "Artifact matches build.",
      basis: { variant: "verified", checkId: "chk-102" },
      evidence: [],
    },
    producer: trustedService,
    observedAt: "2026-12-22T10:01:00.000Z",
    committedAt: "2026-12-22T10:01:01.000Z",
    standing: "verified",
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [standaloneClaimEmptyEvidence, makeCheck("chk-102", "art-1", "passed")],
      citations: [],
    }).ok,
    false,
    "verified claim with empty evidence must be refused when its check is on the page",
  );

  const standaloneClaimWithEvidence: contracts.LedgerEntryView = {
    ...standaloneClaimEmptyEvidence,
    body: {
      variant: "claim",
      statement: "Artifact matches build.",
      basis: { variant: "verified", checkId: "chk-102" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-1", "urn:factory:common:Text:1") }],
    },
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [standaloneClaimWithEvidence, makeCheck("chk-102", "art-1", "passed")],
      citations: [],
    }).ok,
    true,
    "verified claim with passed check on its own evidence item must pass",
  );
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [standaloneClaimWithEvidence, makeCheck("chk-102", "art-other", "passed")],
      citations: [],
    }).ok,
    false,
    "verified claim with passed check on an unrelated subject must be refused",
  );

  // 4. When the check is not on the page, the entry is still accepted (proven when written).
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [standaloneClaimWithEvidence],
      citations: [],
    }).ok,
    true,
  );
});

// Why: a follow-up that flagged a dispute without changing standing (disputed: true) must leave
// standing intact and require entry.disputed === true, effective === true, and a non-owner non-confirming
// follow-up; an owner citation on a page must match the producer's actorId and instanceId.
test("entry-standing honors followUp.disputed and requires matching owner actorId on EvidenceView pages", () => {
  const trustedService: contracts.ActorRef = { instanceId: "inst-1", actorId: "checker-1", kind: "service" };
  const otherHuman: contracts.ActorRef = { instanceId: "inst-1", actorId: "owner-2", kind: "human" };

  const verifiedClaim: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-200"),
    body: {
      variant: "claim",
      statement: "Build passed.",
      basis: { variant: "verified", checkId: "chk-200" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-200", "urn:factory:common:Text:1") }],
    },
    producer: trustedService,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "verified",
    disputed: true,
    followUps: [
      {
        entryId: "ev-201",
        relation: "replaces",
        authority: "trusted",
        effective: true,
        disputed: true,
        producer: trustedService,
        observedAt: "2026-12-22T10:01:00.000Z",
      },
    ],
    labels: CLEAN_LABELS,
  };
  assert.equal(contracts.validateLedgerEntryView(verifiedClaim), true);
  assert.deepEqual(contracts.checkRules(verifiedClaim, { projectId: PROJ_1 }), []);

  // Claiming superseded despite disputed: true on the replacement must fail.
  assert.ok(
    contracts
      .checkRules({ ...verifiedClaim, standing: "superseded" }, { projectId: PROJ_1 })
      .some((v) => v.rule === "entry-standing"),
  );
  // Claiming disputed: false on the entry while a follow-up has disputed: true must fail.
  assert.ok(
    contracts
      .checkRules({ ...verifiedClaim, disputed: false }, { projectId: PROJ_1 })
      .some((v) => v.rule === "entry-standing"),
  );
  // Trusted replacement without checkId cannot supersede verified even if disputed is omitted.
  assert.ok(
    contracts
      .checkRules(
        {
          ...verifiedClaim,
          standing: "superseded",
          disputed: false,
          followUps: [
            {
              entryId: "ev-201",
              relation: "replaces",
              authority: "trusted",
              effective: true,
              producer: trustedService,
              observedAt: "2026-12-22T10:01:00.000Z",
            },
          ],
        },
        { projectId: PROJ_1 },
      )
      .some((v) => v.rule === "entry-standing"),
  );

  // Distinct human actorId citing another human's owner_verbatim citation on a page must fail.
  const ownerCitation: contracts.Citation = {
    citationId: "cite-owner-200",
    projectId: PROJ_1,
    kind: "owner_verbatim",
    channel: "cli",
    text: "Approved.",
    textDigest: `sha256:${"2".repeat(64)}`,
    receivedAt: "2026-12-22T10:00:00.000Z",
    actor: ACTOR_OWNER,
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  const mismatchedFollowUpEntry: contracts.LedgerEntryView = {
    ref: makeRef("ledger_entry", "ev-202"),
    body: {
      variant: "claim",
      statement: "Release ready.",
      basis: { variant: "unverified", verifyBy: "Owner confirmation." },
      evidence: [],
    },
    producer: ACTOR_RUN,
    observedAt: "2026-12-22T10:00:00.000Z",
    committedAt: "2026-12-22T10:00:01.000Z",
    standing: "user_confirmed",
    disputed: false,
    followUps: [
      {
        entryId: "ev-203",
        relation: "confirms",
        authority: "owner",
        effective: true,
        producer: otherHuman,
        observedAt: "2026-12-22T10:01:00.000Z",
        citationId: ownerCitation.citationId,
      },
    ],
    labels: CLEAN_LABELS,
  };
  assert.equal(
    contracts.validateToolOutput("evidence_read", {
      entries: [mismatchedFollowUpEntry],
      citations: [ownerCitation],
    }).ok,
    false,
  );
});
