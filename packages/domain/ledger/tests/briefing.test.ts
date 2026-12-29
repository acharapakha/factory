// Black-box tests for work-context briefing selection, depths, budgets, omission order,
// protected survival, shuffle invariance, Unicode limits, label retention, and fail-closed inputs.

import { describe, expect, it } from "bun:test";
import {
  type ActorRef,
  type Citation,
  checkRules,
  type EvidenceBody,
  type ItemId,
  type Labels,
  type Ref,
  type SpendRollup,
  validateItemId,
  validateWorkContext,
} from "@acharapakha/factory-contracts";
import {
  assembleBriefing,
  BRIEFING_BUDGET_BYTES,
  type BriefApproval,
  type BriefingDepth,
  type BriefingEntryInput,
  type BriefingInput,
  type BriefingSummaryInput,
  selectBriefing,
} from "@acharapakha/factory-domain/ledger";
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

const ITEM_ID = "item-alpha" as ItemId;
const LINKED_ITEM_ID = "item-beta" as ItemId;
if (!(validateItemId(ITEM_ID) && validateItemId(LINKED_ITEM_ID))) expect.unreachable();
const SENS: Labels = { sensitive: true, untrusted: false, sSources: ["prov-sensitive-1"], uSources: [] };
const BODY_SCHEMA = "urn:factory:evidence:EvidenceBody:1";
const TEXT_SCHEMA = "urn:factory:common:Text:1";
const SUM_SCHEMA = "urn:factory:evidence:WorkSummary:1";
const APPR_SCHEMA = "urn:factory:security:ApprovalScope:1";
const STEP_SCHEMA = "urn:factory:human-desk:HumanStepView:1";

const refOf = (kind: string, id: string, schemaId = BODY_SCHEMA, labels = CLEAN_LABELS): Ref => ({
  projectId: PROJECT_ID,
  kind,
  id,
  schemaId,
  labels,
  provenanceRef: "prov-1",
});
const textRef = (kind: string, id: string): Ref => refOf(kind, id, TEXT_SCHEMA);

function mergeLabels(list: readonly Labels[]): Labels {
  const s = [...new Set(list.flatMap((l) => l.sSources))].sort();
  const u = [...new Set(list.flatMap((l) => l.uSources))].sort();
  return { sensitive: s.length > 0, untrusted: u.length > 0, sSources: s, uSources: u };
}

const spendOf = (scope: SpendRollup["scope"], extraItems: ItemId[] = []): SpendRollup => ({
  projectId: PROJECT_ID,
  rootItemId: ITEM_ID,
  asOfCursor: "cur-1",
  scope,
  includedItemIds: [ITEM_ID, ...extraItems],
  byItem: [{ itemId: ITEM_ID, totalsByCurrency: [], quantitiesByUnit: [] }],
  totalsByCurrency: [],
  quantitiesByUnit: [],
  estimatedComponents: [],
  unavailableComponents: [],
  completeness: "complete",
  gaps: [],
  evidenceRefs: scope === "own" ? ["ev-cur-dec"] : [],
});

const baseInput = (overrides: Partial<BriefingInput> = {}): BriefingInput => ({
  projectId: PROJECT_ID,
  itemRef: ITEM_ID,
  asOfRevision: "rev-1",
  depth: "summary",
  status: "in_progress",
  ...overrides,
});

function entryOf(
  id: string,
  position: number,
  body: EvidenceBody,
  producer = RUN_ACTOR,
  labels = CLEAN_LABELS,
  observedAt = NOW,
): BriefingEntryInput {
  return { ref: refOf("ledger_entry", id, BODY_SCHEMA, labels), position, observedAt, producer, body };
}

const claim = (id: string, pos: number, stmt = `Claim ${id}`, labels = CLEAN_LABELS) =>
  entryOf(
    id,
    pos,
    { variant: "claim", statement: stmt, basis: { variant: "unverified", verifyBy: "CI" }, evidence: [] },
    RUN_ACTOR,
    labels,
  );

function decision(id: string, pos: number, stmt: string, rat = "Rationale.", ownerCit?: string, replaces?: string) {
  const body: EvidenceBody = {
    variant: "decision",
    statement: stmt,
    rationale: rat,
    basis: ownerCit ? { variant: "owner", citationId: ownerCit } : { variant: "reported" },
    ...(replaces ? { follows: { entryId: replaces, relation: "replaces" as const } } : {}),
    evidence: ownerCit ? [] : [{ variant: "object", ref: refOf("artifact", `art-${id}`) }],
  };
  return entryOf(id, pos, body, ownerCit ? OWNER_ACTOR : RUN_ACTOR);
}

function followUp(
  id: string,
  pos: number,
  targetId: string,
  relation: "confirms" | "refutes",
  ownerCit?: string,
  quote?: string,
  labels = CLEAN_LABELS,
) {
  const cid = ownerCit ?? OWNER_CITATION.citationId;
  const body: EvidenceBody =
    relation === "confirms"
      ? {
          variant: "claim",
          statement: `Confirm ${targetId}.`,
          basis: { variant: "owner", citationId: cid },
          follows: { entryId: targetId, relation },
          evidence: quote ? [{ variant: "citation", citationId: cid, quote }] : [],
        }
      : {
          variant: "correction",
          statement: `Refute ${targetId}.`,
          reason: "Measured mismatch.",
          basis: ownerCit ? { variant: "owner", citationId: ownerCit } : { variant: "reported" },
          follows: { entryId: targetId, relation },
          evidence: ownerCit ? [] : [{ variant: "object", ref: refOf("artifact", `art-${id}`) }],
        };
  return entryOf(id, pos, body, relation === "confirms" || ownerCit ? OWNER_ACTOR : RUN_ACTOR, labels, LATER);
}

const checkIn = (id: string, pos: number, stmt = `Check-in ${id}`, labels = CLEAN_LABELS) =>
  entryOf(
    id,
    pos,
    { variant: "fact", statement: stmt, factType: "check_in.reported", subjectId: `trig-${id}`, evidence: [] },
    SERVICE_ACTOR,
    labels,
  );

function summaryOf(
  id: string,
  text: string,
  coversThrough: number,
  role = "lead",
  createdAt = NOW,
  labels = CLEAN_LABELS,
): BriefingSummaryInput {
  return { ref: refOf("summary", id, SUM_SCHEMA, labels), role, origin: "run_result", text, coversThrough, createdAt };
}

function approvalOf(id: string, state: BriefApproval["state"], subject: string, extra: Partial<BriefApproval> = {}) {
  return { ref: refOf("approval", id, APPR_SCHEMA), state, subject, ...extra };
}

describe("briefing", () => {
  // Why: each depth selects its exact subset (with owner-confirmed decisions protected even at
  // summary depth), prefers lead summaries, counts post-summary entries, and satisfies WorkContext rules.
  it("selectBriefing and assembleBriefing produce contract-valid briefings across summary, decisions, and full depths", () => {
    const confirmCit: Citation = {
      ...OWNER_CITATION,
      citationId: "cit-confirm-1",
      text: "Approved: keep append-only standings.",
      textDigest: DIGEST_A,
    };
    const entries: readonly BriefingEntryInput[] = [
      decision("ev-old-dec", 1, "Store mutable status column.", "Draft."),
      decision(
        "ev-cur-dec",
        2,
        "Derive standing by folding follow-ups.",
        "Preserves history.",
        undefined,
        "ev-old-dec",
      ),
      followUp("ev-owner-confirm", 3, "ev-cur-dec", "confirms", confirmCit.citationId, "keep append-only standings"),
      entryOf("ev-interp", 4, {
        variant: "interpretation",
        statement: "Ship waits for tests.",
        basis: { variant: "reported" },
        citationId: OWNER_CITATION.citationId,
        quote: "Ship only after tests pass.",
        evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
      }),
      entryOf(
        "ev-disputed-claim",
        5,
        {
          variant: "claim",
          statement: "Node 26.",
          basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
          evidence: [],
        },
        OWNER_ACTOR,
      ),
      followUp("ev-disputing-corr", 6, "ev-disputed-claim", "refutes"),
      checkIn("ev-checkin-1", 7, "Check-in reported on track."),
      claim("ev-claim-unverified", 8, "Cold query finishes under 50ms."),
      entryOf(
        "ev-post-summary",
        9,
        { variant: "suggestion", statement: "Add index.", reason: "Avoids scan.", evidence: [] },
        RUN_ACTOR,
        UNTRUSTED_LABELS,
        LATER,
      ),
    ];
    const spend = spendOf("own");
    const shared = baseInput({
      asOfRevision: "rev-9",
      status: "delivered",
      entries,
      citations: [OWNER_CITATION, confirmCit],
      summaries: [
        summaryOf("sum-lead-old", "Initial outline.", 4, "lead", "2026-12-22T10:04:30.000Z"),
        summaryOf("sum-lead-latest", "Completed standing fold.", 8, "lead", "2026-12-22T10:10:00.000Z"),
        summaryOf("sum-validator", "Validator checked rules.", 9, "validator", "2026-12-22T10:15:00.000Z", SENS),
      ],
      approvals: [
        approvalOf("appr-ship", "approved", "ship", {
          actor: OWNER_ACTOR,
          decidedAt: LATER,
          citationId: confirmCit.citationId,
        }),
      ],
      openThreads: [textRef("ask", "ask-1")],
      openSteers: [textRef("message", "steer-1")],
      humanSteps: [
        { ref: refOf("human_step", "hs-open", STEP_SCHEMA), open: true },
        { ref: refOf("human_step", "hs-closed", STEP_SCHEMA), open: false },
      ],
      linkedItems: [{ itemId: LINKED_ITEM_ID, kind: "revisits" }],
      adrRefs: [textRef("adr", "adr-35")],
      knowledgeRefs: [textRef("knowledge", "kn-1")],
      pullRequestRefs: [textRef("pull_request", "pr-112")],
      artifactRefs: [textRef("artifact", "art-1")],
      sessionRefs: [textRef("session", "ses-1")],
      transcriptAvailability: [
        { sessionId: "ses-1", status: "available" },
        { sessionId: "ses-2", status: "expired", expiredAt: NOW },
        { sessionId: "ses-3", status: "quarantined" },
        { sessionId: "ses-4", status: "redacted" },
      ],
      spend,
    });

    const checkDepth = (depth: BriefingDepth, budget: number, ids: string[], steps: string[], decs: string[]) => {
      const sel = selectBriefing({ ...shared, depth });
      expect(sel.ok, `depth=${depth}`).toBe(true);
      if (!sel.ok) return;
      const full = depth === "full";
      if (sel.value.budgetBytes !== budget) expect.unreachable();
      if (BRIEFING_BUDGET_BYTES[depth] !== budget) expect.unreachable();
      expect(sel.value.byteLength).toBe(Buffer.byteLength(JSON.stringify(sel.value.context), "utf8"));
      if (sel.value.context.latestSummary?.ref.id !== "sum-lead-latest") expect.unreachable();
      if (sel.value.context.latestSummary?.entriesSince !== 1) expect.unreachable();
      expect(sel.value.context.entries.map((e) => e.ref.id)).toStrictEqual(ids);
      expect(sel.value.context.humanSteps.map((r) => r.id)).toStrictEqual(steps);
      expect(sel.value.context.decisions.map((r) => r.id)).toStrictEqual(decs);
      expect(sel.value.context.adrRefs.length).toBe(depth === "summary" ? 0 : 1);
      expect(sel.value.context.summaryRefs.length).toBe(full ? 3 : 0);
      expect(sel.value.context.transcriptAvailability.length).toBe(full ? 4 : 0);
      expect(sel.value.context.checkIns.map((r) => r.id)).toStrictEqual(full ? ["ev-checkin-1"] : []);
      expect(sel.value.context.timelineRefs.map((r) => r.id)).toStrictEqual(
        full ? ["ev-owner-confirm", "ev-disputed-claim", "ev-checkin-1", "ev-claim-unverified", "ev-post-summary"] : [],
      );
      const curDec = sel.value.context.entries.find((e) => e.ref.id === "ev-cur-dec");
      if (curDec?.standing !== "user_confirmed") expect.unreachable();
      if (curDec?.confirmedBy?.quote !== "keep append-only standings") expect.unreachable();

      const joined = mergeLabels(sel.value.selectedLabels);
      if (joined.sensitive !== full) expect.unreachable();
      if (joined.untrusted !== true) expect.unreachable();
      const assembled = assembleBriefing(sel.value, joined);
      if (assembled.ok !== true) expect.unreachable();
      if (assembled.ok) {
        expect(validateWorkContext(assembled.value)).toBe(true);
        expect(
          checkRules(assembled.value, { projectId: PROJECT_ID, schemaId: "urn:factory:evidence:WorkContext:1" }),
        ).toStrictEqual([]);
      }
    };

    checkDepth(
      "summary",
      16 * 1024,
      ["ev-cur-dec", "ev-disputed-claim", "ev-disputing-corr", "ev-post-summary"],
      ["hs-open"],
      [],
    );
    checkDepth(
      "decisions",
      64 * 1024,
      ["ev-cur-dec", "ev-interp", "ev-disputed-claim", "ev-disputing-corr", "ev-post-summary"],
      ["hs-closed", "hs-open"],
      ["ev-cur-dec"],
    );
    checkDepth(
      "full",
      256 * 1024,
      entries.map((e) => e.ref.id),
      ["hs-closed", "hs-open"],
      ["ev-cur-dec"],
    );
  });

  // Why: over-budget shrinking follows the fixed 4-step order (timeline -> superseded -> latestSummary
  // paragraphs or full omission -> non-owner decisions to refs), derives timelineRefs and checkIns
  // strictly from surviving entries, and excludes omitted items' labels.
  it("selectBriefing shrinks in fixed order, omits unfitting single-paragraph summaries, and derives timelineRefs/checkIns", () => {
    const pad = (ch: string, len = 3000) => ch.repeat(len);
    const decOwner = decision("ev-dec-owner", 1, "Owner decision stays inline.", "Pinned.", OWNER_CITATION.citationId);
    const tl1 = checkIn("ev-tl-1", 2, `TL1 ${pad("t")}`);
    const tl2 = claim("ev-tl-2", 3, `TL2 ${pad("u")}`);
    const sup1 = decision("ev-sup-1", 4, `Sup ${pad("s")}`);
    const dec1 = decision("ev-dec-1", 5, `Dec1 ${pad("d", 2000)}`, pad("r", 1600), undefined, "ev-sup-1");
    const ref2 = claim("ev-ref-2", 6, `Ref ${pad("f")}`);
    const ownerRefute = followUp("ev-owner-refute", 7, "ev-ref-2", "refutes", OWNER_CITATION.citationId);
    const dec2 = decision("ev-dec-2", 8, `Dec2 ${pad("e", 2800)}`, pad("q", 1800));
    const dec3 = decision("ev-dec-3", 9, `Dec3 ${pad("g", 2800)}`, pad("h", 1800));
    const dec4 = decision("ev-dec-4", 10, `Dec4 ${pad("j", 2800)}`, pad("w", 1800));
    const twoP = `Lead conclusion paragraph.\n\nSecond paragraph ${pad("p")}`;
    const threeP = `${twoP}\n\nThird paragraph ${pad("m")}`;

    const checkShrink = (
      entries: BriefingEntryInput[],
      fu: BriefingEntryInput[],
      text: string,
      om: Record<string, number>,
      expectedSum: string | undefined,
      decs: string[] = [],
    ) => {
      const res = selectBriefing(
        baseInput({ entries, followUps: fu, citations: [OWNER_CITATION], summaries: [summaryOf("sum-1", text, 0)] }),
      );
      if (res.ok !== true) expect.unreachable();
      if (!res.ok) return;
      if (!(res.value.byteLength <= BRIEFING_BUDGET_BYTES.summary)) expect.unreachable();
      expect(res.value.context.omitted).toStrictEqual(
        Object.entries(om).map(([section, count]) => ({ section, count })),
      );
      if (res.value.context.latestSummary?.text !== expectedSum) expect.unreachable();
      expect(res.value.context.decisions.map((r) => r.id)).toStrictEqual(decs);
      if (!res.value.context.entries.some((e) => e.ref.id === "ev-dec-owner")) expect.unreachable();
    };

    checkShrink([tl1, tl2, sup1, dec1, decOwner], [], twoP, { timeline: 1 }, twoP);
    checkShrink([tl1, tl2, sup1, dec1, ref2, decOwner], [ownerRefute], threeP, { timeline: 2, superseded: 1 }, threeP);
    checkShrink(
      [tl1, tl2, sup1, dec1, ref2, dec2, decOwner],
      [ownerRefute],
      threeP,
      { timeline: 2, superseded: 2, latestSummary: 1 },
      twoP,
    );
    checkShrink(
      [tl1, tl2, sup1, dec1, ref2, dec2, dec3, dec4, decOwner],
      [ownerRefute],
      threeP,
      { timeline: 2, superseded: 2, latestSummary: 3, decisions: 2 },
      undefined,
      ["ev-dec-1", "ev-dec-2"],
    );

    const cjk = selectBriefing(
      baseInput({ summaries: [summaryOf("sum-cjk", "界".repeat(6000), 0, "lead", NOW, SENS)] }),
    );
    if (cjk.ok !== true) expect.unreachable();
    if (cjk.ok) {
      if (!(cjk.value.byteLength <= BRIEFING_BUDGET_BYTES.summary)) expect.unreachable();
      if (cjk.value.context.latestSummary !== undefined) expect.unreachable();
      expect(cjk.value.context.omitted).toStrictEqual([{ section: "latestSummary", count: 1 }]);
      if (mergeLabels(cjk.value.selectedLabels).sensitive !== false) expect.unreachable();
    }

    const firstCI = checkIn("ev-bulk-1", 1, `Check-in 1 ${pad("k", 3500)}`, UNTRUSTED_LABELS);
    const restCI = Array.from({ length: 74 }, (_, i) =>
      checkIn(`ev-bulk-${i + 2}`, i + 2, `Check-in ${i + 2} ${pad("k", 3500)}`),
    );
    const fullOver = selectBriefing(
      baseInput({
        depth: "full",
        entries: [firstCI, ...restCI, { ...ref2, position: 80 }],
        followUps: [{ ...ownerRefute, position: 81 }],
        citations: [OWNER_CITATION],
      }),
    );
    if (fullOver.ok !== true) expect.unreachable();
    if (fullOver.ok) {
      if (!(fullOver.value.byteLength <= BRIEFING_BUDGET_BYTES.full)) expect.unreachable();
      expect(fullOver.value.context.checkIns.some((r) => r.id === "ev-bulk-1")).toBe(false);
      expect(fullOver.value.context.timelineRefs.some((r) => r.id === "ev-ref-2")).toBe(false);
      if (mergeLabels(fullOver.value.selectedLabels).untrusted !== false) expect.unreachable();
    }

    // Unprotected interpretations and corrections after coversThrough are demoted in step 4.
    const bigInterp = (id: string, pos: number) =>
      entryOf(id, pos, {
        variant: "interpretation",
        statement: `Interp ${id} ${pad("i", 3950)}`,
        basis: { variant: "reported" },
        citationId: OWNER_CITATION.citationId,
        quote: "Ship only after tests pass.",
        evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
      });
    const bigCorr = (id: string, pos: number) =>
      entryOf(id, pos, {
        variant: "correction",
        statement: `Corr ${id} ${pad("c", 3950)}`,
        reason: "Measured.",
        basis: { variant: "reported" },
        follows: { entryId: "ev-ext-target", relation: "refutes" },
        evidence: [{ variant: "object", ref: refOf("artifact", `art-${id}`) }],
      });
    const demoteEntries = [
      bigInterp("ev-i1", 1),
      bigCorr("ev-c1", 2),
      bigInterp("ev-i2", 3),
      bigCorr("ev-c2", 4),
      bigInterp("ev-i3", 5),
    ];
    const demoteNonDec = selectBriefing(
      baseInput({ citations: [OWNER_CITATION], entries: demoteEntries, summaries: [summaryOf("sum-0", "Short.", 0)] }),
    );
    if (demoteNonDec.ok !== true) expect.unreachable();
    if (demoteNonDec.ok) {
      const d = demoteNonDec.value;
      if (!(d.byteLength <= BRIEFING_BUDGET_BYTES.summary)) expect.unreachable();
      expect(d.context.decisions.map((r) => r.id)).toStrictEqual(["ev-i1", "ev-c1"]);
      expect(d.context.omitted).toStrictEqual([
        { section: "latestSummary", count: 1 },
        { section: "decisions", count: 2 },
      ]);
    }
  });

  // Why: owner decisions, open obligations, and active off-item disputes survive at every depth (even
  // when coversThrough >= position); ties break by ref identity; Unicode counts code points.
  it("protected items survive every depth, summary ties break by ref identity, and Unicode uses code-point limits", () => {
    const emojiText = "😀".repeat(1001);
    const emojiCit: Citation = { ...OWNER_CITATION, citationId: "cit-emoji", text: emojiText };
    const entries = [
      decision("ev-owner-dec", 1, "Owner decision.", "Pinned.", emojiCit.citationId),
      decision("ev-agent-dec", 2, "Agent decision.", "Confirmed later."),
      entryOf(
        "ev-disputed",
        3,
        {
          variant: "claim",
          statement: "Node 26.",
          basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
          evidence: [],
        },
        OWNER_ACTOR,
      ),
      entryOf("ev-sug", 4, { variant: "suggestion", statement: "Cache validators.", reason: "Faster.", evidence: [] }),
    ];

    for (const depth of ["summary", "decisions", "full"] as const) {
      const res = selectBriefing(
        baseInput({
          depth,
          citations: [OWNER_CITATION, emojiCit],
          entries,
          followUps: [
            followUp("ev-confirm-agent", 10, "ev-agent-dec", "confirms"),
            followUp("ev-off-dispute", 11, "ev-disputed", "refutes"),
            followUp("ev-off-dispute-2", 12, "ev-off-dispute", "refutes"),
            followUp("ev-accept-sug", 13, "ev-sug", "confirms"),
          ],
          summaries: [summaryOf("sum-cov", "Covers all entries.", 20, "validator")],
          openThreads: [textRef("ask", "ask-keep")],
          humanSteps: [{ ref: refOf("human_step", "hs-keep", STEP_SCHEMA), open: true }],
          approvals: [approvalOf("appr-keep", "pending", "ship")],
        }),
      );
      expect(res.ok, `depth=${depth}`).toBe(true);
      if (!res.ok) continue;
      const ids = res.value.context.entries.map((e) => e.ref.id);
      for (const id of ["ev-owner-dec", "ev-agent-dec", "ev-disputed", "ev-off-dispute", "ev-off-dispute-2"]) {
        expect(ids.includes(id), `${id} at depth=${depth}`).toBe(true);
      }
      if (res.value.context.entries.find((e) => e.ref.id === "ev-owner-dec")?.confirmedBy?.quote !== emojiText)
        expect.unreachable();
      if (res.value.context.openThreads.length !== 1) expect.unreachable();
      if (res.value.context.humanSteps.length !== 1) expect.unreachable();
      if (res.value.context.approvals.length !== 1) expect.unreachable();
      if (res.value.context.latestSummary?.ref.id !== "sum-cov") expect.unreachable();
      if (depth === "full")
        if (res.value.context.entries.find((e) => e.ref.id === "ev-sug")?.confirmedBy?.entryId !== "ev-accept-sug")
          expect.unreachable();
      if (assembleBriefing(res.value, mergeLabels(res.value.selectedLabels)).ok !== true) expect.unreachable();
    }

    const sumA = summaryOf("sum-a", "A.", 5);
    const sumB = summaryOf("sum-b", "B.", 5);
    const r1 = selectBriefing(baseInput({ summaries: [sumA, sumB] }));
    const r2 = selectBriefing(baseInput({ summaries: [sumB, sumA] }));
    if ((r1.ok && r2.ok) !== true) expect.unreachable();
    if (r1.ok && r2.ok) expect(r1.value.context.latestSummary?.ref.id).toBe(r2.value.context.latestSummary?.ref.id);

    // Protected entries alone may exceed the 16 KiB budget without any omission.
    const overProtected = selectBriefing(
      baseInput({
        citations: [OWNER_CITATION],
        entries: Array.from({ length: 5 }, (_, i) =>
          decision(`ev-prot-${i}`, i + 1, `Protected ${i} ${"p".repeat(3600)}`, "Pinned.", OWNER_CITATION.citationId),
        ),
      }),
    );
    if (overProtected.ok !== true) expect.unreachable();
    if (overProtected.ok) {
      if (!(overProtected.value.byteLength > BRIEFING_BUDGET_BYTES.summary)) expect.unreachable();
      expect(overProtected.value.context.omitted).toStrictEqual([]);
      if (overProtected.value.context.entries.length !== 5) expect.unreachable();
    }
  });

  // Why: output must be invariant to input array ordering, and identical duplicates must count once.
  it("selectBriefing produces identical output when inputs are shuffled and deduplicates identical copies", () => {
    const e1 = decision("ev-1", 1, "Decision one.", "R1.", OWNER_CITATION.citationId);
    const e2 = claim("ev-2", 2, "Claim two.");
    const e3 = checkIn("ev-3", 3, "Check-in three.");
    const summaries = [summaryOf("sum-a", "A.", 2), summaryOf("sum-b", "B.", 2)];
    const approvals = [approvalOf("appr-1", "pending", "s1"), approvalOf("appr-2", "approved", "s2")];
    const threads = [textRef("ask", "ask-1"), textRef("ask", "ask-2")];
    const transcripts = [
      { sessionId: "ses-1", status: "available" as const },
      { sessionId: "ses-2", status: "expired" as const, expiredAt: NOW },
    ];

    const ordered = selectBriefing(
      baseInput({
        depth: "full",
        citations: [OWNER_CITATION],
        entries: [e1, e2, e3],
        summaries,
        approvals,
        openThreads: threads,
        transcriptAvailability: transcripts,
      }),
    );
    const shuffled = selectBriefing(
      baseInput({
        depth: "full",
        citations: [OWNER_CITATION, OWNER_CITATION],
        entries: [e3, e1, e2, e1],
        followUps: [e2],
        summaries: [...summaries].reverse(),
        approvals: [...approvals].reverse(),
        openThreads: [...threads].reverse(),
        transcriptAvailability: [...transcripts].reverse(),
      }),
    );
    if ((ordered.ok && shuffled.ok) !== true) expect.unreachable();
    if (ordered.ok && shuffled.ok) {
      expect(shuffled.value.context).toStrictEqual(ordered.value.context);
      expect(shuffled.value.selectedLabels).toStrictEqual(ordered.value.selectedLabels);
    }
  });

  // Why: invalid quotes, out-of-scope _instance citations, cross-project refs, instance mismatches,
  // conflicting duplicates, and dropped confirmation/citation labels must all fail closed.
  it("selectBriefing and assembleBriefing fail closed on bad inputs, conflicting duplicates, and dropped labels", () => {
    const instCit: Citation = {
      ...OWNER_CITATION,
      citationId: "cit-inst",
      projectId: "_instance",
      text: "Pin runtime.",
    };
    if (
      selectBriefing(
        baseInput({
          depth: "decisions",
          citations: [instCit],
          entries: [{ ...decision("ev-m", 1, "Pin.", "Host.", instCit.citationId), machineScope: true }],
        }),
      ).ok !== true
    )
      expect.unreachable();

    const target = claim("ev-c", 1);
    const sensConfirm = followUp("ev-fu", 2, "ev-c", "confirms", OWNER_CITATION.citationId, undefined, SENS);
    const chk = (producer: ActorRef) => ({
      entryId: "chk-1",
      projectId: PROJECT_ID,
      producer,
      subjectId: "ev-c",
      outcome: "passed" as const,
      body: {
        variant: "fact" as const,
        statement: "OK",
        factType: "ci",
        subjectId: "ev-c",
        outcome: "passed" as const,
        evidence: [],
      },
    });
    const badInterp = (id: string, cid: string, q: string) =>
      entryOf(id, 1, {
        variant: "interpretation",
        statement: "Interp.",
        basis: { variant: "reported" },
        citationId: cid,
        quote: q,
        evidence: [{ variant: "citation", citationId: cid }],
      });
    const fail = (overrides: Partial<BriefingInput>, rule: string) => {
      const res = selectBriefing(baseInput(overrides));
      expect(res.ok, rule).toBe(false);
      if (!res.ok) if (res.error.rule !== rule) expect.unreachable();
    };
    const fuOpts = (second: BriefingEntryInput): Partial<BriefingInput> => ({
      citations: [OWNER_CITATION],
      entries: [target],
      followUps: [sensConfirm, second],
    });

    fail(
      { citations: [OWNER_CITATION], entries: [badInterp("ev-q", OWNER_CITATION.citationId, "No.")] },
      "invalid_input",
    );
    fail(
      { citations: [instCit], entries: [badInterp("ev-i", instCit.citationId, "Pin runtime.")] },
      "cross_project_reference",
    );
    fail({ transcriptAvailability: [{ sessionId: "s1", status: "expired" }] }, "invalid_input");
    fail(
      { openThreads: [{ ...textRef("ask", "ask-foreign"), projectId: OTHER_PROJECT_ID }] },
      "cross_project_reference",
    );
    fail(
      { entries: [target], approvals: [approvalOf("a1", "approved", "ship", { actor: OTHER_INSTANCE_OWNER_ACTOR })] },
      "instance_mismatch",
    );
    fail({ entries: [claim("ev-a", 4), claim("ev-b", 4)] }, "duplicate_key");
    fail(fuOpts(followUp("ev-fu", 2, "ev-c", "refutes", OWNER_CITATION.citationId)), "duplicate_key");
    fail(fuOpts(followUp("ev-fu", 2, "ev-c", "confirms")), "duplicate_key");
    fail({ checks: [chk(SERVICE_ACTOR), chk(RUN_ACTOR)] }, "duplicate_key");
    fail({ entries: [target], checks: [{ ...chk(SERVICE_ACTOR), entryId: target.ref.id }] }, "duplicate_key");
    fail({ spend: spendOf("chain", [LINKED_ITEM_ID]) }, "invalid_input");
    fail({ approvals: [approvalOf("a2", "approved", "ship", { citationId: "cit-missing" })] }, "invalid_input");

    // Confirmation entry and its citation carry distinct sensitive sources so dropping either fails assembleBriefing.
    const entrySens: Labels = { sensitive: true, untrusted: false, sSources: ["prov-confirm-entry"], uSources: [] };
    const citSens: Labels = { sensitive: true, untrusted: false, sSources: ["prov-confirm-cit"], uSources: [] };
    const sensCit: Citation = { ...OWNER_CITATION, citationId: "cit-sens", labels: citSens };
    const sel = selectBriefing(
      baseInput({
        depth: "decisions",
        citations: [sensCit],
        entries: [decision("ev-clean", 1, "Clean decision."), claim("ev-excl", 2, "Excluded.", UNTRUSTED_LABELS)],
        followUps: [followUp("ev-conf", 3, "ev-clean", "confirms", sensCit.citationId, undefined, entrySens)],
      }),
    );
    if (sel.ok !== true) expect.unreachable();
    if (sel.ok) {
      const joined = mergeLabels(sel.value.selectedLabels);
      expect(joined.sSources).toStrictEqual(["prov-confirm-cit", "prov-confirm-entry"]);
      if (joined.untrusted !== false) expect.unreachable();
      for (const partial of [CLEAN_LABELS, entrySens, citSens]) {
        const bad = assembleBriefing(sel.value, partial);
        if (bad.ok !== false) expect.unreachable();
        if (!bad.ok) if (bad.error.rule !== "labels_not_retained") expect.unreachable();
      }
      if (assembleBriefing(sel.value, joined).ok !== true) expect.unreachable();
    }
  });
});
