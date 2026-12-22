// Black-box table-driven tests for derived entry standing: every relation x authority x basis
// against every non-final standing, off-page checks, owner confirmation protection, ledger order
// of racing follow-ups, facts, and agreement with contracts checkRules.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkRules,
  type EntryStanding,
  type EvidenceBasis,
  type EvidenceBody,
  type LedgerEntryView,
} from "@acharapakha/factory-contracts";
import { type StandingEntryInput, type StandingFollowUpInput, standing } from "@acharapakha/factory-domain-ledger";
import {
  CLEAN_LABELS,
  EVIDENCE_REF,
  FOREIGN_OWNER_CITATION,
  LATER,
  makeCheck,
  NOW,
  OWNER_ACTOR,
  OWNER_CITATION,
  PROJECT_ID,
  RUN_ACTOR,
  SERVICE_ACTOR,
  THIRD_PARTY_CITATION,
} from "./fixtures.ts";

type NonFinalStanding = "unverified" | "reported" | "verified" | "user_confirmed" | "pending";

function targetEntry(
  targetStanding: NonFinalStanding,
  authoredBy: "agent" | "trusted" | "owner" = "agent",
): StandingEntryInput {
  if (targetStanding === "pending") {
    return {
      entryId: "ev-target",
      projectId: PROJECT_ID,
      position: 1,
      producer: RUN_ACTOR,
      body: {
        variant: "suggestion",
        statement: "Consider caching this lookup.",
        reason: "Reduces repeated reads.",
        evidence: [],
      },
    };
  }
  if (targetStanding === "user_confirmed") {
    return {
      entryId: "ev-target",
      projectId: PROJECT_ID,
      position: 1,
      producer: OWNER_ACTOR,
      citation: OWNER_CITATION,
      body: {
        variant: "decision",
        statement: "Use strict mode.",
        rationale: "Owner decided.",
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
      },
    };
  }
  if (targetStanding === "verified") {
    const birthCheck = makeCheck({ entryId: "chk-birth", subjectId: EVIDENCE_REF.id, outcome: "passed" });
    return {
      entryId: "ev-target",
      projectId: PROJECT_ID,
      position: 1,
      producer: SERVICE_ACTOR,
      check: birthCheck,
      body: {
        variant: "claim",
        statement: "Build succeeded.",
        basis: { variant: "verified", checkId: birthCheck.entryId },
        evidence: [{ variant: "object", ref: EVIDENCE_REF }],
      },
    };
  }
  const producer = authoredBy === "trusted" ? SERVICE_ACTOR : RUN_ACTOR;
  const basis: EvidenceBasis =
    targetStanding === "unverified" ? { variant: "unverified", verifyBy: "Run CI." } : { variant: "reported" };
  return {
    entryId: "ev-target",
    projectId: PROJECT_ID,
    position: 1,
    producer,
    body: {
      variant: "claim",
      statement: "Claim statement.",
      basis,
      evidence: targetStanding === "reported" ? [{ variant: "object", ref: EVIDENCE_REF }] : [],
    },
  };
}

// Why: proves the complete authority x relation x basis matrix against every non-final standing,
// including rank rules for replacement and owner protection for user_confirmed entries.
test("standing folds every relation x authority x basis across all non-final standings", () => {
  const passedCheck = makeCheck({ entryId: "chk-pass", subjectId: "ev-target", outcome: "passed" });
  const failedCheck = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const ownEvidenceCheck = makeCheck({ entryId: "chk-own", subjectId: EVIDENCE_REF.id, outcome: "passed" });

  interface Case {
    readonly name: string;
    readonly target: NonFinalStanding;
    readonly targetAuthor?: "agent" | "trusted" | "owner";
    readonly followUp: Omit<StandingFollowUpInput, "entryId" | "position" | "observedAt">;
    readonly expectedStanding: EntryStanding;
    readonly expectedDisputed: boolean;
    readonly expectedEffective: boolean;
  }

  const cases: readonly Case[] = [
    // Owner follow-ups (basis owner + owner_verbatim citation)
    {
      name: "owner confirms unverified -> user_confirmed",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner confirms reported -> user_confirmed",
      target: "reported",
      followUp: {
        relation: "confirms",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner confirms verified -> user_confirmed",
      target: "verified",
      followUp: {
        relation: "confirms",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner confirms user_confirmed -> ineffective",
      target: "user_confirmed",
      followUp: {
        relation: "confirms",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: false,
      expectedEffective: false,
    },
    {
      name: "owner confirms pending -> accepted",
      target: "pending",
      followUp: {
        relation: "confirms",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "accepted",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner refutes user_confirmed -> refuted",
      target: "user_confirmed",
      followUp: {
        relation: "refutes",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "refuted",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner refutes pending -> rejected",
      target: "pending",
      followUp: {
        relation: "refutes",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "rejected",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "owner replaces user_confirmed -> superseded",
      target: "user_confirmed",
      followUp: {
        relation: "replaces",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
      expectedStanding: "superseded",
      expectedDisputed: false,
      expectedEffective: true,
    },

    // Trusted follow-ups
    {
      name: "trusted confirms with passed check raises unverified -> verified",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: passedCheck.entryId },
        check: passedCheck,
      },
      expectedStanding: "verified",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "trusted confirms with passed check raises reported -> verified",
      target: "reported",
      followUp: {
        relation: "confirms",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: passedCheck.entryId },
        check: passedCheck,
      },
      expectedStanding: "verified",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "trusted confirms with passed check on verified -> ineffective",
      target: "verified",
      followUp: {
        relation: "confirms",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: passedCheck.entryId },
        check: passedCheck,
      },
      expectedStanding: "verified",
      expectedDisputed: false,
      expectedEffective: false,
    },
    {
      name: "trusted confirms with reported raises unverified -> reported",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: SERVICE_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "trusted confirms with unverified -> ineffective",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: SERVICE_ACTOR,
        basis: { variant: "unverified", verifyBy: "Check later" },
      },
      expectedStanding: "unverified",
      expectedDisputed: false,
      expectedEffective: false,
    },
    {
      name: "trusted refutes verified with failed check -> refuted",
      target: "verified",
      followUp: {
        relation: "refutes",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: failedCheck.entryId },
        check: failedCheck,
      },
      expectedStanding: "refuted",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "trusted refutes user_confirmed even with failed check -> disputed",
      target: "user_confirmed",
      followUp: {
        relation: "refutes",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: failedCheck.entryId },
        check: failedCheck,
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "trusted refutes reported with reported basis (no check) -> disputed",
      target: "reported",
      followUp: {
        relation: "refutes",
        producer: SERVICE_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "trusted replaces verified with verified basis (rank 2 >= 2) -> superseded",
      target: "verified",
      followUp: {
        relation: "replaces",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: ownEvidenceCheck.entryId },
        check: ownEvidenceCheck,
        evidenceItemIds: [EVIDENCE_REF.id],
      },
      expectedStanding: "superseded",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "trusted replaces verified with reported basis (rank 1 < 2) -> disputed",
      target: "verified",
      followUp: {
        relation: "replaces",
        producer: SERVICE_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "verified",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "trusted replaces user_confirmed with verified basis (rank 2 < 3) -> disputed",
      target: "user_confirmed",
      followUp: {
        relation: "replaces",
        producer: SERVICE_ACTOR,
        basis: { variant: "verified", checkId: ownEvidenceCheck.entryId },
        check: ownEvidenceCheck,
        evidenceItemIds: [EVIDENCE_REF.id],
      },
      expectedStanding: "user_confirmed",
      expectedDisputed: true,
      expectedEffective: true,
    },

    // Agent follow-ups
    {
      name: "agent confirms unverified with reported -> reported",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "agent confirms unverified with unverified -> ineffective",
      target: "unverified",
      followUp: {
        relation: "confirms",
        producer: RUN_ACTOR,
        basis: { variant: "unverified", verifyBy: "Still needs check" },
      },
      expectedStanding: "unverified",
      expectedDisputed: false,
      expectedEffective: false,
    },
    {
      name: "agent confirms reported with reported -> ineffective",
      target: "reported",
      followUp: {
        relation: "confirms",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: false,
      expectedEffective: false,
    },
    {
      name: "agent refutes reported -> disputed",
      target: "reported",
      followUp: {
        relation: "refutes",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "agent replaces agent reported with reported (rank 1 >= 1) -> superseded",
      target: "reported",
      targetAuthor: "agent",
      followUp: {
        relation: "replaces",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "superseded",
      expectedDisputed: false,
      expectedEffective: true,
    },
    {
      name: "agent replaces trusted reported with reported (target not agent) -> disputed",
      target: "reported",
      targetAuthor: "trusted",
      followUp: {
        relation: "replaces",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "reported",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "agent replaces agent reported with unverified (rank 0 < 1) -> disputed",
      target: "reported",
      targetAuthor: "agent",
      followUp: {
        relation: "replaces",
        producer: RUN_ACTOR,
        basis: { variant: "unverified", verifyBy: "Run tests" },
      },
      expectedStanding: "reported",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "agent replaces agent reported with suggestion (rank 0 < 1) -> disputed",
      target: "reported",
      targetAuthor: "agent",
      followUp: {
        relation: "replaces",
        producer: RUN_ACTOR,
        basis: "suggestion",
      },
      expectedStanding: "reported",
      expectedDisputed: true,
      expectedEffective: true,
    },
    {
      name: "agent replaces verified with reported (rank 1 < 2) -> disputed",
      target: "verified",
      followUp: {
        relation: "replaces",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      },
      expectedStanding: "verified",
      expectedDisputed: true,
      expectedEffective: true,
    },
  ];

  for (const c of cases) {
    const res = standing(targetEntry(c.target, c.targetAuthor), [
      { entryId: "ev-f1", position: 2, observedAt: LATER, ...c.followUp },
    ]);
    assert.ok(res.ok, `${c.name}: unexpected error`);
    assert.equal(res.value.standing, c.expectedStanding, `${c.name}: standing`);
    assert.equal(res.value.disputed, c.expectedDisputed, `${c.name}: disputed`);
    assert.equal(res.value.followUps[0]?.effective, c.expectedEffective, `${c.name}: effective`);
  }
});

// Why: a check bound to another entry or missing from the resolved inputs proves nothing about
// this target, so a trusted confirm has no effect and a trusted refute degrades to disputed.
test("standing rejects checks bound to another entry or missing checks", () => {
  const wrongSubject = makeCheck({ entryId: "chk-other", subjectId: "ev-different", outcome: "passed" });
  const wrongOutcome = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const missingCheckConfirm = standing(targetEntry("reported"), [
    {
      entryId: "ev-f1",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: "chk-missing" },
    },
  ]);
  assert.ok(missingCheckConfirm.ok);
  assert.equal(missingCheckConfirm.value.standing, "reported");
  assert.equal(missingCheckConfirm.value.followUps[0]?.effective, false);

  const wrongSubjectConfirm = standing(targetEntry("reported"), [
    {
      entryId: "ev-f2",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: wrongSubject.entryId },
      check: wrongSubject,
    },
  ]);
  assert.ok(wrongSubjectConfirm.ok);
  assert.equal(wrongSubjectConfirm.value.standing, "reported");
  assert.equal(wrongSubjectConfirm.value.followUps[0]?.effective, false);

  const wrongOutcomeConfirm = standing(targetEntry("reported"), [
    {
      entryId: "ev-f3",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: wrongOutcome.entryId },
      check: wrongOutcome,
    },
  ]);
  assert.ok(wrongOutcomeConfirm.ok);
  assert.equal(wrongOutcomeConfirm.value.standing, "reported");
  assert.equal(wrongOutcomeConfirm.value.followUps[0]?.effective, false);

  const missingCheckRefute = standing(targetEntry("verified"), [
    {
      entryId: "ev-f4",
      position: 2,
      observedAt: LATER,
      relation: "refutes",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: "chk-missing" },
    },
  ]);
  assert.ok(missingCheckRefute.ok);
  assert.equal(missingCheckRefute.value.standing, "verified");
  assert.equal(missingCheckRefute.value.disputed, true);
});

// Why: once the owner confirms an agent's claim, the entry's standing is user_confirmed and
// neither an agent nor a trusted check can overturn it — it stays standing and is marked disputed.
test("an agent claim confirmed by the owner is protected against later non-owner challenges", () => {
  const failedCheck = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const res = standing(targetEntry("reported", "agent"), [
    {
      entryId: "ev-owner-confirm",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      citation: OWNER_CITATION,
    },
    {
      entryId: "ev-agent-replace",
      position: 3,
      observedAt: LATER,
      relation: "replaces",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
    {
      entryId: "ev-trusted-refute",
      position: 4,
      observedAt: LATER,
      relation: "refutes",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: failedCheck.entryId },
      check: failedCheck,
    },
  ]);
  assert.ok(res.ok);
  assert.equal(res.value.standing, "user_confirmed");
  assert.equal(res.value.disputed, true);
  assert.deepEqual(
    res.value.followUps.map((f) => [f.entryId, f.effective]),
    [
      ["ev-owner-confirm", true],
      ["ev-agent-replace", true],
      ["ev-trusted-refute", true],
    ],
  );
});

// Why: ledger position decides the fold order regardless of input array order, so two racing
// corrections resolve identically everywhere with the first in ledger order winning.
test("standing sorts follow-ups by ledger position and marks the losing racing correction ineffective", () => {
  const failedCheck = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const followUpRefute: StandingFollowUpInput = {
    entryId: "ev-race-refute",
    position: 5,
    observedAt: LATER,
    relation: "refutes",
    producer: SERVICE_ACTOR,
    basis: { variant: "verified", checkId: failedCheck.entryId },
    check: failedCheck,
  };
  const followUpReplace: StandingFollowUpInput = {
    entryId: "ev-race-replace",
    position: 2,
    observedAt: LATER,
    relation: "replaces",
    producer: RUN_ACTOR,
    basis: { variant: "reported" },
  };

  // Pass out of ledger order: position 5 before position 2.
  const res = standing(targetEntry("reported", "agent"), [followUpRefute, followUpReplace]);
  assert.ok(res.ok);
  assert.equal(res.value.standing, "superseded");
  assert.deepEqual(
    res.value.followUps.map((f) => [f.entryId, f.effective]),
    [
      ["ev-race-replace", true],
      ["ev-race-refute", false],
    ],
  );
});

// Why: invalid, duplicate, or out-of-range ledger positions and invalid birth checks/citations
// must fail closed rather than silently picking an arbitrary order or standing.
test("standing fails closed on invalid positions, duplicate follow-ups, or unverified birth", () => {
  const dupPos = standing(targetEntry("reported"), [
    {
      entryId: "ev-1",
      position: 2,
      observedAt: LATER,
      relation: "refutes",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
    {
      entryId: "ev-2",
      position: 2,
      observedAt: LATER,
      relation: "refutes",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
  ]);
  assert.equal(dupPos.ok, false);
  assert.equal(dupPos.error.rule, "invalid_position");

  const beforeTarget = standing(targetEntry("reported"), [
    {
      entryId: "ev-1",
      position: 1,
      observedAt: LATER,
      relation: "refutes",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
  ]);
  assert.equal(beforeTarget.ok, false);
  assert.equal(beforeTarget.error.rule, "invalid_position");

  const missingBirthCheck = standing({
    entryId: "ev-v",
    projectId: PROJECT_ID,
    position: 1,
    producer: SERVICE_ACTOR,
    body: {
      variant: "claim",
      statement: "Verified without check.",
      basis: { variant: "verified", checkId: "chk-missing" },
      evidence: [{ variant: "object", ref: EVIDENCE_REF }],
    },
  });
  assert.equal(missingBirthCheck.ok, false);
  assert.equal(missingBirthCheck.error.rule, "invalid_birth_check");

  const foreignOwnerBirth = standing({
    entryId: "ev-o",
    projectId: PROJECT_ID,
    position: 1,
    producer: OWNER_ACTOR,
    citation: FOREIGN_OWNER_CITATION,
    body: {
      variant: "claim",
      statement: "Foreign citation.",
      basis: { variant: "owner", citationId: FOREIGN_OWNER_CITATION.citationId },
      evidence: [{ variant: "citation", citationId: FOREIGN_OWNER_CITATION.citationId }],
    },
  });
  assert.equal(foreignOwnerBirth.ok, false);
  assert.equal(foreignOwnerBirth.error.rule, "invalid_birth_citation");

  const thirdPartyOwnerBirth = standing({
    entryId: "ev-o2",
    projectId: PROJECT_ID,
    position: 1,
    producer: OWNER_ACTOR,
    citation: THIRD_PARTY_CITATION,
    body: {
      variant: "claim",
      statement: "Third-party citation.",
      basis: { variant: "owner", citationId: THIRD_PARTY_CITATION.citationId },
      evidence: [{ variant: "citation", citationId: THIRD_PARTY_CITATION.citationId }],
    },
  });
  assert.equal(thirdPartyOwnerBirth.ok, false);
  assert.equal(thirdPartyOwnerBirth.error.rule, "invalid_birth_citation");
});

// Why: machine facts are observations and carry no standing; a LedgerEntryView assembled from
// domain standing agrees with contracts checkRules.
test("facts have no standing and derived LedgerEntryView passes contracts checkRules", () => {
  const factBody: EvidenceBody = {
    variant: "fact",
    statement: "Check passed.",
    factType: "verification_check",
    subjectId: "ev-target",
    outcome: "passed",
    evidence: [],
  };
  const factRes = standing({
    entryId: "ev-fact",
    projectId: PROJECT_ID,
    position: 1,
    producer: SERVICE_ACTOR,
    body: factBody,
  });
  assert.ok(factRes.ok);
  assert.equal(factRes.value.standing, undefined);
  assert.equal(factRes.value.disputed, false);

  const claimEntry = targetEntry("unverified", "agent");
  const passedCheck = makeCheck({ entryId: "chk-1", subjectId: "ev-target", outcome: "passed" });
  const folded = standing(claimEntry, [
    {
      entryId: "ev-confirm-1",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: passedCheck.entryId },
      check: passedCheck,
    },
    {
      entryId: "ev-owner-1",
      position: 3,
      observedAt: LATER,
      relation: "confirms",
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      citation: OWNER_CITATION,
    },
  ]);
  assert.ok(folded.ok);
  assert.ok(folded.value.standing !== undefined);
  const view: LedgerEntryView = {
    ref: {
      projectId: PROJECT_ID,
      kind: "ledger_entry",
      id: claimEntry.entryId,
      schemaId: "urn:factory:evidence:EvidenceBody:1",
      labels: CLEAN_LABELS,
      provenanceRef: "prov-entry-1",
    },
    body: claimEntry.body,
    producer: claimEntry.producer,
    observedAt: NOW,
    committedAt: NOW,
    standing: folded.value.standing,
    disputed: folded.value.disputed,
    followUps: [...folded.value.followUps],
    labels: CLEAN_LABELS,
  };
  assert.deepEqual(checkRules(view, { projectId: PROJECT_ID }), []);
});
