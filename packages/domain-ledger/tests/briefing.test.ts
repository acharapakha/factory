// Black-box table-driven tests for work-context briefing selection, depth rules, byte budgets,
// fixed omission order, owner-decision survival, label retention, and fail-closed validation.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Citation,
  checkRules,
  type ItemId,
  type Labels,
  type Ref,
  type SpendRollup,
  validateItemId,
  validateProjectId,
  validateWorkContext,
} from "@acharapakha/factory-contracts";
import {
  assembleBriefing,
  BRIEFING_BUDGET_BYTES,
  type BriefingDepth,
  type BriefingEntryInput,
  type BriefingInput,
  type BriefingSummaryInput,
  selectBriefing,
} from "@acharapakha/factory-domain-ledger";
import {
  CLEAN_LABELS,
  DIGEST_A,
  LATER,
  NOW,
  OTHER_INSTANCE_OWNER_ACTOR,
  OTHER_PROJECT_ID,
  OWNER_ACTOR,
  OWNER_CITATION,
  PROJECT_ID,
  RUN_ACTOR,
  SERVICE_ACTOR,
  UNTRUSTED_LABELS,
} from "./fixtures.ts";

function makeItemId(raw: string): ItemId {
  if (!validateItemId(raw)) {
    throw new Error(`invalid test itemId: ${raw}`);
  }
  return raw;
}

const ITEM_ID: ItemId = makeItemId("item-alpha");
const LINKED_ITEM_ID: ItemId = makeItemId("item-beta");

const SENSITIVE_LABELS: Labels = {
  sensitive: true,
  untrusted: false,
  sSources: ["prov-sensitive-1"],
  uSources: [],
};

function mergeLabelsForTest(list: readonly Labels[]): Labels {
  const sSources = new Set<string>();
  const uSources = new Set<string>();
  let sensitive = false;
  let untrusted = false;
  for (const labels of list) {
    if (labels.sensitive) sensitive = true;
    if (labels.untrusted) untrusted = true;
    for (const s of labels.sSources) sSources.add(s);
    for (const u of labels.uSources) uSources.add(u);
  }
  return {
    sensitive,
    untrusted,
    sSources: [...sSources].sort(),
    uSources: [...uSources].sort(),
  };
}

function makeRef(
  kind: string,
  id: string,
  schemaId = "urn:factory:evidence:EvidenceBody:1",
  labels: Labels = CLEAN_LABELS,
): Ref {
  return {
    projectId: PROJECT_ID,
    kind,
    id,
    schemaId,
    labels,
    provenanceRef: "prov-1",
  };
}

// Why: each depth (summary, decisions, full) selects its exact documented subset of inline entries,
// rolling summary + entriesSince, post-summary entries, human steps, reference lists, and transcript
// states, and every assembled output must satisfy validateWorkContext and checkRules.
test("selectBriefing and assembleBriefing produce contract-valid briefings across summary, decisions, and full depths", () => {
  const confirmCitation: Citation = {
    ...OWNER_CITATION,
    citationId: "cit-confirm-1",
    text: "Approved: keep append-only standings.",
    textDigest: DIGEST_A,
  };

  const entries: readonly BriefingEntryInput[] = [
    // Position 1: old decision superseded at position 2
    {
      ref: makeRef("ledger_entry", "ev-old-dec"),
      position: 1,
      observedAt: "2026-12-22T10:00:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "decision",
        statement: "Store mutable status column.",
        rationale: "Draft proposal.",
        basis: { variant: "reported" },
        evidence: [{ variant: "object", ref: makeRef("artifact", "art-draft") }],
      },
    },
    // Position 2: replacing current decision, later confirmed by owner at position 3
    {
      ref: makeRef("ledger_entry", "ev-cur-dec"),
      position: 2,
      observedAt: "2026-12-22T10:01:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "decision",
        statement: "Derive standing by folding follow-ups.",
        rationale: "Preserves append-only history.",
        basis: { variant: "reported" },
        follows: { entryId: "ev-old-dec", relation: "replaces" },
        evidence: [{ variant: "object", ref: makeRef("artifact", "art-design") }],
      },
    },
    // Position 3: owner claim confirming ev-cur-dec
    {
      ref: makeRef("ledger_entry", "ev-owner-confirm"),
      position: 3,
      observedAt: "2026-12-22T10:02:00.000Z",
      producer: OWNER_ACTOR,
      body: {
        variant: "claim",
        statement: "Owner confirms derived standing.",
        basis: { variant: "owner", citationId: confirmCitation.citationId },
        follows: { entryId: "ev-cur-dec", relation: "confirms" },
        evidence: [
          {
            variant: "citation",
            citationId: confirmCitation.citationId,
            quote: "keep append-only standings",
          },
        ],
      },
    },
    // Position 4: current interpretation quoting OWNER_CITATION
    {
      ref: makeRef("ledger_entry", "ev-interp"),
      position: 4,
      observedAt: "2026-12-22T10:03:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "interpretation",
        statement: "Ship waits for green tests.",
        basis: { variant: "reported" },
        citationId: OWNER_CITATION.citationId,
        quote: "Ship only after tests pass.",
        evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
      },
    },
    // Position 5: owner claim that gets disputed by an agent correction at position 6
    {
      ref: makeRef("ledger_entry", "ev-disputed-claim"),
      position: 5,
      observedAt: "2026-12-22T10:04:00.000Z",
      producer: OWNER_ACTOR,
      body: {
        variant: "claim",
        statement: "Target environment runs Node 26.",
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        evidence: [],
      },
    },
    // Position 6: agent correction refuting ev-disputed-claim -> leaves target user_confirmed + disputed
    {
      ref: makeRef("ledger_entry", "ev-disputing-corr"),
      position: 6,
      observedAt: "2026-12-22T10:05:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "correction",
        statement: "Container image reported Node 24.",
        reason: "Observed mismatch in local probe.",
        basis: { variant: "reported" },
        follows: { entryId: "ev-disputed-claim", relation: "refutes" },
        evidence: [{ variant: "object", ref: makeRef("artifact", "art-probe") }],
      },
    },
    // Position 7: check-in timeline fact (before lead summary coversThrough = 8)
    {
      ref: makeRef("ledger_entry", "ev-checkin-1"),
      position: 7,
      observedAt: "2026-12-22T10:06:00.000Z",
      producer: SERVICE_ACTOR,
      body: {
        variant: "fact",
        statement: "Check-in reported on track.",
        factType: "check_in.reported",
        subjectId: "trig-1",
        evidence: [],
      },
    },
    // Position 8: unverified timeline claim (at lead summary coversThrough = 8)
    {
      ref: makeRef("ledger_entry", "ev-claim-unverified"),
      position: 8,
      observedAt: "2026-12-22T10:07:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "claim",
        statement: "Cold query finishes under 50ms.",
        basis: { variant: "unverified", verifyBy: "Run benchmark against 5,000 entries" },
        evidence: [],
      },
    },
    // Position 9: post-summary suggestion recorded after lead summary coversThrough = 8
    {
      ref: makeRef("ledger_entry", "ev-post-summary", "urn:factory:evidence:EvidenceBody:1", UNTRUSTED_LABELS),
      position: 9,
      observedAt: "2026-12-22T10:12:00.000Z",
      producer: RUN_ACTOR,
      body: {
        variant: "suggestion",
        statement: "Add composite index for standing pages.",
        reason: "Avoids scanning older partitions.",
        evidence: [],
      },
    },
  ];

  const summaries: readonly BriefingSummaryInput[] = [
    {
      ref: makeRef("summary", "sum-lead-old", "urn:factory:evidence:WorkSummary:1"),
      role: "lead",
      origin: "outline",
      text: "Initial lead outline.",
      coversThrough: 4,
      createdAt: "2026-12-22T10:04:30.000Z",
    },
    {
      ref: makeRef("summary", "sum-lead-latest", "urn:factory:evidence:WorkSummary:1"),
      role: "lead",
      origin: "run_result",
      text: "Completed standing fold and initial checks.",
      coversThrough: 8,
      createdAt: "2026-12-22T10:10:00.000Z",
    },
    // Newer validator summary must not override the newest lead summary
    {
      ref: makeRef("summary", "sum-validator", "urn:factory:evidence:WorkSummary:1", SENSITIVE_LABELS),
      role: "validator",
      origin: "run_result",
      text: "Validator checked standing rules.",
      coversThrough: 9,
      createdAt: "2026-12-22T10:15:00.000Z",
    },
  ];

  const spend: SpendRollup = {
    projectId: PROJECT_ID,
    rootItemId: ITEM_ID,
    asOfCursor: "cur-1",
    scope: "own",
    includedItemIds: [ITEM_ID],
    byItem: [
      {
        itemId: ITEM_ID,
        totalsByCurrency: [{ total: { amount: "1.25", currency: "USD" }, measurementQuality: "measured" }],
        quantitiesByUnit: [{ unit: "tokens", quantity: 1500, measurementQuality: "measured" }],
      },
    ],
    totalsByCurrency: [{ total: { amount: "1.25", currency: "USD" }, measurementQuality: "measured" }],
    quantitiesByUnit: [{ unit: "tokens", quantity: 1500, measurementQuality: "measured" }],
    estimatedComponents: [],
    unavailableComponents: [],
    completeness: "complete",
    gaps: [],
    evidenceRefs: ["ev-cur-dec"],
  };

  const baseInput: Omit<BriefingInput, "depth"> = {
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-9",
    status: "delivered",
    entries,
    citations: [OWNER_CITATION, confirmCitation],
    summaries,
    approvals: [
      {
        ref: makeRef("approval", "appr-ship", "urn:factory:security:ApprovalScope:1"),
        state: "approved",
        subject: "ship",
        actor: OWNER_ACTOR,
        decidedAt: LATER,
        citationId: confirmCitation.citationId,
      },
    ],
    openThreads: [makeRef("ask", "ask-1", "urn:factory:common:Text:1")],
    openSteers: [makeRef("message", "steer-1", "urn:factory:common:Text:1")],
    humanSteps: [
      { ref: makeRef("human_step", "hs-open", "urn:factory:human-desk:HumanStepView:1"), open: true },
      { ref: makeRef("human_step", "hs-closed", "urn:factory:human-desk:HumanStepView:1"), open: false },
    ],
    linkedItems: [{ itemId: LINKED_ITEM_ID, kind: "revisits" }],
    adrRefs: [makeRef("adr", "adr-35", "urn:factory:common:Text:1")],
    knowledgeRefs: [makeRef("knowledge", "kn-1", "urn:factory:common:Text:1")],
    pullRequestRefs: [makeRef("pull_request", "pr-112", "urn:factory:common:Text:1")],
    artifactRefs: [makeRef("artifact", "art-1", "urn:factory:common:Text:1")],
    sessionRefs: [makeRef("session", "ses-1", "urn:factory:common:Text:1")],
    transcriptAvailability: [
      { sessionId: "ses-1", status: "available" },
      { sessionId: "ses-2", status: "expired", expiredAt: NOW },
      { sessionId: "ses-3", status: "quarantined" },
      { sessionId: "ses-4", status: "redacted" },
    ],
    spend,
  };

  const cases: readonly {
    readonly depth: BriefingDepth;
    readonly expectedBudget: number;
    readonly expectedEntryIds: readonly string[];
    readonly expectedHumanStepIds: readonly string[];
    readonly expectedDecisionRefIds: readonly string[];
    readonly hasDecisionArtifacts: boolean;
    readonly hasFullHistory: boolean;
  }[] = [
    {
      depth: "summary",
      expectedBudget: 16 * 1024,
      expectedEntryIds: ["ev-disputed-claim", "ev-disputing-corr", "ev-post-summary"],
      expectedHumanStepIds: ["hs-open"],
      expectedDecisionRefIds: [],
      hasDecisionArtifacts: false,
      hasFullHistory: false,
    },
    {
      depth: "decisions",
      expectedBudget: 64 * 1024,
      expectedEntryIds: ["ev-cur-dec", "ev-interp", "ev-disputed-claim", "ev-disputing-corr", "ev-post-summary"],
      expectedHumanStepIds: ["hs-open", "hs-closed"],
      expectedDecisionRefIds: ["ev-cur-dec"],
      hasDecisionArtifacts: true,
      hasFullHistory: false,
    },
    {
      depth: "full",
      expectedBudget: 256 * 1024,
      expectedEntryIds: [
        "ev-old-dec",
        "ev-cur-dec",
        "ev-owner-confirm",
        "ev-interp",
        "ev-disputed-claim",
        "ev-disputing-corr",
        "ev-checkin-1",
        "ev-claim-unverified",
        "ev-post-summary",
      ],
      expectedHumanStepIds: ["hs-open", "hs-closed"],
      expectedDecisionRefIds: ["ev-cur-dec"],
      hasDecisionArtifacts: true,
      hasFullHistory: true,
    },
  ];

  assert.ok(validateProjectId(PROJECT_ID));

  for (const row of cases) {
    const selected = selectBriefing({ ...baseInput, depth: row.depth });
    assert.equal(selected.ok, true, `selectBriefing should succeed for depth=${row.depth}`);
    if (!selected.ok) continue;

    assert.equal(selected.value.budgetBytes, row.expectedBudget);
    assert.equal(BRIEFING_BUDGET_BYTES[row.depth], row.expectedBudget);
    assert.equal(selected.value.byteLength, Buffer.byteLength(JSON.stringify(selected.value.context), "utf8"));
    assert.ok(selected.value.byteLength <= row.expectedBudget);
    assert.deepEqual(selected.value.context.omitted, []);

    assert.equal(selected.value.context.latestSummary?.ref.id, "sum-lead-latest");
    assert.equal(selected.value.context.latestSummary?.entriesSince, 1);

    assert.deepEqual(
      selected.value.context.entries.map((e) => e.ref.id),
      row.expectedEntryIds,
      `entries for depth=${row.depth}`,
    );
    assert.deepEqual(
      selected.value.context.humanSteps.map((r) => r.id),
      row.expectedHumanStepIds,
      `humanSteps for depth=${row.depth}`,
    );
    assert.deepEqual(
      selected.value.context.decisions.map((r) => r.id),
      row.expectedDecisionRefIds,
      `decisions refs for depth=${row.depth}`,
    );

    assert.equal(selected.value.context.openThreads.length, 1);
    assert.equal(selected.value.context.openSteers.length, 1);
    assert.equal(selected.value.context.approvals.length, 1);
    assert.equal(selected.value.context.linkedItems.length, 1);
    assert.equal(selected.value.context.spend?.rootItemId, ITEM_ID);

    assert.equal(selected.value.context.adrRefs.length, row.hasDecisionArtifacts ? 1 : 0);
    assert.equal(selected.value.context.knowledgeRefs.length, row.hasDecisionArtifacts ? 1 : 0);
    assert.equal(selected.value.context.pullRequestRefs.length, row.hasDecisionArtifacts ? 1 : 0);
    assert.equal(selected.value.context.artifactRefs.length, row.hasDecisionArtifacts ? 1 : 0);

    assert.equal(selected.value.context.sessionRefs.length, row.hasFullHistory ? 1 : 0);
    assert.equal(selected.value.context.summaryRefs.length, row.hasFullHistory ? 3 : 0);
    assert.equal(selected.value.context.transcriptAvailability.length, row.hasFullHistory ? 4 : 0);
    assert.deepEqual(
      selected.value.context.checkIns.map((r) => r.id),
      row.hasFullHistory ? ["ev-checkin-1"] : [],
    );
    assert.deepEqual(
      selected.value.context.timelineRefs.map((r) => r.id),
      row.hasFullHistory
        ? ["ev-owner-confirm", "ev-disputed-claim", "ev-checkin-1", "ev-claim-unverified", "ev-post-summary"]
        : [],
    );

    if (row.depth !== "summary") {
      const confirmedDec = selected.value.context.entries.find((e) => e.ref.id === "ev-cur-dec");
      assert.ok(confirmedDec !== undefined);
      assert.equal(confirmedDec.standing, "user_confirmed");
      assert.equal(confirmedDec.rationale, "Preserves append-only history.");
      assert.deepEqual(confirmedDec.confirmedBy, {
        entryId: "ev-owner-confirm",
        actor: OWNER_ACTOR,
        at: "2026-12-22T10:02:00.000Z",
        citationId: "cit-confirm-1",
        quote: "keep append-only standings",
      });

      const interp = selected.value.context.entries.find((e) => e.ref.id === "ev-interp");
      assert.ok(interp !== undefined);
      assert.equal(interp.citationId, OWNER_CITATION.citationId);
      assert.equal(interp.quote, "Ship only after tests pass.");
    }

    const postSummary = selected.value.context.entries.find((e) => e.ref.id === "ev-post-summary");
    assert.ok(postSummary !== undefined);
    assert.equal(postSummary.standing, "pending");
    assert.equal(postSummary.rationale, "Avoids scanning older partitions.");

    const joined = mergeLabelsForTest(selected.value.selectedLabels);
    // Only full depth selects sum-validator (which carries SENSITIVE_LABELS).
    assert.equal(joined.sensitive, row.hasFullHistory);
    // Every depth selects ev-post-summary (which carries UNTRUSTED_LABELS).
    assert.equal(joined.untrusted, true);

    const assembled = assembleBriefing(selected.value, joined);
    assert.equal(assembled.ok, true, `assembleBriefing should succeed for depth=${row.depth}`);
    if (!assembled.ok) continue;
    assert.equal(validateWorkContext(assembled.value), true);
    assert.deepEqual(
      checkRules(assembled.value, {
        projectId: PROJECT_ID,
        schemaId: "urn:factory:evidence:WorkContext:1",
      }),
      [],
    );
  }
});

// Why: when a briefing exceeds its depth's byte budget, selectBriefing must shrink in strict
// order (1. oldest timeline entries, 2. oldest superseded/refuted entries, 3. latestSummary
// paragraphs from the end keeping paragraph 1, 4. oldest non-owner decisions turned into
// decision references without inline text) and report exact omission counts.
test("selectBriefing shrinks over-budget briefings in fixed four-step order and updates timelineRefs, checkIns, and decisions", () => {
  const pad = (ch: string, len = 3000): string => ch.repeat(len);

  const tl1: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-tl-1"),
    position: 1,
    observedAt: NOW,
    producer: SERVICE_ACTOR,
    body: {
      variant: "fact",
      statement: `Timeline fact 1 ${pad("t")}`,
      factType: "check_in.reported",
      subjectId: "trig-1",
      evidence: [],
    },
  };
  const tl2: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-tl-2"),
    position: 2,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "claim",
      statement: `Timeline claim 2 ${pad("u")}`,
      basis: { variant: "unverified", verifyBy: "Check logs" },
      evidence: [],
    },
  };
  const sup1: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-sup-1"),
    position: 3,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Old superseded decision ${pad("s")}`,
      rationale: "Initial draft.",
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-s1") }],
    },
  };
  const decRep1: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-dec-rep-1"),
    position: 4,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Reported decision 1 ${pad("d", 2000)}`,
      rationale: pad("r", 1600),
      basis: { variant: "reported" },
      follows: { entryId: "ev-sup-1", relation: "replaces" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-d1") }],
    },
  };
  const ref2Claim: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-ref-2"),
    position: 5,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "claim",
      statement: `Refuted claim ${pad("f")}`,
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-f2") }],
    },
  };
  const ownerRefuteFollowUp: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-owner-refute"),
    position: 6,
    observedAt: LATER,
    producer: OWNER_ACTOR,
    body: {
      variant: "correction",
      statement: "Owner rejects claim.",
      reason: "Measured otherwise.",
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      follows: { entryId: "ev-ref-2", relation: "refutes" },
      evidence: [],
    },
  };
  const decRep2: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-dec-rep-2"),
    position: 7,
    observedAt: LATER,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Reported decision 2 ${pad("e", 2800)}`,
      rationale: pad("q", 1800),
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-d2") }],
    },
  };
  const decRep3: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-dec-rep-3"),
    position: 8,
    observedAt: LATER,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Reported decision 3 ${pad("g", 2800)}`,
      rationale: pad("h", 1800),
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-d3") }],
    },
  };
  const decRep4: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-dec-rep-4"),
    position: 9,
    observedAt: LATER,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Reported decision 4 ${pad("j", 2800)}`,
      rationale: pad("w", 1800),
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-d4") }],
    },
  };
  const decOwner: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-dec-owner"),
    position: 10,
    observedAt: LATER,
    producer: OWNER_ACTOR,
    body: {
      variant: "decision",
      statement: "Owner-confirmed decision stays inline.",
      rationale: "Pinned by owner.",
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      evidence: [],
    },
  };

  const para1 = "Lead conclusion paragraph.";
  const para2 = `Second paragraph ${pad("p", 3000)}`;
  const para3 = `Third paragraph ${pad("m", 3000)}`;

  const makeSummary = (text: string): BriefingSummaryInput => ({
    ref: makeRef("summary", "sum-1", "urn:factory:evidence:WorkSummary:1"),
    role: "lead",
    origin: "run_result",
    text,
    coversThrough: 0,
    createdAt: NOW,
  });

  // Row A: ~19.8 KiB -> dropping oldest timeline entry (ev-tl-1) fits under 16 KiB; ev-tl-2 stays.
  const rowA = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-a",
    depth: "summary",
    status: "in_progress",
    entries: [tl1, tl2, sup1, decRep1, decOwner],
    citations: [OWNER_CITATION],
    summaries: [makeSummary(`${para1}\n\n${para2}`)],
  });
  assert.equal(rowA.ok, true);
  if (rowA.ok) {
    assert.ok(rowA.value.byteLength <= BRIEFING_BUDGET_BYTES.summary);
    assert.deepEqual(rowA.value.context.omitted, [{ section: "timeline", count: 1 }]);
    assert.equal(
      rowA.value.context.entries.some((e) => e.ref.id === "ev-tl-1"),
      false,
    );
    assert.equal(
      rowA.value.context.entries.some((e) => e.ref.id === "ev-tl-2"),
      true,
    );
    assert.equal(
      rowA.value.context.entries.some((e) => e.ref.id === "ev-sup-1"),
      true,
    );
    assert.equal(rowA.value.context.latestSummary?.text, `${para1}\n\n${para2}`);
  }

  // Row B: drops both timeline entries (2), then oldest superseded entry (ev-sup-1), keeping ev-ref-2 and all 3 paragraphs.
  const rowB = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-b",
    depth: "summary",
    status: "in_progress",
    entries: [tl1, tl2, sup1, decRep1, ref2Claim, decOwner],
    followUps: [ownerRefuteFollowUp],
    citations: [OWNER_CITATION],
    summaries: [makeSummary(`${para1}\n\n${para2}\n\n${para3}`)],
  });
  assert.equal(rowB.ok, true);
  if (rowB.ok) {
    assert.ok(rowB.value.byteLength <= BRIEFING_BUDGET_BYTES.summary);
    assert.deepEqual(rowB.value.context.omitted, [
      { section: "timeline", count: 2 },
      { section: "superseded", count: 1 },
    ]);
    assert.equal(
      rowB.value.context.entries.some((e) => e.ref.id === "ev-sup-1"),
      false,
    );
    assert.equal(
      rowB.value.context.entries.some((e) => e.ref.id === "ev-ref-2"),
      true,
    );
    assert.equal(rowB.value.context.latestSummary?.text, `${para1}\n\n${para2}\n\n${para3}`);
  }

  // Row C: drops timeline (2), superseded+refuted (2), then cuts para3 at paragraph boundary, keeping para1+para2 and decRep1+decRep2 inline.
  const rowC = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-c",
    depth: "summary",
    status: "in_progress",
    entries: [tl1, tl2, sup1, decRep1, ref2Claim, decRep2, decOwner],
    followUps: [ownerRefuteFollowUp],
    citations: [OWNER_CITATION],
    summaries: [makeSummary(`${para1}\n\n${para2}\n\n${para3}`)],
  });
  assert.equal(rowC.ok, true);
  if (rowC.ok) {
    assert.ok(rowC.value.byteLength <= BRIEFING_BUDGET_BYTES.summary);
    assert.deepEqual(rowC.value.context.omitted, [
      { section: "timeline", count: 2 },
      { section: "superseded", count: 2 },
      { section: "latestSummary", count: 1 },
    ]);
    assert.equal(rowC.value.context.latestSummary?.text, `${para1}\n\n${para2}`);
    assert.equal(
      rowC.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-1"),
      true,
    );
    assert.equal(
      rowC.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-2"),
      true,
    );
  }

  // Row D: drops timeline (2), superseded+refuted (2), cuts para3 and para2 leaving para1 (2),
  // and turns the two oldest reported decisions (ev-dec-rep-1, ev-dec-rep-2) into references in
  // context.decisions without inline text while keeping newer reported and owner decisions inline.
  const rowD = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-d",
    depth: "summary",
    status: "in_progress",
    entries: [tl1, tl2, sup1, decRep1, ref2Claim, decRep2, decRep3, decRep4, decOwner],
    followUps: [ownerRefuteFollowUp],
    citations: [OWNER_CITATION],
    summaries: [makeSummary(`${para1}\n\n${para2}\n\n${para3}`)],
  });
  assert.equal(rowD.ok, true);
  if (rowD.ok) {
    assert.ok(rowD.value.byteLength <= BRIEFING_BUDGET_BYTES.summary);
    assert.equal(rowD.value.byteLength, Buffer.byteLength(JSON.stringify(rowD.value.context), "utf8"));
    assert.deepEqual(rowD.value.context.omitted, [
      { section: "timeline", count: 2 },
      { section: "superseded", count: 2 },
      { section: "latestSummary", count: 2 },
      { section: "decisions", count: 2 },
    ]);
    assert.equal(rowD.value.context.latestSummary?.text, para1);
    assert.equal(
      rowD.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-1"),
      false,
    );
    assert.equal(
      rowD.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-2"),
      false,
    );
    assert.deepEqual(
      rowD.value.context.decisions.map((r) => r.id),
      ["ev-dec-rep-1", "ev-dec-rep-2"],
    );
    assert.equal(
      rowD.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-3"),
      true,
    );
    assert.equal(
      rowD.value.context.entries.some((e) => e.ref.id === "ev-dec-rep-4"),
      true,
    );
    assert.equal(
      rowD.value.context.entries.some((e) => e.ref.id === "ev-dec-owner"),
      true,
    );

    const assembledD = assembleBriefing(rowD.value, mergeLabelsForTest(rowD.value.selectedLabels));
    assert.equal(assembledD.ok, true);
    if (assembledD.ok) {
      assert.equal(validateWorkContext(assembledD.value), true);
      assert.deepEqual(checkRules(assembledD.value, { projectId: PROJECT_ID }), []);
    }
  }

  // Row E: full depth exceeding 256 KiB drops oldest timeline entries from entries, timelineRefs, and checkIns together.
  const manyTimeline: BriefingEntryInput[] = Array.from({ length: 75 }, (_, idx) => ({
    ref: makeRef("ledger_entry", `ev-bulk-${idx + 1}`),
    position: idx + 1,
    observedAt: NOW,
    producer: SERVICE_ACTOR,
    body: {
      variant: "fact",
      statement: `Check-in bulk ${idx + 1} ${pad("k", 3500)}`,
      factType: "check_in.reported",
      subjectId: `trig-${idx + 1}`,
      evidence: [],
    },
  }));
  const rowE = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-e",
    depth: "full",
    status: "in_progress",
    entries: manyTimeline,
  });
  assert.equal(rowE.ok, true);
  if (rowE.ok) {
    assert.ok(rowE.value.byteLength <= BRIEFING_BUDGET_BYTES.full);
    assert.equal(rowE.value.byteLength, Buffer.byteLength(JSON.stringify(rowE.value.context), "utf8"));
    assert.equal(rowE.value.context.omitted.length, 1);
    assert.equal(rowE.value.context.omitted[0]?.section, "timeline");
    const droppedCount = rowE.value.context.omitted[0]?.count ?? 0;
    assert.ok(droppedCount > 0);
    assert.equal(rowE.value.context.entries.length, 75 - droppedCount);
    assert.deepEqual(
      rowE.value.context.timelineRefs.map((r) => r.id),
      rowE.value.context.entries.map((e) => e.ref.id),
    );
    assert.deepEqual(
      rowE.value.context.checkIns.map((r) => r.id),
      rowE.value.context.entries.map((e) => e.ref.id),
    );
    assert.equal(rowE.value.context.entries[0]?.ref.id, `ev-bulk-${droppedCount + 1}`);
  }
});

// Why: selectBriefing must fail closed on paraphrased quotes against resolved citations,
// non-machine-scope uses of _instance citations, cross-project references, mismatched instances,
// invalid transcript expiry even at summary depth, and duplicate keys, while accepting valid
// machine-scope decisions citing _instance.
test("selectBriefing fails closed on invalid quotes, out-of-scope _instance citations, cross-project refs, and bad inputs", () => {
  const instanceCitation: Citation = {
    ...OWNER_CITATION,
    citationId: "cit-inst-1",
    projectId: "_instance",
    text: "Pin runtime per machine.",
    textDigest: DIGEST_A,
  };

  // Valid machine-scope decision citing _instance passes.
  const validMachineDecision = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    citations: [instanceCitation],
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-machine-dec"),
        position: 1,
        observedAt: NOW,
        producer: OWNER_ACTOR,
        machineScope: true,
        body: {
          variant: "decision",
          statement: "Pin machine runtime.",
          rationale: "Host-level safety.",
          basis: { variant: "owner", citationId: instanceCitation.citationId },
          evidence: [],
        },
      },
    ],
  });
  assert.equal(validMachineDecision.ok, true);
  if (validMachineDecision.ok) {
    const assembled = assembleBriefing(validMachineDecision.value, CLEAN_LABELS);
    assert.equal(assembled.ok, true);
  }

  // Paraphrased interpretation quote against resolved citation must fail closed.
  const badInterpQuote = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    citations: [OWNER_CITATION],
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-bad-quote"),
        position: 1,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "interpretation",
          statement: "Paraphrased owner words.",
          basis: { variant: "reported" },
          citationId: OWNER_CITATION.citationId,
          quote: "Ship once tests are green.",
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
        },
      },
    ],
  });
  assert.equal(badInterpQuote.ok, false);

  // Reported non-machine-scope decision citing _instance in evidence must fail closed.
  const badInstanceUse = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    citations: [instanceCitation],
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-bad-inst"),
        position: 1,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "decision",
          statement: "Project decision borrowing instance citation.",
          rationale: "Not machine-scoped.",
          basis: { variant: "reported" },
          evidence: [{ variant: "citation", citationId: instanceCitation.citationId }],
        },
      },
    ],
  });
  assert.equal(badInstanceUse.ok, false);

  // Expired transcript missing expiredAt fails closed even at summary depth (where transcripts are not emitted).
  const badTranscriptAtSummary = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "summary",
    status: "delivered",
    transcriptAvailability: [{ sessionId: "ses-1", status: "expired" }],
  });
  assert.equal(badTranscriptAtSummary.ok, false);

  // Cross-project reference fails closed.
  const foreignRef: Ref = {
    projectId: OTHER_PROJECT_ID,
    kind: "ask",
    id: "ask-foreign",
    schemaId: "urn:factory:common:Text:1",
    labels: CLEAN_LABELS,
    provenanceRef: "prov-1",
  };
  const crossProject = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "summary",
    status: "in_progress",
    openThreads: [foreignRef],
  });
  assert.equal(crossProject.ok, false);
  if (!crossProject.ok) assert.equal(crossProject.error.rule, "cross_project_reference");

  // Mismatched instanceId across entries and approvals fails closed.
  const wrongInstance = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "summary",
    status: "in_progress",
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-1"),
        position: 1,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "claim",
          statement: "Run claim.",
          basis: { variant: "unverified", verifyBy: "CI" },
          evidence: [],
        },
      },
    ],
    approvals: [
      {
        ref: makeRef("approval", "appr-other-inst", "urn:factory:security:ApprovalScope:1"),
        state: "approved",
        subject: "ship",
        actor: OTHER_INSTANCE_OWNER_ACTOR,
      },
    ],
  });
  assert.equal(wrongInstance.ok, false);
  if (!wrongInstance.ok) assert.equal(wrongInstance.error.rule, "instance_mismatch");

  // Duplicate ledger position fails closed.
  const duplicatePos = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "full",
    status: "in_progress",
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-a"),
        position: 4,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: { variant: "claim", statement: "A", basis: { variant: "unverified", verifyBy: "CI" }, evidence: [] },
      },
      {
        ref: makeRef("ledger_entry", "ev-b"),
        position: 4,
        observedAt: LATER,
        producer: RUN_ACTOR,
        body: { variant: "claim", statement: "B", basis: { variant: "unverified", verifyBy: "CI" }, evidence: [] },
      },
    ],
  });
  assert.equal(duplicatePos.ok, false);
  if (!duplicatePos.ok) assert.equal(duplicatePos.error.rule, "duplicate_key");

  // assembleBriefing refuses top-level labels that drop a confirming follow-up's label,
  // while dropped/unselected entries do not taint selectedLabels.
  const sensitiveConfirmCitation: Citation = {
    ...OWNER_CITATION,
    citationId: "cit-sens-confirm",
    labels: SENSITIVE_LABELS,
  };
  const withOffItemConfirm = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    citations: [sensitiveConfirmCitation],
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-clean-dec"),
        position: 1,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "decision",
          statement: "Clean decision confirmed by sensitive owner prompt.",
          rationale: "Needs confirmation retention.",
          basis: { variant: "reported" },
          evidence: [{ variant: "object", ref: makeRef("artifact", "art-clean") }],
        },
      },
      // Untrusted timeline claim excluded at decisions depth must not taint selectedLabels.
      {
        ref: makeRef("ledger_entry", "ev-unselected-tl", "urn:factory:evidence:EvidenceBody:1", UNTRUSTED_LABELS),
        position: 2,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "claim",
          statement: "Excluded timeline claim.",
          basis: { variant: "unverified", verifyBy: "Later" },
          evidence: [],
        },
      },
    ],
    followUps: [
      {
        ref: makeRef("ledger_entry", "ev-off-item-confirm", "urn:factory:evidence:EvidenceBody:1", SENSITIVE_LABELS),
        position: 3,
        observedAt: LATER,
        producer: OWNER_ACTOR,
        body: {
          variant: "claim",
          statement: "Confirmed.",
          basis: { variant: "owner", citationId: sensitiveConfirmCitation.citationId },
          follows: { entryId: "ev-clean-dec", relation: "confirms" },
          evidence: [],
        },
      },
    ],
  });
  assert.equal(withOffItemConfirm.ok, true);
  if (withOffItemConfirm.ok) {
    const joined = mergeLabelsForTest(withOffItemConfirm.value.selectedLabels);
    assert.equal(joined.sensitive, true);
    assert.equal(joined.untrusted, false);

    const droppedAssemble = assembleBriefing(withOffItemConfirm.value, CLEAN_LABELS);
    assert.equal(droppedAssemble.ok, false);
    if (!droppedAssemble.ok) assert.equal(droppedAssemble.error.rule, "labels_not_retained");

    const validAssemble = assembleBriefing(withOffItemConfirm.value, SENSITIVE_LABELS);
    assert.equal(validAssemble.ok, true);
  }

  // An interpretation or citation evidence item whose citation is missing (e.g. unresolved or
  // hidden by quarantine) must fail closed rather than emit an unverified quote or drop labels.
  const missingCitation = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "decisions",
    status: "in_progress",
    citations: [],
    entries: [
      {
        ref: makeRef("ledger_entry", "ev-missing-cit"),
        position: 1,
        observedAt: NOW,
        producer: RUN_ACTOR,
        body: {
          variant: "interpretation",
          statement: "Quotes a missing citation.",
          basis: { variant: "reported" },
          citationId: "cit-quarantined",
          quote: "secret or missing words",
          evidence: [{ variant: "citation", citationId: "cit-quarantined" }],
        },
      },
    ],
  });
  assert.equal(missingCitation.ok, false);

  const missingApprovalCitation = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-1",
    depth: "summary",
    status: "in_progress",
    citations: [],
    approvals: [
      {
        ref: makeRef("approval", "appr-missing-cit", "urn:factory:security:ApprovalScope:1"),
        state: "approved",
        subject: "ship",
        actor: OWNER_ACTOR,
        decidedAt: NOW,
        citationId: "cit-missing",
      },
    ],
  });
  assert.equal(missingApprovalCitation.ok, false);
});

// Why: owner-confirmed decisions (both owner-authored and agent-authored then confirmed by the
// owner), unresolved disputes, open threads, open human steps, and approvals must never be cut
// even when they alone exceed the smallest 16 KiB summary budget; non-lead summaries provide the
// fallback latestSummary when no lead summary exists; and accepted suggestions carry confirmedBy.
test("owner-confirmed decisions and protected items survive the smallest budget, non-lead summaries fall back, and accepted suggestions carry confirmedBy", () => {
  const pad = (ch: string, len = 3400): string => ch.repeat(len);

  // 3 owner-authored decisions + 2 agent-authored decisions confirmed by owner -> ~21 KiB (> 16 KiB alone)
  const ownerBornDecisions: BriefingEntryInput[] = [1, 2, 3].map((n) => ({
    ref: makeRef("ledger_entry", `ev-owner-dec-${n}`),
    position: n,
    observedAt: NOW,
    producer: OWNER_ACTOR,
    body: {
      variant: "decision",
      statement: `Owner decision ${n} ${pad("o", 2200)}`,
      rationale: `Owner rationale ${n} ${pad("r", 1400)}`,
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      evidence: [],
    },
  }));

  const agentConfirmedDecisions: BriefingEntryInput[] = [4, 5].map((n) => ({
    ref: makeRef("ledger_entry", `ev-agent-confirmed-${n}`),
    position: n,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Agent decision ${n} ${pad("a", 2200)}`,
      rationale: `Agent rationale ${n} ${pad("b", 1400)}`,
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", `art-${n}`) }],
    },
  }));

  const ownerConfirmations: BriefingEntryInput[] = [4, 5].map((n, idx) => ({
    ref: makeRef("ledger_entry", `ev-confirm-${n}`),
    position: 20 + idx,
    observedAt: LATER,
    producer: OWNER_ACTOR,
    body: {
      variant: "claim",
      statement: `Confirm decision ${n}.`,
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      follows: { entryId: `ev-agent-confirmed-${n}`, relation: "confirms" },
      evidence: [],
    },
  }));

  const disputedTarget: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-disputed-target"),
    position: 6,
    observedAt: NOW,
    producer: SERVICE_ACTOR,
    body: {
      variant: "claim",
      statement: "Service benchmark claim.",
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-bench") }],
    },
  };
  const disputingAgent: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-disputing-agent"),
    position: 7,
    observedAt: LATER,
    producer: RUN_ACTOR,
    body: {
      variant: "correction",
      statement: "Agent observed regression.",
      reason: "Reproduced locally.",
      basis: { variant: "reported" },
      follows: { entryId: "ev-disputed-target", relation: "refutes" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-repro") }],
    },
  };

  const acceptedSuggestion: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-suggestion"),
    position: 8,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "suggestion",
      statement: "Cache compiled validators.",
      reason: "Avoids repeated compilation.",
      evidence: [],
    },
  };
  const acceptSuggestionFollowUp: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-accept-suggestion"),
    position: 22,
    observedAt: LATER,
    producer: OWNER_ACTOR,
    body: {
      variant: "claim",
      statement: "Accept suggestion.",
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      follows: { entryId: "ev-suggestion", relation: "confirms" },
      evidence: [],
    },
  };

  const cuttableReportedDecision: BriefingEntryInput = {
    ref: makeRef("ledger_entry", "ev-cuttable-dec"),
    position: 9,
    observedAt: NOW,
    producer: RUN_ACTOR,
    body: {
      variant: "decision",
      statement: `Cuttable reported decision ${pad("c", 1500)}`,
      rationale: "Unconfirmed agent choice.",
      basis: { variant: "reported" },
      evidence: [{ variant: "object", ref: makeRef("artifact", "art-cut") }],
    },
  };

  // Only non-lead summaries exist -> newest non-lead summary becomes latestSummary.
  const nonLeadSummaries: BriefingSummaryInput[] = [
    {
      ref: makeRef("summary", "sum-researcher", "urn:factory:evidence:WorkSummary:1"),
      role: "researcher",
      origin: "outline",
      text: "Early research notes.",
      coversThrough: 0,
      createdAt: NOW,
    },
    {
      ref: makeRef("summary", "sum-validator-newest", "urn:factory:evidence:WorkSummary:1"),
      role: "validator",
      origin: "run_result",
      text: `Validator headline.\n\nValidator detail ${pad("v", 2000)}`,
      coversThrough: 0,
      createdAt: LATER,
    },
  ];

  // Check accepted suggestion carries confirmedBy at full depth when under budget.
  const fullCheck = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-full-sug",
    depth: "full",
    status: "in_progress",
    citations: [OWNER_CITATION],
    entries: [acceptedSuggestion],
    followUps: [acceptSuggestionFollowUp],
  });
  assert.equal(fullCheck.ok, true);
  if (fullCheck.ok) {
    const sug = fullCheck.value.context.entries[0];
    assert.equal(sug?.standing, "accepted");
    assert.equal(sug?.confirmedBy?.entryId, "ev-accept-suggestion");
    assert.equal(sug?.confirmedBy?.quote, OWNER_CITATION.text);
    const assembledSug = assembleBriefing(fullCheck.value, CLEAN_LABELS);
    assert.equal(assembledSug.ok, true);
  }

  // Smallest budget (summary: 16 KiB): all cuttable items are cut, while all 5 owner-confirmed
  // decisions, both dispute entries, open threads, open human steps, and approvals survive intact.
  const overSmallestBudget = selectBriefing({
    projectId: PROJECT_ID,
    itemRef: ITEM_ID,
    asOfRevision: "rev-over",
    depth: "summary",
    status: "in_progress",
    citations: [OWNER_CITATION],
    entries: [
      ...ownerBornDecisions,
      ...agentConfirmedDecisions,
      disputedTarget,
      disputingAgent,
      acceptedSuggestion,
      cuttableReportedDecision,
    ],
    followUps: [...ownerConfirmations, acceptSuggestionFollowUp],
    summaries: nonLeadSummaries,
    openThreads: [makeRef("ask", "ask-keep", "urn:factory:common:Text:1")],
    humanSteps: [{ ref: makeRef("human_step", "hs-keep", "urn:factory:human-desk:HumanStepView:1"), open: true }],
    approvals: [
      {
        ref: makeRef("approval", "appr-keep", "urn:factory:security:ApprovalScope:1"),
        state: "pending",
        subject: "ship",
      },
    ],
  });
  assert.equal(overSmallestBudget.ok, true);
  if (overSmallestBudget.ok) {
    assert.ok(overSmallestBudget.value.byteLength > BRIEFING_BUDGET_BYTES.summary);
    assert.equal(overSmallestBudget.value.context.latestSummary?.ref.id, "sum-validator-newest");
    assert.equal(overSmallestBudget.value.context.latestSummary?.text, "Validator headline.");
    assert.deepEqual(overSmallestBudget.value.context.omitted, [
      { section: "timeline", count: 1 },
      { section: "latestSummary", count: 1 },
      { section: "decisions", count: 1 },
    ]);
    assert.deepEqual(
      overSmallestBudget.value.context.entries.map((e) => e.ref.id),
      [
        "ev-owner-dec-1",
        "ev-owner-dec-2",
        "ev-owner-dec-3",
        "ev-agent-confirmed-4",
        "ev-agent-confirmed-5",
        "ev-disputed-target",
        "ev-disputing-agent",
      ],
    );
    assert.deepEqual(
      overSmallestBudget.value.context.decisions.map((r) => r.id),
      ["ev-cuttable-dec"],
    );
    assert.equal(overSmallestBudget.value.context.openThreads.length, 1);
    assert.equal(overSmallestBudget.value.context.humanSteps.length, 1);
    assert.equal(overSmallestBudget.value.context.approvals.length, 1);

    const assembled = assembleBriefing(
      overSmallestBudget.value,
      mergeLabelsForTest(overSmallestBudget.value.selectedLabels),
    );
    assert.equal(assembled.ok, true);
    if (assembled.ok) {
      assert.equal(validateWorkContext(assembled.value), true);
      assert.deepEqual(checkRules(assembled.value, { projectId: PROJECT_ID }), []);
    }
  }
});
