// Black-box table-driven tests for derived entry standing: exhaustive matrix over
// (standing x author) x relation x authority x basis x check validity with contracts checkRules
// agreement on every view, multi-step owner protection, racing corrections, actor/instance
// matching, follow-up kind/scope citation validation, error paths, and facts.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Citation,
  checkRules,
  type EntryStanding,
  type EvidenceBasis,
  type EvidenceBody,
  type EvidenceView,
  type LedgerEntryView,
  validateLedgerEntryView,
  validateToolOutput,
} from "@acharapakha/factory-contracts";
import {
  type Authority,
  entry,
  type ResolvedCheck,
  type StandingEntryInput,
  type StandingFollowUpInput,
  type StandingResult,
  standing,
} from "@acharapakha/factory-domain/ledger";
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
  OTHER_PROJECT_ID,
  OWNER_ACTOR,
  OWNER_CITATION,
  PROJECT_ID,
  RUN_ACTOR,
  SERVICE_ACTOR,
  THIRD_PARTY_CITATION,
} from "./fixtures.ts";

type NonFinalStanding = "unverified" | "reported" | "verified" | "user_confirmed" | "pending";
type Relation = "confirms" | "refutes" | "replaces";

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

function toLedgerEntryView(target: StandingEntryInput, folded: StandingResult): LedgerEntryView {
  return {
    ref: {
      projectId: PROJECT_ID,
      kind: "ledger_entry",
      id: target.entryId,
      schemaId: "urn:factory:evidence:EvidenceBody:1",
      labels: CLEAN_LABELS,
      provenanceRef: "prov-entry-1",
    },
    body: target.body,
    ...(target.machineScope ? { machineScope: true } : {}),
    producer: target.producer,
    observedAt: NOW,
    committedAt: NOW,
    ...(folded.standing !== undefined ? { standing: folded.standing } : {}),
    disputed: folded.disputed,
    followUps: [...folded.followUps],
    labels: CLEAN_LABELS,
  };
}

function toCheckFactView(check: ResolvedCheck): LedgerEntryView {
  return {
    ref: {
      projectId: PROJECT_ID,
      kind: "ledger_entry",
      id: check.entryId,
      schemaId: "urn:factory:evidence:EvidenceBody:1",
      labels: CLEAN_LABELS,
      provenanceRef: "prov-check-1",
    },
    body: check.body,
    producer: check.producer,
    observedAt: NOW,
    committedAt: NOW,
    disputed: false,
    followUps: [],
    labels: CLEAN_LABELS,
  };
}

const standings: readonly EntryStanding[] = [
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

// No single-field exceptions here. Even when an off-page follow-up's basis is hidden,
// changing its effect alone would contradict the standing or the aggregate dispute flag.
function assertContradictions(page: EvidenceView, label: string): void {
  const result = validateToolOutput("evidence_read", page, { projectId: PROJECT_ID });
  assert.ok(result.ok, `${label}: ${JSON.stringify(result)}`);
  for (const [index, view] of page.entries.entries()) {
    function refuse(changed: LedgerEntryView, field: string): void {
      const entries = page.entries.with(index, changed);
      assert.ok(
        checkRules({ ...page, entries }, { projectId: PROJECT_ID }).some((v) => v.rule === "entry-standing"),
        `${label}: ${changed.ref.id} accepted ${field}`,
      );
    }
    for (const standing of standings) {
      if (standing !== view.standing) refuse({ ...view, standing }, `standing=${standing}`);
    }
    refuse({ ...view, disputed: !view.disputed }, "flipped entry dispute");
    for (const [i, followUp] of view.followUps.entries()) {
      for (const field of ["effective", "disputed"] as const) {
        const flipped = { ...followUp, [field]: !followUp[field] };
        refuse({ ...view, followUps: view.followUps.with(i, flipped) }, `flipped ${field}`);
      }
    }
  }
}

// Why: proves the full relation x authority x basis x standing x check-validity matrix in one
// generated table test and asserts contract schema and checkRules agreement on every resulting
// LedgerEntryView and EvidenceView page.
test("standing full matrix (relation x authority x basis x standing x check validity) agrees with contracts checkRules", () => {
  const TARGETS: readonly {
    readonly standing: NonFinalStanding;
    readonly authoredBy: "agent" | "trusted" | "owner";
  }[] = [
    { standing: "unverified", authoredBy: "agent" },
    { standing: "unverified", authoredBy: "trusted" },
    { standing: "reported", authoredBy: "agent" },
    { standing: "reported", authoredBy: "trusted" },
    { standing: "verified", authoredBy: "trusted" },
    { standing: "user_confirmed", authoredBy: "owner" },
    { standing: "pending", authoredBy: "agent" },
  ];
  const RELATIONS: readonly Relation[] = ["confirms", "refutes", "replaces"];

  type CheckValidity =
    "n/a" | "valid" | "missing" | "wrong_subject" | "wrong_outcome" | "untrusted_producer" | "foreign_project";
  type BasisKind = "owner" | "verified" | "reported" | "unverified" | "suggestion";

  interface FollowUpProfile {
    readonly label: string;
    readonly expectedAuthority: Authority;
    readonly basisKind: BasisKind;
    readonly checkValidity: CheckValidity;
    readonly build: (relation: Relation) => StandingFollowUpInput;
  }

  function makeVerifiedCheck(relation: Relation, validity: Exclude<CheckValidity, "n/a" | "missing">): ResolvedCheck {
    const validOutcome = relation === "refutes" ? "failed" : "passed";
    const validSubject = relation === "replaces" ? EVIDENCE_REF.id : "ev-target";
    switch (validity) {
      case "valid":
        return makeCheck({ entryId: "chk-fu", subjectId: validSubject, outcome: validOutcome });
      case "wrong_subject":
        return makeCheck({ entryId: "chk-fu", subjectId: "ev-unrelated", outcome: validOutcome });
      case "wrong_outcome":
        return makeCheck({
          entryId: "chk-fu",
          subjectId: validSubject,
          outcome: validOutcome === "passed" ? "failed" : "passed",
        });
      case "untrusted_producer":
        return makeCheck({ entryId: "chk-fu", subjectId: validSubject, outcome: validOutcome, producer: RUN_ACTOR });
      case "foreign_project":
        return makeCheck({
          entryId: "chk-fu",
          projectId: OTHER_PROJECT_ID,
          subjectId: validSubject,
          outcome: validOutcome,
        });
    }
  }

  const PROFILES: readonly FollowUpProfile[] = [
    {
      label: "owner/owner",
      expectedAuthority: "owner",
      basisKind: "owner",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: relation === "confirms" ? "decision" : "correction",
        producer: OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      }),
    },
    {
      label: "trusted/unverified",
      expectedAuthority: "trusted",
      basisKind: "unverified",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "claim",
        producer: SERVICE_ACTOR,
        basis: { variant: "unverified", verifyBy: "Run check." },
      }),
    },
    {
      label: "trusted/reported",
      expectedAuthority: "trusted",
      basisKind: "reported",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "claim",
        producer: SERVICE_ACTOR,
        basis: { variant: "reported" },
      }),
    },
    {
      label: "trusted/suggestion",
      expectedAuthority: "trusted",
      basisKind: "suggestion",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "suggestion",
        producer: SERVICE_ACTOR,
        basis: "suggestion",
      }),
    },
    ...(["valid", "missing", "wrong_subject", "wrong_outcome", "untrusted_producer", "foreign_project"] as const).map(
      (validity): FollowUpProfile => ({
        label: `trusted/verified/${validity}`,
        expectedAuthority: "trusted",
        basisKind: "verified",
        checkValidity: validity,
        build: (relation) => {
          const check = validity === "missing" ? undefined : makeVerifiedCheck(relation, validity);
          return {
            entryId: "ev-f1",
            position: 2,
            observedAt: LATER,
            relation,
            kind: relation === "confirms" ? "claim" : "correction",
            producer: SERVICE_ACTOR,
            basis: { variant: "verified", checkId: "chk-fu" },
            ...(check !== undefined ? { check } : {}),
            ...(relation === "replaces" ? { evidenceItemIds: [EVIDENCE_REF.id] } : {}),
          };
        },
      }),
    ),
    {
      label: "agent/unverified",
      expectedAuthority: "agent",
      basisKind: "unverified",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "claim",
        producer: RUN_ACTOR,
        basis: { variant: "unverified", verifyBy: "Run tests." },
      }),
    },
    {
      label: "agent/reported",
      expectedAuthority: "agent",
      basisKind: "reported",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "claim",
        producer: RUN_ACTOR,
        basis: { variant: "reported" },
      }),
    },
    {
      label: "agent/suggestion",
      expectedAuthority: "agent",
      basisKind: "suggestion",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "suggestion",
        producer: RUN_ACTOR,
        basis: "suggestion",
      }),
    },
    ...(["valid", "missing"] as const).map(
      (validity): FollowUpProfile => ({
        label: `agent/verified/${validity}`,
        expectedAuthority: "agent",
        basisKind: "verified",
        checkValidity: validity,
        build: (relation) => {
          const check = validity === "missing" ? undefined : makeVerifiedCheck(relation, validity);
          return {
            entryId: "ev-f1",
            position: 2,
            observedAt: LATER,
            relation,
            kind: "claim",
            producer: RUN_ACTOR,
            basis: { variant: "verified", checkId: "chk-fu" },
            ...(check !== undefined ? { check } : {}),
            ...(relation === "replaces" ? { evidenceItemIds: [EVIDENCE_REF.id] } : {}),
          };
        },
      }),
    ),
    {
      label: "agent/invalid-owner-citation",
      expectedAuthority: "agent",
      basisKind: "owner",
      checkValidity: "n/a",
      build: (relation) => ({
        entryId: "ev-f1",
        position: 2,
        observedAt: LATER,
        relation,
        kind: "decision",
        producer: OTHER_OWNER_ACTOR,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      }),
    },
  ];

  const rankOfState: Record<NonFinalStanding, number> = {
    unverified: 0,
    pending: 0,
    reported: 1,
    verified: 2,
    user_confirmed: 3,
  };

  function expectedOutcome(
    targetStanding: NonFinalStanding,
    targetIsAgent: boolean,
    relation: Relation,
    profile: FollowUpProfile,
  ): { readonly standing: EntryStanding; readonly disputed: boolean; readonly effective: boolean } {
    if (profile.expectedAuthority === "owner") {
      if (relation === "confirms") {
        if (targetStanding === "pending") return { standing: "accepted", disputed: false, effective: true };
        if (targetStanding === "user_confirmed")
          return { standing: "user_confirmed", disputed: false, effective: false };
        return { standing: "user_confirmed", disputed: false, effective: true };
      }
      if (relation === "refutes") {
        return { standing: targetStanding === "pending" ? "rejected" : "refuted", disputed: false, effective: true };
      }
      return { standing: "superseded", disputed: false, effective: true };
    }

    if (profile.expectedAuthority === "trusted") {
      if (relation === "confirms") {
        if (profile.basisKind === "verified" && profile.checkValidity === "valid") {
          if (targetStanding === "unverified" || targetStanding === "reported") {
            return { standing: "verified", disputed: false, effective: true };
          }
          return { standing: targetStanding, disputed: false, effective: false };
        }
        if (profile.basisKind === "reported" && targetStanding === "unverified") {
          return { standing: "reported", disputed: false, effective: true };
        }
        return { standing: targetStanding, disputed: false, effective: false };
      }
      if (relation === "refutes") {
        if (
          profile.basisKind === "verified" &&
          profile.checkValidity === "valid" &&
          targetStanding !== "user_confirmed"
        ) {
          if (targetStanding === "pending") return { standing: "pending", disputed: false, effective: false };
          return { standing: "refuted", disputed: false, effective: true };
        }
        return { standing: targetStanding, disputed: true, effective: true };
      }
      // replaces
      const rank =
        profile.basisKind === "unverified" || profile.basisKind === "suggestion"
          ? 0
          : profile.basisKind === "reported"
            ? 1
            : profile.basisKind === "verified" && profile.checkValidity === "valid"
              ? 2
              : null;
      if (rank !== null && rank >= rankOfState[targetStanding]) {
        return { standing: "superseded", disputed: false, effective: true };
      }
      return { standing: targetStanding, disputed: true, effective: true };
    }

    // agent
    if (relation === "confirms") {
      if (profile.basisKind === "reported" && targetStanding === "unverified") {
        return { standing: "reported", disputed: false, effective: true };
      }
      return { standing: targetStanding, disputed: false, effective: false };
    }
    if (relation === "refutes") {
      return { standing: targetStanding, disputed: true, effective: true };
    }
    // replaces
    const rank =
      profile.basisKind === "unverified" || profile.basisKind === "suggestion"
        ? 0
        : profile.basisKind === "reported"
          ? 1
          : null;
    if (targetIsAgent && rank !== null && rank >= rankOfState[targetStanding]) {
      return { standing: "superseded", disputed: false, effective: true };
    }
    return { standing: targetStanding, disputed: true, effective: true };
  }

  let checked = 0;
  for (const t of TARGETS) {
    const target = targetEntry(t.standing, t.authoredBy);
    const targetIsAgent = t.authoredBy === "agent";
    for (const relation of RELATIONS) {
      for (const profile of PROFILES) {
        const label = `${t.standing}(${t.authoredBy}) <- ${relation} by ${profile.label}`;
        const followUp = profile.build(relation);
        const res = standing(target, [followUp]);
        assert.ok(res.ok, `${label}: unexpected error`);

        const want = expectedOutcome(t.standing, targetIsAgent, relation, profile);
        assert.equal(res.value.standing, want.standing, `${label}: standing`);
        assert.equal(res.value.disputed, want.disputed, `${label}: disputed`);
        const evaluated = res.value.followUps[0];
        assert.ok(evaluated !== undefined, `${label}: missing evaluated follow-up`);
        assert.equal(evaluated.authority, profile.expectedAuthority, `${label}: authority`);
        assert.equal(evaluated.effective, want.effective, `${label}: effective`);
        assert.equal(evaluated.disputed, want.disputed ? true : undefined, `${label}: followUp.disputed`);

        // Standalone LedgerEntryView must validate and pass contracts checkRules.
        const view = toLedgerEntryView(target, res.value);
        assert.equal(validateLedgerEntryView(view), true, `${label}: LedgerEntryView schema`);
        assert.deepEqual(checkRules(view, { projectId: PROJECT_ID }), [], `${label}: LedgerEntryView checkRules`);

        // Page-level EvidenceView with referenced citations and valid checks must also pass checkRules.
        const pageEntries: LedgerEntryView[] = [view];
        const pageCitations: Citation[] = [];
        if (target.citation !== undefined) pageCitations.push(target.citation);
        if (
          evaluated.citationId !== undefined &&
          followUp.citation !== undefined &&
          !pageCitations.includes(followUp.citation)
        ) {
          pageCitations.push(followUp.citation);
        }
        if (target.check !== undefined) pageEntries.push(toCheckFactView(target.check));
        if (evaluated.checkId !== undefined && followUp.check !== undefined) {
          pageEntries.push(toCheckFactView(followUp.check));
        }
        const page: EvidenceView = { entries: pageEntries, citations: pageCitations };
        assertContradictions(page, label);
        // Coordinated edits can preserve the aggregate flag while hiding a mandatory transition.
        if (view.standing === "refuted" && evaluated.checkId !== undefined) {
          const forged = {
            ...view,
            standing: t.standing,
            disputed: true,
            followUps: [{ ...evaluated, disputed: true }],
          };
          assert.ok(
            checkRules({ ...page, entries: pageEntries.with(0, forged) }).some((v) => v.rule === "entry-standing"),
            label,
          );
        }
        checked += 1;
      }
    }
  }
  assert.equal(checked, TARGETS.length * RELATIONS.length * PROFILES.length);
});

test("a trusted failed target check cannot be presented as a dispute on a verified claim", () => {
  const target = targetEntry("verified");
  assert.ok(target.check);
  const check = makeCheck({ outcome: "failed", subjectId: target.entryId });
  const correction: StandingEntryInput = {
    entryId: "ev-correction",
    projectId: PROJECT_ID,
    producer: SERVICE_ACTOR,
    check,
    body: {
      variant: "correction",
      statement: "Build failed.",
      reason: "Check failed.",
      follows: { relation: "refutes", entryId: target.entryId },
      basis: { variant: "verified", checkId: check.entryId },
      evidence: [],
    },
  };
  const result = standing(target, [
    {
      entryId: correction.entryId,
      producer: correction.producer,
      position: 2,
      observedAt: LATER,
      kind: "correction",
      relation: "refutes",
      basis: { variant: "verified", checkId: check.entryId },
      check,
    },
  ]);
  const source = standing(correction);
  assert.ok(result.ok && source.ok);
  assert.equal(result.value.standing, "refuted");
  const view = toLedgerEntryView(target, result.value);
  const evidence = [toCheckFactView(target.check), toCheckFactView(check), toLedgerEntryView(correction, source.value)];
  const page = { entries: [view, ...evidence], citations: [] };
  assertContradictions(page, "verified correction");
  const forged = {
    ...view,
    standing: "verified",
    disputed: true,
    followUps: view.followUps.map((f) => ({ ...f, disputed: true })),
  };
  assert.ok(checkRules({ entries: [forged, ...evidence], citations: [] }).some((v) => v.rule === "entry-standing"));
  // Dropping the check from the trail cannot hide the correction's visible verified basis.
  const hidden = { ...forged, followUps: forged.followUps.map(({ checkId: _checkId, ...f }) => f) };
  assert.ok(checkRules({ entries: [hidden, ...evidence], citations: [] }).some((v) => v.rule === "entry-standing"));
});

// Why: once the owner confirms an agent's claim, the entry's standing is user_confirmed and
// neither an agent nor a trusted check can overturn it — it stays standing and is marked disputed.
test("an agent claim confirmed by the owner is protected against later non-owner challenges", () => {
  const target = targetEntry("reported", "agent");
  const failedCheck = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const res = standing(target, [
    {
      entryId: "ev-owner-confirm",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      kind: "decision",
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
      citation: OWNER_CITATION,
    },
    {
      entryId: "ev-agent-replace",
      position: 3,
      observedAt: LATER,
      relation: "replaces",
      kind: "correction",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
    {
      entryId: "ev-trusted-refute",
      position: 4,
      observedAt: LATER,
      relation: "refutes",
      kind: "correction",
      producer: SERVICE_ACTOR,
      basis: { variant: "verified", checkId: failedCheck.entryId },
      check: failedCheck,
    },
  ]);
  assert.ok(res.ok);
  assert.equal(res.value.standing, "user_confirmed");
  assert.equal(res.value.disputed, true);
  assert.deepEqual(
    res.value.followUps.map((f) => [f.entryId, f.effective, f.disputed]),
    [
      ["ev-owner-confirm", true, undefined],
      ["ev-agent-replace", true, true],
      ["ev-trusted-refute", true, true],
    ],
  );
  const view = toLedgerEntryView(target, res.value);
  assert.deepEqual(checkRules(view, { projectId: PROJECT_ID }), []);
  assertContradictions(
    { entries: [view, toCheckFactView(failedCheck)], citations: [OWNER_CITATION] },
    "owner protection",
  );
});

// Why: ledger position decides the fold order regardless of input array order, so two racing
// corrections resolve identically everywhere with the first in ledger order winning.
test("standing sorts follow-ups by ledger position and marks the losing racing correction ineffective", () => {
  const target = targetEntry("reported", "agent");
  const failedCheck = makeCheck({ entryId: "chk-fail", subjectId: "ev-target", outcome: "failed" });
  const followUpRefute: StandingFollowUpInput = {
    entryId: "ev-race-refute",
    position: 5,
    observedAt: LATER,
    relation: "refutes",
    kind: "correction",
    producer: SERVICE_ACTOR,
    basis: { variant: "verified", checkId: failedCheck.entryId },
    check: failedCheck,
  };
  const followUpReplace: StandingFollowUpInput = {
    entryId: "ev-race-replace",
    position: 2,
    observedAt: LATER,
    relation: "replaces",
    kind: "correction",
    producer: RUN_ACTOR,
    basis: { variant: "reported" },
  };

  // Pass out of ledger order: position 5 before position 2.
  const res = standing(target, [followUpRefute, followUpReplace]);
  assert.ok(res.ok);
  assert.equal(res.value.standing, "superseded");
  assert.deepEqual(
    res.value.followUps.map((f) => [f.entryId, f.effective]),
    [
      ["ev-race-replace", true],
      ["ev-race-refute", false],
    ],
  );
  const view = toLedgerEntryView(target, res.value);
  assert.deepEqual(checkRules(view, { projectId: PROJECT_ID }), []);
  assertContradictions({ entries: [view, toCheckFactView(failedCheck)], citations: [] }, "racing corrections");
});

// Why: an owner citation counts only for the same person (actorId) and factory instance (instanceId)
// for both birth entries and follow-ups; a different human or instance cannot supersede user_confirmed
// or even unverified entries with an unmatched owner citation.
test("standing requires matching actorId and instanceId on owner citations for birth and follow-ups", () => {
  for (const imposter of [OTHER_OWNER_ACTOR, OTHER_INSTANCE_OWNER_ACTOR]) {
    const birthRes = standing({
      entryId: "ev-birth-imp",
      projectId: PROJECT_ID,
      position: 1,
      producer: imposter,
      citation: OWNER_CITATION,
      body: {
        variant: "decision",
        statement: "Impersonated owner decision.",
        rationale: "Wrong actor or instance.",
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        evidence: [{ variant: "citation", citationId: OWNER_CITATION.citationId }],
      },
    });
    assert.equal(birthRes.ok, false);
    assert.equal(birthRes.error.rule, "invalid_birth_citation");

    const local = imposter.instanceId === OWNER_ACTOR.instanceId;
    const supersedeConfirmed = standing(targetEntry("user_confirmed", "owner"), [
      {
        entryId: "ev-f-imp",
        position: 2,
        observedAt: LATER,
        relation: "replaces",
        kind: "correction",
        producer: imposter,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
    ]);
    assert.ok(supersedeConfirmed.ok);
    assert.equal(supersedeConfirmed.value.standing, "user_confirmed");
    assert.equal(supersedeConfirmed.value.disputed, local);
    assert.equal(supersedeConfirmed.value.followUps[0]?.authority, local ? "agent" : undefined);

    const supersedeUnverified = standing(targetEntry("unverified", "agent"), [
      {
        entryId: "ev-f-imp-u",
        position: 2,
        observedAt: LATER,
        relation: "replaces",
        kind: "correction",
        producer: imposter,
        basis: { variant: "owner", citationId: OWNER_CITATION.citationId },
        citation: OWNER_CITATION,
      },
    ]);
    assert.ok(supersedeUnverified.ok);
    assert.equal(supersedeUnverified.value.standing, "unverified");
    assert.equal(supersedeUnverified.value.disputed, local);
  }
});

const foreignCitation = { ...OWNER_CITATION, citationId: "cit-foreign-instance", actor: OTHER_INSTANCE_OWNER_ACTOR };

test("entry refuses a replacement from another instance even with its own owner citation", () => {
  const target = targetEntry("user_confirmed");
  const result = entry(
    {
      producer: OTHER_INSTANCE_OWNER_ACTOR,
      projectId: PROJECT_ID,
      labels: CLEAN_LABELS,
      body: {
        variant: "correction",
        statement: "Replace the decision.",
        reason: "New requirements.",
        follows: { entryId: target.entryId, relation: "replaces" },
        basis: { variant: "owner", citationId: foreignCitation.citationId },
        evidence: [],
      },
    },
    { citations: [foreignCitation], target: { entry: target, followUps: [] } },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.rule, "target_not_resolved");
});

test("standing ignores foreign replacements and keeps a single-instance trail", () => {
  const target = targetEntry("user_confirmed");
  for (const citation of [foreignCitation, OWNER_CITATION]) {
    const result = standing(target, [
      {
        entryId: "ev-f-foreign",
        position: 2,
        observedAt: LATER,
        relation: "replaces",
        kind: "correction",
        producer: OTHER_INSTANCE_OWNER_ACTOR,
        basis: { variant: "owner", citationId: citation.citationId },
        citation,
      },
    ]);
    assert.ok(result.ok);
    assert.equal(result.value.standing, "user_confirmed");
    assert.deepEqual(result.value.followUps, []);
    const view = toLedgerEntryView(target, result.value);
    assertContradictions({ entries: [view], citations: [OWNER_CITATION] }, "foreign replacement");
  }
});

// Why: citation scope (_instance) depends on the follow-up's own kind and machineScope, never the
// target's: a machine-scope owner decision confirms a project claim, while a project-scope or
// non-decision follow-up citing _instance fails owner validation even on a machine-scope target.
test("standing validates follow-up kind and machineScope independently of target scope", () => {
  const projectClaim = targetEntry("reported", "agent");
  const machineScopeConfirm = standing(projectClaim, [
    {
      entryId: "ev-f-ms",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      kind: "decision",
      machineScope: true,
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
      citation: INSTANCE_OWNER_CITATION,
    },
  ]);
  assert.ok(machineScopeConfirm.ok);
  assert.equal(machineScopeConfirm.value.standing, "user_confirmed");
  assert.equal(machineScopeConfirm.value.followUps[0]?.authority, "owner");
  assert.equal(machineScopeConfirm.value.followUps[0]?.effective, true);
  assert.deepEqual(
    checkRules(toLedgerEntryView(projectClaim, machineScopeConfirm.value), { projectId: PROJECT_ID }),
    [],
  );

  const confirmed = toLedgerEntryView(projectClaim, machineScopeConfirm.value);
  const page = { citations: [INSTANCE_OWNER_CITATION], entries: [confirmed] };
  assertContradictions(page, "machine-scope confirmation");
  assert.deepEqual(checkRules(page), []); // citations precede entries in document order
  assert.ok(checkRules({ entries: [], citations: page.citations }).some((v) => v.rule === "ref-in-project"));
  const [confirmation] = confirmed.followUps;
  assert.ok(confirmation);
  assert.equal(confirmation.machineScope, true);
  const unscoped = { ...confirmed, followUps: [{ ...confirmation, machineScope: false }] };
  for (const invalid of [
    { ...page, entries: [unscoped] },
    { ...page, entries: [{ ...unscoped, machineScope: true }] },
    { ...page, citations: [...page.citations, { ...INSTANCE_OWNER_CITATION, citationId: "unused" }] },
    { ...page, citations: [{ ...INSTANCE_OWNER_CITATION, projectId: OTHER_PROJECT_ID }] },
    { ...page, citations: [] },
  ]) {
    assert.ok(checkRules(invalid, { projectId: PROJECT_ID }).length > 0);
  }

  // A machine-scope claim (not a decision) citing _instance must not qualify as owner authority.
  const machineScopeClaimConfirm = standing(projectClaim, [
    {
      entryId: "ev-f-ms-claim",
      position: 2,
      observedAt: LATER,
      relation: "confirms",
      kind: "claim",
      machineScope: true,
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
      citation: INSTANCE_OWNER_CITATION,
    },
  ]);
  assert.ok(machineScopeClaimConfirm.ok);
  assert.equal(machineScopeClaimConfirm.value.standing, "reported");
  assert.equal(machineScopeClaimConfirm.value.followUps[0]?.authority, "agent");
  assert.equal(machineScopeClaimConfirm.value.followUps[0]?.effective, false);

  // Reverse direction: a non-machine-scope correction citing _instance must not inherit the target's scope.
  const machineScopeTarget: StandingEntryInput = {
    entryId: "ev-ms-target",
    projectId: PROJECT_ID,
    position: 1,
    machineScope: true,
    producer: OWNER_ACTOR,
    citation: INSTANCE_OWNER_CITATION,
    body: {
      variant: "decision",
      statement: "Global default.",
      rationale: "Machine-scope decision.",
      basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
      evidence: [{ variant: "citation", citationId: INSTANCE_OWNER_CITATION.citationId }],
    },
  };
  const birth = standing(machineScopeTarget);
  assert.ok(birth.ok);
  const decision = toLedgerEntryView(machineScopeTarget, birth.value);
  const birthPage = { ...page, entries: [decision] };
  assertContradictions(birthPage, "machine-scope birth");
  // One decision cannot lend its scope to a different reference to the same citation.
  assert.ok(
    checkRules({ ...page, entries: [decision, { ...unscoped, ref: { ...unscoped.ref, id: "ev-other" } }] }).length > 0,
  );
  assert.ok(checkRules({ ...page, entries: [{ ...decision, machineScope: false }] }).length > 0);

  const projectScopedCorrection = standing(machineScopeTarget, [
    {
      entryId: "ev-f-ps-corr",
      position: 2,
      observedAt: LATER,
      relation: "replaces",
      kind: "correction",
      producer: OWNER_ACTOR,
      basis: { variant: "owner", citationId: INSTANCE_OWNER_CITATION.citationId },
      citation: INSTANCE_OWNER_CITATION,
    },
  ]);
  assert.ok(projectScopedCorrection.ok);
  assert.equal(projectScopedCorrection.value.standing, "user_confirmed");
  assert.equal(projectScopedCorrection.value.disputed, true);
  assert.equal(projectScopedCorrection.value.followUps[0]?.authority, "agent");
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
      kind: "correction",
      producer: RUN_ACTOR,
      basis: { variant: "reported" },
    },
    {
      entryId: "ev-2",
      position: 2,
      observedAt: LATER,
      relation: "refutes",
      kind: "correction",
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
      kind: "correction",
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

// Why: machine facts are observations and carry no standing, and pass contracts checkRules.
test("facts have no standing and pass contracts checkRules", () => {
  const factBody: EvidenceBody = {
    variant: "fact",
    statement: "Check passed.",
    factType: "verification_check",
    subjectId: "ev-target",
    outcome: "passed",
    evidence: [],
  };
  const factTarget: StandingEntryInput = {
    entryId: "ev-fact",
    projectId: PROJECT_ID,
    position: 1,
    producer: SERVICE_ACTOR,
    body: factBody,
  };
  const factRes = standing(factTarget);
  assert.ok(factRes.ok);
  assert.equal(factRes.value.standing, undefined);
  assert.equal(factRes.value.disputed, false);
  const view = toLedgerEntryView(factTarget, factRes.value);
  assert.equal(validateLedgerEntryView(view), true);
  assert.deepEqual(checkRules(view, { projectId: PROJECT_ID }), []);
  assertContradictions({ entries: [view], citations: [] }, "fact");
});
