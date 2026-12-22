// Black-box tests for the evidence and evidence-tool contracts, cross-field rules, and the
// served MCP catalogue entries through the public "." entry and generated catalogue document.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import * as contracts from "@acharapakha/factory-contracts";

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
      value: { verdict: "pass", score: 1 },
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
    evidence: [],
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

  const entryView = {
    ref: makeRef("ledger_entry", "ev-1"),
    body: {
      variant: "interpretation",
      statement: "Decisions trace back to verbatim citations.",
      evidence: [],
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
