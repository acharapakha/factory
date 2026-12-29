// Black-box tests for entry validation: every write rule failing alone in order, writer
// permissions, check binding, owner citations (including _instance machine-scope decisions),
// verbatim quotes, stale revisions, and valid writes.

import { describe, expect, it } from "bun:test";
import { entry } from "@acharapakha/factory-domain/ledger";
import {
  CLEAN_LABELS,
  EVIDENCE_REF,
  FOREIGN_OWNER_CITATION,
  INSTANCE_OWNER_CITATION,
  LATER,
  makeCheck,
  NOW,
  OTHER_INSTANCE_OWNER_ACTOR,
  OTHER_OWNER_ACTOR,
  OWNER_ACTOR,
  OWNER_CITATION,
  PROJECT_ID,
  RUN_ACTOR,
  reportedClaim,
  SERVICE_ACTOR,
  THIRD_PARTY_CITATION,
} from "./fixtures.ts";

describe("entry", () => {
  // Why: rule 1 enforces writer permissions so a run cannot claim verified, owner, or fact, a
  // trusted actor cannot claim owner or suggestion, and a human cannot write an agent basis.
  it("entry rejects disallowed writer kind or basis with basis_not_permitted", () => {
    const runVerified = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "I checked it.",
          basis: { variant: "verified", checkId: "chk-1" },
          evidence: [{ variant: "object", ref: EVIDENCE_REF }],
        },
      },
      {},
    );
    if (runVerified.ok !== false) expect.unreachable();
    if (runVerified.error.rule !== "basis_not_permitted") expect.unreachable();

    const runFact = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "fact",
          statement: "Fake fact.",
          factType: "test",
          subjectId: "ev-1",
          evidence: [],
        },
      },
      {},
    );
    if (runFact.ok !== false) expect.unreachable();
    if (runFact.error.rule !== "basis_not_permitted") expect.unreachable();

    const trustedOwner = entry(
      {
        projectId: PROJECT_ID,
        producer: SERVICE_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Service pretending to be owner.",
          rationale: "None.",
          basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
          evidence: [],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (trustedOwner.ok !== false) expect.unreachable();
    if (trustedOwner.error.rule !== "basis_not_permitted") expect.unreachable();

    const humanReported = entry(
      {
        projectId: PROJECT_ID,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: reportedClaim(),
      },
      {},
    );
    if (humanReported.ok !== false) expect.unreachable();
    if (humanReported.error.rule !== "basis_not_permitted") expect.unreachable();
  });

  // Why: rule 2 requires supporting evidence for reported entries and a non-blank verification plan
  // for unverified entries.
  it("entry rejects reported without evidence and unverified with blank verifyBy", () => {
    const noEvidence = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Tests passed.",
          basis: { variant: "reported" },
          evidence: [],
        },
      },
      {},
    );
    if (noEvidence.ok !== false) expect.unreachable();
    if (noEvidence.error.rule !== "evidence_missing") expect.unreachable();

    const blankVerifyBy = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Might work.",
          basis: { variant: "unverified", verifyBy: "   " },
          evidence: [],
        },
      },
      {},
    );
    if (blankVerifyBy.ok !== false) expect.unreachable();
    if (blankVerifyBy.error.rule !== "verify_by_missing") expect.unreachable();
  });

  // Why: rule 3 requires a verified entry to name an observed trusted check in the same project
  // whose outcome and subject match the follow-up target or an own evidence item.
  it("entry enforces check_not_observed and check_not_bound for verified entries", () => {
    const missingCheck = entry(
      {
        projectId: PROJECT_ID,
        producer: SERVICE_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Verified.",
          basis: { variant: "verified", checkId: "chk-missing" },
          evidence: [{ variant: "object", ref: EVIDENCE_REF }],
        },
      },
      {},
    );
    if (missingCheck.ok !== false) expect.unreachable();
    if (missingCheck.error.rule !== "check_not_observed") expect.unreachable();

    const wrongSubject = makeCheck({ entryId: "chk-wrong", subjectId: "other-id", outcome: "passed" });
    const unboundConfirm = entry(
      {
        projectId: PROJECT_ID,
        producer: SERVICE_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Confirmed.",
          basis: { variant: "verified", checkId: wrongSubject.entryId },
          follows: { entryId: "ev-target", relation: "confirms" },
          evidence: [],
        },
      },
      {
        checks: [wrongSubject],
        target: {
          entry: {
            entryId: "ev-target",
            projectId: PROJECT_ID,
            position: 1,
            producer: RUN_ACTOR,
            body: reportedClaim(),
          },
          followUps: [],
        },
      },
    );
    if (unboundConfirm.ok !== false) expect.unreachable();
    if (unboundConfirm.error.rule !== "check_not_bound") expect.unreachable();

    const passedForRefute = makeCheck({ entryId: "chk-pass", subjectId: "ev-target", outcome: "passed" });
    const wrongOutcomeRefute = entry(
      {
        projectId: PROJECT_ID,
        producer: SERVICE_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "correction",
          statement: "Refuted.",
          reason: "Check failed.",
          basis: { variant: "verified", checkId: passedForRefute.entryId },
          follows: { entryId: "ev-target", relation: "refutes" },
          evidence: [],
        },
      },
      {
        checks: [passedForRefute],
        target: {
          entry: {
            entryId: "ev-target",
            projectId: PROJECT_ID,
            position: 1,
            producer: RUN_ACTOR,
            body: reportedClaim(),
          },
          followUps: [],
        },
      },
    );
    if (wrongOutcomeRefute.ok !== false) expect.unreachable();
    if (wrongOutcomeRefute.error.rule !== "check_not_bound") expect.unreachable();

    const ownCheck = makeCheck({ entryId: "chk-own", subjectId: EVIDENCE_REF.id, outcome: "passed" });
    const validVerified = entry(
      {
        projectId: PROJECT_ID,
        producer: SERVICE_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Verified artifact.",
          basis: { variant: "verified", checkId: ownCheck.entryId },
          evidence: [{ variant: "object", ref: EVIDENCE_REF }],
        },
      },
      { checks: [ownCheck] },
    );
    if (!validVerified.ok) expect.unreachable();
  });

  // Why: rule 4 requires an owner_verbatim citation in the same project, or in _instance for
  // machine-scope decisions, rejecting third-party or foreign citations.
  it("entry enforces citation_not_owner including _instance for machine-scope decisions", () => {
    const thirdParty = entry(
      {
        projectId: PROJECT_ID,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Use tracker comment.",
          rationale: "From issue.",
          basis: { variant: "owner", citationId: THIRD_PARTY_CITATION.citationId },
          evidence: [],
        },
      },
      { citations: [THIRD_PARTY_CITATION] },
    );
    if (thirdParty.ok !== false) expect.unreachable();
    if (thirdParty.error.rule !== "citation_not_owner") expect.unreachable();

    const foreign = entry(
      {
        projectId: PROJECT_ID,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Foreign decision.",
          rationale: "Wrong project.",
          basis: { variant: "owner", citationId: FOREIGN_OWNER_CITATION.citationId },
          evidence: [],
        },
      },
      { citations: [FOREIGN_OWNER_CITATION] },
    );
    if (foreign.ok !== false) expect.unreachable();
    if (foreign.error.rule !== "citation_not_owner") expect.unreachable();

    const machineScopeDecision = entry(
      {
        projectId: PROJECT_ID,
        machineScope: true,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Enable provider globally.",
          rationale: "Machine-scope owner choice.",
          basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
          evidence: [{ variant: "citation", citationId: INSTANCE_OWNER_CITATION.citationId }],
        },
      },
      { citations: [INSTANCE_OWNER_CITATION] },
    );
    if (!machineScopeDecision.ok) expect.unreachable();
    if (machineScopeDecision.value.machineScope !== true) expect.unreachable();

    const otherHumanCitation = entry(
      {
        projectId: PROJECT_ID,
        producer: OTHER_OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Impersonating another human owner.",
          rationale: "Distinct actorId.",
          basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (otherHumanCitation.ok !== false) expect.unreachable();
    if (otherHumanCitation.error.rule !== "citation_not_owner") expect.unreachable();

    const otherInstanceCitation = entry(
      {
        projectId: PROJECT_ID,
        producer: OTHER_INSTANCE_OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Using citation from another instance.",
          rationale: "Distinct instanceId.",
          basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (otherInstanceCitation.ok !== false) expect.unreachable();
    if (otherInstanceCitation.error.rule !== "citation_not_owner") expect.unreachable();

    const machineScopeNonDecision = entry(
      {
        projectId: PROJECT_ID,
        machineScope: true,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Claim trying to use _instance citation.",
          basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
          evidence: [],
        },
      },
      { citations: [INSTANCE_OWNER_CITATION] },
    );
    if (machineScopeNonDecision.ok !== false) expect.unreachable();
    if (machineScopeNonDecision.error.rule !== "citation_not_owner") expect.unreachable();
  });

  // Why: rule 5 requires every quote (on an interpretation or a citation evidence item) to appear
  // verbatim in its citation, telling the caller not to rephrase.
  it("entry enforces quote_not_verbatim on interpretations and citation evidence items", () => {
    const paraphrased = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "interpretation",
          statement: "Owner wants tests first.",
          basis: { variant: "reported" },
          citationId: OWNER_CITATION.citationId,
          quote: "Ship only after tests pass. Keep exact wording.",
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (paraphrased.ok !== false) expect.unreachable();
    if (paraphrased.error.rule !== "quote_not_verbatim") expect.unreachable();
    expect(paraphrased.error.message).toMatch(/copy/i);

    const badEvidenceQuote = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Owner asked for strict wording.",
          basis: { variant: "reported" },
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId, quote: "not in citation" }],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (badEvidenceQuote.ok !== false) expect.unreachable();
    if (badEvidenceQuote.error.rule !== "quote_not_verbatim") expect.unreachable();

    const exact = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "interpretation",
          statement: "Owner wants tests first.",
          basis: { variant: "reported" },
          citationId: OWNER_CITATION.citationId,
          quote: "Ship only after tests pass.",
          evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId, quote: "Keep the exact wording." }],
        },
      },
      { citations: [OWNER_CITATION] },
    );
    if (!exact.ok) expect.unreachable();

    const urlQuoteWithoutSource = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "External docs approve this.",
          basis: { variant: "reported" },
          evidence: [{ variant: "url", url: "https://example.test/doc", retrievedAt: NOW, quote: "approved" }],
        },
      },
      {},
    );
    if (urlQuoteWithoutSource.ok !== false) expect.unreachable();
    if (urlQuoteWithoutSource.error.rule !== "quote_not_verbatim") expect.unreachable();
    if (urlQuoteWithoutSource.error.url !== "https://example.test/doc") expect.unreachable();

    const urlQuoteMismatch = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "External docs approve this.",
          basis: { variant: "reported" },
          evidence: [{ variant: "url", url: "https://example.test/doc", retrievedAt: NOW, quote: "approved" }],
        },
      },
      { urlSources: [{ url: "https://example.test/doc", retrievedAt: NOW, text: "Status: pending review." }] },
    );
    if (urlQuoteMismatch.ok !== false) expect.unreachable();
    if (urlQuoteMismatch.error.rule !== "quote_not_verbatim") expect.unreachable();

    const urlQuoteWrongSnapshot = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "External docs approve this.",
          basis: { variant: "reported" },
          evidence: [{ variant: "url", url: "https://example.test/doc", retrievedAt: NOW, quote: "approved" }],
        },
      },
      { urlSources: [{ url: "https://example.test/doc", retrievedAt: LATER, text: "Status: approved." }] },
    );
    if (urlQuoteWrongSnapshot.ok !== false) expect.unreachable();
    if (urlQuoteWrongSnapshot.error.rule !== "quote_not_verbatim") expect.unreachable();

    const urlQuoteMatched = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "External docs approve this.",
          basis: { variant: "reported" },
          evidence: [{ variant: "url", url: "https://example.test/doc", retrievedAt: NOW, quote: "approved" }],
        },
      },
      { urlSources: [{ url: "https://example.test/doc", retrievedAt: NOW, text: "Status: approved." }] },
    );
    if (!urlQuoteMatched.ok) expect.unreachable();

    const urlWithoutQuote = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "claim",
          statement: "Referenced external docs.",
          basis: { variant: "reported" },
          evidence: [{ variant: "url", url: "https://example.test/doc", retrievedAt: NOW }],
        },
      },
      {},
    );
    if (!urlWithoutQuote.ok) expect.unreachable();
  });

  // Why: rule 6 refuses a follow-up whose target is already final with stale_revision naming the
  // current finalizing entry ID, while accepting follow-ups on non-final targets.
  it("entry refuses follow-up on a final target with stale_revision and currentEntryId", () => {
    const res = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "correction",
          statement: "Late replacement.",
          reason: "Arrived after target was superseded.",
          basis: { variant: "reported" },
          follows: { entryId: "ev-target", relation: "replaces" },
          evidence: [{ variant: "object", ref: EVIDENCE_REF }],
        },
      },
      {
        target: {
          entry: {
            entryId: "ev-target",
            projectId: PROJECT_ID,
            position: 1,
            producer: RUN_ACTOR,
            body: reportedClaim(),
          },
          followUps: [
            {
              entryId: "ev-winner",
              position: 2,
              observedAt: LATER,
              relation: "replaces",
              kind: "correction",
              producer: RUN_ACTOR,
              basis: { variant: "reported" },
            },
          ],
        },
      },
    );
    if (res.ok !== false) expect.unreachable();
    if (res.error.rule !== "stale_revision") expect.unreachable();
    if (res.error.currentEntryId !== "ev-winner") expect.unreachable();
    if (res.error.standing !== "superseded") expect.unreachable();

    // A machine-scope owner decision citing _instance can confirm a project claim in entry() and
    // finalizes it in target.followUps when replacing it.
    const machineScopeFollowUp = entry(
      {
        projectId: PROJECT_ID,
        machineScope: true,
        producer: OWNER_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "decision",
          statement: "Confirm project claim under instance directive.",
          rationale: "Applies across projects.",
          basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
          follows: { entryId: "ev-target", relation: "confirms" },
          evidence: [{ variant: "citation", citationId: INSTANCE_OWNER_CITATION.citationId }],
        },
      },
      {
        citations: [INSTANCE_OWNER_CITATION],
        target: {
          entry: {
            entryId: "ev-target",
            projectId: PROJECT_ID,
            position: 1,
            producer: RUN_ACTOR,
            body: reportedClaim(),
          },
          followUps: [],
        },
      },
    );
    if (!machineScopeFollowUp.ok) expect.unreachable();

    const afterMachineScopeReplace = entry(
      {
        projectId: PROJECT_ID,
        producer: RUN_ACTOR,
        labels: CLEAN_LABELS,
        body: {
          variant: "correction",
          statement: "Late follow-up after instance decision replaced the target.",
          reason: "Should see stale_revision.",
          basis: { variant: "reported" },
          follows: { entryId: "ev-target", relation: "replaces" },
          evidence: [{ variant: "object", ref: EVIDENCE_REF }],
        },
      },
      {
        target: {
          entry: {
            entryId: "ev-target",
            projectId: PROJECT_ID,
            position: 1,
            producer: RUN_ACTOR,
            body: reportedClaim(),
          },
          followUps: [
            {
              entryId: "ev-ms-winner",
              position: 2,
              observedAt: LATER,
              relation: "replaces",
              kind: "decision",
              machineScope: true,
              producer: OWNER_ACTOR,
              basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
              citation: INSTANCE_OWNER_CITATION,
            },
          ],
        },
      },
    );
    if (afterMachineScopeReplace.ok !== false) expect.unreachable();
    if (afterMachineScopeReplace.error.rule !== "stale_revision") expect.unreachable();
    if (afterMachineScopeReplace.error.currentEntryId !== "ev-ms-winner") expect.unreachable();
  });
});
