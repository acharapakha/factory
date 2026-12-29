// Black-box table-driven tests for derived entry standing: exhaustive matrix over
// (standing x author) x relation x authority x basis x check validity with contracts checkRules
// agreement on every view, multi-step owner protection, racing corrections, actor/instance
// matching, follow-up kind/scope citation validation, error paths, and facts.

import { describe, expect, it } from "bun:test";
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

interface CheckedMatrixPages {
  readonly valid: Set<string>;
  readonly refused: Set<string>;
}

// No single-field exceptions here. Even when an off-page follow-up's basis is hidden,
// changing its effect alone would contradict the standing or the aggregate dispute flag.
function assertContradictions(page: EvidenceView, label: string, checked?: CheckedMatrixPages): void {
  // These fixtures are JSON values. Different standing scenarios can produce
  // identical wire pages and identical mutations of those pages.
  if (checked !== undefined) {
    const key = JSON.stringify(page);
    if (checked.valid.has(key)) return;
    checked.valid.add(key);
  }
  const result = validateToolOutput("evidence_read", page, { projectId: PROJECT_ID });
  if (!result.ok) expect.unreachable(`${label}: ${JSON.stringify(result)}`);
  for (const [index, view] of page.entries.entries()) {
    function refuse(changed: LedgerEntryView, field: string): void {
      const entries = page.entries.with(index, changed);
      const changedPage = { ...page, entries };
      const key = checked === undefined ? undefined : JSON.stringify(changedPage);
      if (key !== undefined && checked?.refused.has(key)) return;
      if (!checkRules(changedPage, { projectId: PROJECT_ID }).some((v) => v.rule === "entry-standing"))
        expect.unreachable(`${label}: ${changed.ref.id} accepted ${field}`);
      if (key !== undefined) checked?.refused.add(key);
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

const foreignCitation = { ...OWNER_CITATION, citationId: "cit-foreign-instance", actor: OTHER_INSTANCE_OWNER_ACTOR };

describe("standing", () => {
  // Why: proves the full relation x authority x basis x standing x check-validity matrix in one
  // generated table test and asserts contract schema and checkRules agreement on every resulting
  // LedgerEntryView and EvidenceView page.
  it("standing full matrix (relation x authority x basis x standing x check validity) agrees with contracts checkRules", () => {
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

    const pages: CheckedMatrixPages = { valid: new Set(), refused: new Set() };
    const scenarios = RELATIONS.flatMap((relation) =>
      PROFILES.map((profile) => ({ relation, profile, followUp: profile.build(relation) })),
    );
    let checked = 0;
    for (const t of TARGETS) {
      const target = targetEntry(t.standing, t.authoredBy);
      const targetIsAgent = t.authoredBy === "agent";
      for (const { relation, profile, followUp } of scenarios) {
        const label = `${t.standing}(${t.authoredBy}) <- ${relation} by ${profile.label}`;
        const res = standing(target, [followUp]);
        if (!res.ok) expect.unreachable(`${label}: unexpected error`);

        const want = expectedOutcome(t.standing, targetIsAgent, relation, profile);
        expect(res.value.standing, `${label}: standing`).toBe(want.standing);
        expect(res.value.disputed, `${label}: disputed`).toBe(want.disputed);
        const evaluated = res.value.followUps[0];
        if (!(evaluated !== undefined)) expect.unreachable(`${label}: missing evaluated follow-up`);
        expect(evaluated.authority, `${label}: authority`).toBe(profile.expectedAuthority);
        expect(evaluated.effective, `${label}: effective`).toBe(want.effective);
        expect(evaluated.disputed, `${label}: followUp.disputed`).toBe(want.disputed ? true : undefined);

        // Standalone LedgerEntryView must validate and pass contracts checkRules.
        const view = toLedgerEntryView(target, res.value);
        expect(validateLedgerEntryView(view), `${label}: LedgerEntryView schema`).toBe(true);
        expect(checkRules(view, { projectId: PROJECT_ID }), `${label}: LedgerEntryView checkRules`).toStrictEqual([]);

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
        assertContradictions(page, label, pages);
        // Coordinated edits can preserve the aggregate flag while hiding a mandatory transition.
        if (view.standing === "refuted" && evaluated.checkId !== undefined) {
          const forged = {
            ...view,
            standing: t.standing,
            disputed: true,
            followUps: [{ ...evaluated, disputed: true }],
          };
          if (!checkRules({ ...page, entries: pageEntries.with(0, forged) }).some((v) => v.rule === "entry-standing"))
            expect.unreachable(label);
        }
        checked += 1;
      }
    }
    expect(checked).toBe(TARGETS.length * RELATIONS.length * PROFILES.length);
  });

  it("a trusted failed target check cannot be presented as a dispute on a verified claim", () => {
    const target = targetEntry("verified");
    if (!target.check) expect.unreachable();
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
    if (!(result.ok && source.ok)) expect.unreachable();
    if (result.value.standing !== "refuted") expect.unreachable();
    const view = toLedgerEntryView(target, result.value);
    const evidence = [
      toCheckFactView(target.check),
      toCheckFactView(check),
      toLedgerEntryView(correction, source.value),
    ];
    const page = { entries: [view, ...evidence], citations: [] };
    assertContradictions(page, "verified correction");
    const forged = {
      ...view,
      standing: "verified",
      disputed: true,
      followUps: view.followUps.map((f) => ({ ...f, disputed: true })),
    };
    if (!checkRules({ entries: [forged, ...evidence], citations: [] }).some((v) => v.rule === "entry-standing"))
      expect.unreachable();
    // Dropping the check from the trail cannot hide the correction's visible verified basis.
    const hidden = { ...forged, followUps: forged.followUps.map(({ checkId: _checkId, ...f }) => f) };
    if (!checkRules({ entries: [hidden, ...evidence], citations: [] }).some((v) => v.rule === "entry-standing"))
      expect.unreachable();
  });

  // Why: once the owner confirms an agent's claim, the entry's standing is user_confirmed and
  // neither an agent nor a trusted check can overturn it — it stays standing and is marked disputed.
  it("an agent claim confirmed by the owner is protected against later non-owner challenges", () => {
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
    if (!res.ok) expect.unreachable();
    if (res.value.standing !== "user_confirmed") expect.unreachable();
    if (res.value.disputed !== true) expect.unreachable();
    expect(res.value.followUps.map((f) => [f.entryId, f.effective, f.disputed])).toStrictEqual([
      ["ev-owner-confirm", true, undefined],
      ["ev-agent-replace", true, true],
      ["ev-trusted-refute", true, true],
    ]);
    const view = toLedgerEntryView(target, res.value);
    expect(checkRules(view, { projectId: PROJECT_ID })).toStrictEqual([]);
    assertContradictions(
      { entries: [view, toCheckFactView(failedCheck)], citations: [OWNER_CITATION] },
      "owner protection",
    );
  });

  // Why: ledger position decides the fold order regardless of input array order, so two racing
  // corrections resolve identically everywhere with the first in ledger order winning.
  it("standing sorts follow-ups by ledger position and marks the losing racing correction ineffective", () => {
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
    if (!res.ok) expect.unreachable();
    if (res.value.standing !== "superseded") expect.unreachable();
    expect(res.value.followUps.map((f) => [f.entryId, f.effective])).toStrictEqual([
      ["ev-race-replace", true],
      ["ev-race-refute", false],
    ]);
    const view = toLedgerEntryView(target, res.value);
    expect(checkRules(view, { projectId: PROJECT_ID })).toStrictEqual([]);
    assertContradictions({ entries: [view, toCheckFactView(failedCheck)], citations: [] }, "racing corrections");
  });

  // Why: an owner citation counts only for the same person (actorId) and factory instance (instanceId)
  // for both birth entries and follow-ups; a different human or instance cannot supersede user_confirmed
  // or even unverified entries with an unmatched owner citation.
  it("standing requires matching actorId and instanceId on owner citations for birth and follow-ups", () => {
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
      if (birthRes.ok !== false) expect.unreachable();
      if (birthRes.error.rule !== "invalid_birth_citation") expect.unreachable();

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
      if (!supersedeConfirmed.ok) expect.unreachable();
      if (supersedeConfirmed.value.standing !== "user_confirmed") expect.unreachable();
      if (supersedeConfirmed.value.disputed !== local) expect.unreachable();
      expect(supersedeConfirmed.value.followUps[0]?.authority).toBe(local ? "agent" : undefined);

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
      if (!supersedeUnverified.ok) expect.unreachable();
      if (supersedeUnverified.value.standing !== "unverified") expect.unreachable();
      if (supersedeUnverified.value.disputed !== local) expect.unreachable();
    }
  });

  it("entry refuses a replacement from another instance even with its own owner citation", () => {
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
    if (result.ok !== false) expect.unreachable();
    if (result.error.rule !== "target_not_resolved") expect.unreachable();
  });

  it("standing ignores foreign replacements and keeps a single-instance trail", () => {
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
      if (!result.ok) expect.unreachable();
      if (result.value.standing !== "user_confirmed") expect.unreachable();
      expect(result.value.followUps).toStrictEqual([]);
      const view = toLedgerEntryView(target, result.value);
      assertContradictions({ entries: [view], citations: [OWNER_CITATION] }, "foreign replacement");
    }
  });

  // Why: citation scope (_instance) depends on the follow-up's own kind and machineScope, never the
  // target's: a machine-scope owner decision confirms a project claim, while a project-scope or
  // non-decision follow-up citing _instance fails owner validation even on a machine-scope target.
  it("standing validates follow-up kind and machineScope independently of target scope", () => {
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
    if (!machineScopeConfirm.ok) expect.unreachable();
    if (machineScopeConfirm.value.standing !== "user_confirmed") expect.unreachable();
    if (machineScopeConfirm.value.followUps[0]?.authority !== "owner") expect.unreachable();
    if (machineScopeConfirm.value.followUps[0]?.effective !== true) expect.unreachable();
    expect(
      checkRules(toLedgerEntryView(projectClaim, machineScopeConfirm.value), { projectId: PROJECT_ID }),
    ).toStrictEqual([]);

    const confirmed = toLedgerEntryView(projectClaim, machineScopeConfirm.value);
    const page = { citations: [INSTANCE_OWNER_CITATION], entries: [confirmed] };
    assertContradictions(page, "machine-scope confirmation");
    expect(checkRules(page)).toStrictEqual([]); // citations precede entries in document order
    if (!checkRules({ entries: [], citations: page.citations }).some((v) => v.rule === "ref-in-project"))
      expect.unreachable();
    const [confirmation] = confirmed.followUps;
    if (!confirmation) expect.unreachable();
    if (confirmation.machineScope !== true) expect.unreachable();
    const unscoped = { ...confirmed, followUps: [{ ...confirmation, machineScope: false }] };
    for (const invalid of [
      { ...page, entries: [unscoped] },
      { ...page, entries: [{ ...unscoped, machineScope: true }] },
      { ...page, citations: [...page.citations, { ...INSTANCE_OWNER_CITATION, citationId: "unused" }] },
      { ...page, citations: [{ ...INSTANCE_OWNER_CITATION, projectId: OTHER_PROJECT_ID }] },
      { ...page, citations: [] },
    ]) {
      if (!(checkRules(invalid, { projectId: PROJECT_ID }).length > 0)) expect.unreachable();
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
    if (!machineScopeClaimConfirm.ok) expect.unreachable();
    if (machineScopeClaimConfirm.value.standing !== "reported") expect.unreachable();
    if (machineScopeClaimConfirm.value.followUps[0]?.authority !== "agent") expect.unreachable();
    if (machineScopeClaimConfirm.value.followUps[0]?.effective !== false) expect.unreachable();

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
    if (!birth.ok) expect.unreachable();
    const decision = toLedgerEntryView(machineScopeTarget, birth.value);
    const birthPage = { ...page, entries: [decision] };
    assertContradictions(birthPage, "machine-scope birth");
    // One decision cannot lend its scope to a different reference to the same citation.
    if (
      !(
        checkRules({ ...page, entries: [decision, { ...unscoped, ref: { ...unscoped.ref, id: "ev-other" } }] }).length >
        0
      )
    )
      expect.unreachable();
    if (!(checkRules({ ...page, entries: [{ ...decision, machineScope: false }] }).length > 0)) expect.unreachable();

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
    if (!projectScopedCorrection.ok) expect.unreachable();
    if (projectScopedCorrection.value.standing !== "user_confirmed") expect.unreachable();
    if (projectScopedCorrection.value.disputed !== true) expect.unreachable();
    if (projectScopedCorrection.value.followUps[0]?.authority !== "agent") expect.unreachable();
  });

  // Why: invalid, duplicate, or out-of-range ledger positions and invalid birth checks/citations
  // must fail closed rather than silently picking an arbitrary order or standing.
  it("standing fails closed on invalid positions, duplicate follow-ups, or unverified birth", () => {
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
    if (dupPos.ok !== false) expect.unreachable();
    if (dupPos.error.rule !== "invalid_position") expect.unreachable();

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
    if (beforeTarget.ok !== false) expect.unreachable();
    if (beforeTarget.error.rule !== "invalid_position") expect.unreachable();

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
    if (missingBirthCheck.ok !== false) expect.unreachable();
    if (missingBirthCheck.error.rule !== "invalid_birth_check") expect.unreachable();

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
    if (foreignOwnerBirth.ok !== false) expect.unreachable();
    if (foreignOwnerBirth.error.rule !== "invalid_birth_citation") expect.unreachable();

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
    if (thirdPartyOwnerBirth.ok !== false) expect.unreachable();
    if (thirdPartyOwnerBirth.error.rule !== "invalid_birth_citation") expect.unreachable();
  });

  // Why: machine facts are observations and carry no standing, and pass contracts checkRules.
  it("facts have no standing and pass contracts checkRules", () => {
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
    if (!factRes.ok) expect.unreachable();
    if (factRes.value.standing !== undefined) expect.unreachable();
    if (factRes.value.disputed !== false) expect.unreachable();
    const view = toLedgerEntryView(factTarget, factRes.value);
    expect(validateLedgerEntryView(view)).toBe(true);
    expect(checkRules(view, { projectId: PROJECT_ID })).toStrictEqual([]);
    assertContradictions({ entries: [view], citations: [] }, "fact");
  });
});
