// Recovery, remediation and context summary contracts:
// - DivergenceReport closes its check set, adds incomplete + unread, and rejects consistent with unread checks;
// - IngestRequest replaces JournalRef on recovery.ingestJournal.v1;
// - QuarantineRequest is tagged detect/contain/clear and rejects detect with neither targets nor outside copies;
// - TombstoneRequest requires approvalId; RotationVerificationRequest carries humanStepId;
// - RemediationDisposition uses the secret_remediation state set with affectedRunIds, remaining and optional rotation;
// - factory.remediation.secret_detected.v1 appears in the AsyncAPI document and catalogue;
// - context.recordSummary.v1 is declared with RecordSummaryRequest/Result and works through implementActivity.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  ActivityContractError,
  checkRules,
  implementActivity,
  validateDivergenceReport,
  validateIngestRequest,
  validateQuarantineRequest,
  validateRecordSummaryRequest,
  validateRecordSummaryResult,
  validateRemediationDisposition,
  validateRotationVerificationRequest,
  validateScannerRuleId,
  validateSecretDetectedEvent,
  validateTombstoneRequest,
} from "../src/index.ts";
import { activities } from "../src/temporal.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const CAUSATION = {
  variant: "command",
  commandId: "cmd-1",
  correlationId: "cor-1",
} as const;

const DIVERGENCE_UUID_V5 = "86f27503-dc26-587d-a258-4ee234574c5b";
const DIVERGENCE_UUID_V4 = "86f27503-dc26-487d-a258-4ee234574c5b";

function loadFactoryScannerRuleIds(): readonly string[] {
  const path = resolve(PACKAGE, "..", "platform", "scan", "src", "rules.ts");
  const text = readFileSync(path, "utf8");
  const block = /export const FACTORY_RULE_IDS = \[([\s\S]*?)\] as const;/.exec(text)?.[1];
  if (!(block !== undefined)) expect.unreachable("FACTORY_RULE_IDS array must exist in platform/scan/src/rules.ts");
  const ids = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
  if (!(ids.length > 0)) expect.unreachable("FACTORY_RULE_IDS must not be empty");
  return ids;
}

function loadPinnedGitleaksVersion(): string {
  const path = resolve(PACKAGE, "..", "platform", "scan", "src", "pin.ts");
  const text = readFileSync(path, "utf8");
  const version = /version:\s*"([^"]+)"/.exec(text)?.[1];
  if (!(version !== undefined && version.length > 0))
    expect.unreachable("GITLEAKS.version must exist in platform/scan/src/pin.ts");
  return version;
}

function loadCommittedGitleaksDefaultRuleIds(): { readonly version: string; readonly ids: readonly string[] } {
  const path = join(PACKAGE, "tests", "gitleaks-default-rules.txt");
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const headerMatch = /^#\s*gitleaks-version:\s*(\S+)\s*$/.exec(lines[0] ?? "");
  if (!(headerMatch?.[1] !== undefined))
    expect.unreachable("gitleaks-default-rules.txt must start with `# gitleaks-version: <ver>`");
  const ids = lines.map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("#"));
  if (!(ids.length > 0)) expect.unreachable("gitleaks-default-rules.txt must not be empty");
  return { version: headerMatch[1], ids };
}

function loadScannerRuleIdSchemaEnum(): readonly string[] {
  const path = join(PACKAGE, "schemas", "remediation", "ScannerRuleId.schema.yaml");
  const parsed: unknown = parseYaml(readFileSync(path, "utf8"));
  if (!(typeof parsed === "object" && parsed !== null && "enum" in parsed && Array.isArray(parsed.enum)))
    expect.unreachable();
  if (!parsed.enum.every((entry): entry is string => typeof entry === "string")) expect.unreachable();
  return parsed.enum;
}

// Constructed at runtime so no token-shaped literal sits in the repository.
const LOWERCASE_ANTHROPIC_TOKEN_SHAPE = `${["sk", "ant", "oat01"].join("-")}-${"a".repeat(20)}`;
const GOOGLE_TOKEN_SHAPE = `${["ya29"].join("")}.${"a".repeat(20)}`;

const DETECTION_ID = "11111111-1111-4111-8111-111111111111";
const ENTRY_ID = "22222222-2222-5222-8222-222222222222";
const OUTSIDE_COPY_ID = "33333333-3333-4333-8333-333333333333";
const APPROVAL_ID = "44444444-4444-4444-8444-444444444444";
const REASON_REF = "55555555-5555-5555-8555-555555555555";
const HUMAN_STEP_ID = "66666666-6666-4666-8666-666666666666";
const SCOPE_REF = "77777777-7777-4777-8777-777777777777";
const REMEDIATION_ID = "88888888-8888-4888-8888-888888888888";

interface StateMachineSpec {
  readonly states: readonly string[];
  readonly transitions: readonly { readonly from: string; readonly event: string; readonly to: string }[];
}

function loadRemediationMachine(): StateMachineSpec {
  const path = resolve(PACKAGE, "..", "domain", "ledger", "machines", "secret_remediation.machine.json");
  return JSON.parse(readFileSync(path, "utf8")) as StateMachineSpec;
}

function reachableFrom(
  seeds: Iterable<string>,
  edges: readonly { readonly from: string; readonly to: string }[],
): Set<string> {
  const visited = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);
    for (const edge of edges) {
      if (edge.from === current && !visited.has(edge.to)) queue.push(edge.to);
    }
  }
  return visited;
}

describe("ledger recovery remediation", () => {
  // Why: a failed reconciliation read must never be reported as consistent; consistent with unread checks
  // and unknown check codes must both fail, while incomplete must name at least one unread check, and
  // divergenceId must be a UUIDv5 (derivation is checked by the producer).
  it("DivergenceReport rejects consistent with unread checks, accepts incomplete, closes the check set, and requires UUIDv5 divergenceId", () => {
    const base = { scope: { projectId: "proj-1" }, checkedAt: "2026-12-22T10:00:00.000Z" };

    expect(validateDivergenceReport({ variant: "consistent", ...base })).toBe(true);
    expect(validateDivergenceReport({ variant: "consistent", ...base, unread: [] })).toBe(true);
    expect(validateDivergenceReport({ variant: "consistent", ...base, unread: ["R-1"] })).toBe(false);

    expect(validateDivergenceReport({ variant: "incomplete", ...base, unread: ["R-1", "R-9"] })).toBe(true);
    expect(validateDivergenceReport({ variant: "incomplete", ...base, unread: [] })).toBe(false);

    expect(
      validateDivergenceReport({
        variant: "flagged",
        ...base,
        divergences: [{ divergenceId: DIVERGENCE_UUID_V5, check: "R-4", subjectId: "item-1" }],
        unread: ["R-10"],
      }),
    ).toBe(true);
    expect(
      validateDivergenceReport({
        variant: "flagged",
        ...base,
        divergences: [{ divergenceId: "div-1", check: "R-4", subjectId: "item-1" }],
      }),
    ).toBe(false);
    expect(
      validateDivergenceReport({
        variant: "flagged",
        ...base,
        divergences: [{ divergenceId: DIVERGENCE_UUID_V4, check: "R-4", subjectId: "item-1" }],
      }),
    ).toBe(false);
    expect(
      validateDivergenceReport({
        variant: "flagged",
        ...base,
        divergences: [{ divergenceId: DIVERGENCE_UUID_V5, check: "R-3", subjectId: "item-1" }],
      }),
    ).toBe(false);
  });

  // Why: boot-time journal ingestion drains a whole project without a run or journal ID, so
  // recovery.ingestJournal.v1 takes IngestRequest ({projectId, runId?}).
  it("IngestRequest accepts project-wide and per-run scopes and is bound to recovery.ingestJournal.v1", () => {
    expect(validateIngestRequest({ projectId: "proj-1" })).toBe(true);
    expect(validateIngestRequest({ projectId: "proj-1", runId: "run-1" })).toBe(true);
    expect(validateIngestRequest({ runId: "run-1" })).toBe(false);

    const catalogue: unknown = JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8"));
    if (!(typeof catalogue === "object" && catalogue !== null && "declarations" in catalogue)) expect.unreachable();
    if (!Array.isArray(catalogue.declarations)) expect.unreachable();
    const decl = catalogue.declarations.find(
      (d): d is { readonly id: string; readonly input: string } =>
        typeof d === "object" && d !== null && "id" in d && d.id === "recovery.ingestJournal.v1",
    );
    if (decl?.input !== "urn:factory:recovery:IngestRequest:1") expect.unreachable();
  });

  // Why: platform-scan loads both FACTORY_RULE_IDS and every default rule of the pinned gitleaks release.
  // ScannerRuleId must stay in sync with both sources (plus "other" last) so a real detection is never
  // dropped over a rule name, and bumping the pinned gitleaks version must fail this test until the
  // committed default-rule list and schema are renewed together.
  it("ScannerRuleId matches factory rules, pinned gitleaks default rules, and trailing other fallback", () => {
    const pinnedVersion = loadPinnedGitleaksVersion();
    const committed = loadCommittedGitleaksDefaultRuleIds();
    expect(
      committed.version,
      `gitleaks-default-rules.txt is for ${committed.version}, but platform-scan pins ${pinnedVersion}`,
    ).toBe(pinnedVersion);

    const factoryIds = loadFactoryScannerRuleIds();
    const expected = [...factoryIds, ...committed.ids, "other"];
    expect(new Set(expected).size, "ScannerRuleId entries must be unique").toBe(expected.length);

    const actual = loadScannerRuleIdSchemaEnum();
    expect(actual).toStrictEqual(expected);

    for (const ruleId of actual) {
      expect(validateScannerRuleId(ruleId), ruleId).toBe(true);
    }
    expect(validateScannerRuleId(LOWERCASE_ANTHROPIC_TOKEN_SHAPE)).toBe(false);
    expect(validateScannerRuleId(GOOGLE_TOKEN_SHAPE)).toBe(false);
    expect(validateScannerRuleId("unknown-rule")).toBe(false);
    expect(validateScannerRuleId("RuleWithCaps")).toBe(false);
  });

  // Why: quarantine drives detect, contain and clear transitions; targets identify (kind, id, version)
  // in a closed shape, ruleId accepts only registered scanner identifiers (rejecting token-shaped strings),
  // remediation identifiers are generated UUIDs (and numeric target revisions) so token-shaped values
  // cannot travel in requests, clear references stored evidence instead of free text, and detect with
  // neither targets nor outside copies is refused.
  it("QuarantineRequest validates versioned targets, registered scanner ruleId, UUID identifiers, evidence-referenced clear, and non-empty detect", () => {
    const target = { kind: "ledger_entry", id: ENTRY_ID, version: "1" };
    const detectTargets = {
      variant: "detect",
      projectId: "proj-1",
      detectionId: DETECTION_ID,
      ruleId: "anthropic-oauth-token",
      targets: [target],
      outsideCopies: [],
      causation: CAUSATION,
    };
    const detectOutside = { ...detectTargets, targets: [], outsideCopies: [OUTSIDE_COPY_ID] };
    const detectEmpty = { ...detectTargets, targets: [], outsideCopies: [] };
    const contain = { variant: "contain", projectId: "proj-1", detectionId: DETECTION_ID, causation: CAUSATION };
    const clear = {
      variant: "clear",
      projectId: "proj-1",
      detectionId: DETECTION_ID,
      approvalId: APPROVAL_ID,
      reasonRef: REASON_REF,
      causation: CAUSATION,
    };

    for (const ruleId of [...loadFactoryScannerRuleIds(), "jwt", "github-pat", "other"]) {
      expect(validateQuarantineRequest({ ...detectTargets, ruleId }), ruleId).toBe(true);
    }
    expect(checkRules(detectTargets)).toStrictEqual([]);
    expect(validateQuarantineRequest(detectOutside)).toBe(true);
    // A copy that leaked into a trace is named by its trace ID, which is not a UUID.
    const traceId = "0af7651916cd43dd8448eb211c80319c";
    expect(validateQuarantineRequest({ ...detectOutside, outsideCopies: [traceId] })).toBe(true);
    expect(validateQuarantineRequest({ ...detectOutside, outsideCopies: ["0".repeat(32)] })).toBe(false);
    expect(checkRules(detectOutside)).toStrictEqual([]);
    expect(validateQuarantineRequest(detectEmpty)).toBe(true);
    expect(checkRules(detectEmpty).map((v) => v.rule)).toStrictEqual(["quarantine-targets"]);
    // Bare IDs, missing version, or open extra fields on targets are rejected.
    expect(validateQuarantineRequest({ ...detectTargets, targets: [ENTRY_ID] })).toBe(false);
    expect(validateQuarantineRequest({ ...detectTargets, targets: [{ kind: "artifact", id: ENTRY_ID }] })).toBe(false);
    expect(validateQuarantineRequest({ ...detectTargets, targets: [{ ...target, extra: "nope" }] })).toBe(false);
    // Token-shaped, unregistered, or malformed ruleId values are rejected.
    expect(validateQuarantineRequest({ ...detectTargets, ruleId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE })).toBe(false);
    expect(validateQuarantineRequest({ ...detectTargets, ruleId: GOOGLE_TOKEN_SHAPE })).toBe(false);
    expect(validateQuarantineRequest({ ...detectTargets, ruleId: "unknown-rule" })).toBe(false);
    expect(validateQuarantineRequest({ ...detectTargets, ruleId: "RuleWithCaps" })).toBe(false);
    // Token-shaped or free-form strings in remediation identifiers are rejected.
    for (const badId of [LOWERCASE_ANTHROPIC_TOKEN_SHAPE, GOOGLE_TOKEN_SHAPE, "det-1", "copy-1"]) {
      expect(validateQuarantineRequest({ ...detectTargets, detectionId: badId }), `detect.detectionId=${badId}`).toBe(
        false,
      );
      expect(
        validateQuarantineRequest({ ...detectTargets, targets: [], outsideCopies: [badId] }),
        `detect.outsideCopies=${badId}`,
      ).toBe(false);
      expect(
        validateQuarantineRequest({ ...detectTargets, targets: [{ ...target, id: badId }] }),
        `detect.targets[].id=${badId}`,
      ).toBe(false);
      expect(
        validateQuarantineRequest({ ...detectTargets, targets: [{ ...target, version: badId }] }),
        `detect.targets[].version=${badId}`,
      ).toBe(false);
      expect(validateQuarantineRequest({ ...contain, detectionId: badId }), `contain.detectionId=${badId}`).toBe(false);
      expect(validateQuarantineRequest({ ...clear, detectionId: badId }), `clear.detectionId=${badId}`).toBe(false);
      expect(validateQuarantineRequest({ ...clear, approvalId: badId }), `clear.approvalId=${badId}`).toBe(false);
      expect(validateQuarantineRequest({ ...clear, reasonRef: badId }), `clear.reasonRef=${badId}`).toBe(false);
    }

    expect(validateQuarantineRequest(contain)).toBe(true);
    expect(validateQuarantineRequest(clear)).toBe(true);
    expect(validateQuarantineRequest({ ...clear, approvalId: undefined })).toBe(false);
    // Free-text prose clearance reason is rejected.
    expect(
      validateQuarantineRequest({
        variant: "clear",
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        approvalId: APPROVAL_ID,
        reason: "Confirmed synthetic test fixture",
        causation: CAUSATION,
      }),
    ).toBe(false);
    expect(validateQuarantineRequest({ ...clear, reasonRef: "free text prose" })).toBe(false);
  });

  // Why: tombstoning a ledger entry requires a T3 approval bound to the detection and entry;
  // a request without approvalId or with non-UUID identifiers must fail schema validation.
  it("TombstoneRequest requires approvalId and UUID identifiers", () => {
    const valid = {
      projectId: "proj-1",
      detectionId: DETECTION_ID,
      entryId: ENTRY_ID,
      approvalId: APPROVAL_ID,
      reasonCode: "secret_leak",
      causation: CAUSATION,
    };
    expect(validateTombstoneRequest(valid)).toBe(true);
    const { approvalId: _omitted, ...withoutApproval } = valid;
    expect(validateTombstoneRequest(withoutApproval)).toBe(false);
    for (const badId of [LOWERCASE_ANTHROPIC_TOKEN_SHAPE, "det-1"]) {
      expect(validateTombstoneRequest({ ...valid, detectionId: badId })).toBe(false);
      expect(validateTombstoneRequest({ ...valid, entryId: badId })).toBe(false);
      expect(validateTombstoneRequest({ ...valid, approvalId: badId })).toBe(false);
    }
  });

  // Why: every remediation activity must only return states its own step can reach in
  // secret_remediation.machine.json: quarantine never returns clean or anything past its step,
  // tombstone never returns closed, and only rebuildDerived can reach closed.
  it("remediation activities enforce machine-derived activity x state reachability through implementActivity", async () => {
    const machine = loadRemediationMachine();
    const transitionsByEvent = (events: readonly string[]) =>
      machine.transitions.filter((t) => events.includes(t.event));

    const validInputs = {
      "remediation.quarantine.v1": {
        variant: "detect",
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        ruleId: "anthropic-oauth-token",
        targets: [],
        outsideCopies: [OUTSIDE_COPY_ID],
        causation: CAUSATION,
      },
      "remediation.verifyRotation.v1": {
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        humanStepId: HUMAN_STEP_ID,
        causation: CAUSATION,
      },
      "remediation.tombstone.v1": {
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        entryId: ENTRY_ID,
        approvalId: APPROVAL_ID,
        reasonCode: "secret_leak",
        causation: CAUSATION,
      },
      "remediation.rebuildDerived.v1": {
        projectId: "proj-1",
        scopeRef: SCOPE_REF,
        causation: CAUSATION,
      },
    } as const;

    const reachableByActivity: Readonly<Record<keyof typeof validInputs, ReadonlySet<string>>> = {
      "remediation.quarantine.v1": new Set(
        transitionsByEvent(["detected", "contain", "owner_clear_t2"]).map((t) => t.to),
      ),
      "remediation.verifyRotation.v1": new Set(
        transitionsByEvent(["rotation_human_step", "rotation_verified"]).map((t) => t.to),
      ),
      "remediation.tombstone.v1": new Set(transitionsByEvent(["tombstone_t3"]).flatMap((t) => [t.from, t.to])),
      "remediation.rebuildDerived.v1": new Set(transitionsByEvent(["rebuild_done", "close"]).map((t) => t.to)),
    };

    // Sanity-check key machine invariants.
    for (const allowed of Object.values(reachableByActivity)) {
      expect(allowed.has("clean"), "no remediation activity may return clean").toBe(false);
    }
    expect(reachableByActivity["remediation.quarantine.v1"].has("closed")).toBe(false);
    expect(reachableByActivity["remediation.verifyRotation.v1"].has("closed")).toBe(false);
    expect(reachableByActivity["remediation.tombstone.v1"].has("closed")).toBe(false);
    expect(reachableByActivity["remediation.rebuildDerived.v1"].has("closed")).toBe(true);

    const activityNames = Object.keys(validInputs) as readonly (keyof typeof validInputs)[];
    for (const activityName of activityNames) {
      const allowedStates = reachableByActivity[activityName];
      const input = validInputs[activityName];
      for (const state of machine.states) {
        const output: Record<string, unknown> = {
          remediationId: REMEDIATION_ID,
          state,
          completedAt: "2026-12-22T10:00:00.000Z",
          affectedRunIds: ["run-1"],
          remaining: [],
        };
        if (activityName === "remediation.verifyRotation.v1") {
          output.rotation = state === "contained" ? "still_active" : "verified";
        }

        const wrapped = implementActivity(
          activities[activityName],
          (async () => output) as unknown as Parameters<typeof implementActivity<typeof activityName>>[1],
        );
        const run = wrapped.run as (arg: unknown) => Promise<unknown>;
        if (allowedStates.has(state)) {
          expect(await run(input), `expected ${activityName} to accept state ${state}`).toStrictEqual(output);
        } else {
          await expect(
            (() => run(input))(),
            `expected ${activityName} to reject state ${state} with contract_violation`,
          ).rejects.toThrow(
            expect.toSatisfy(
              (err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation",
            ),
          );
        }
      }
    }
  });

  // Why: rotation verification checks the verified outcome of a credential rotation human step and may
  // only return verification outcomes (contained/still_active or rotated_verified/verified), never a
  // later lifecycle state such as tombstoned or closed.
  it("remediation.verifyRotation.v1 validates input and restricts output to verification outcomes", async () => {
    const validInput: unknown = {
      projectId: "proj-1",
      detectionId: DETECTION_ID,
      humanStepId: HUMAN_STEP_ID,
      causation: CAUSATION,
    };
    expect(validateRotationVerificationRequest(validInput)).toBe(true);
    expect(
      validateRotationVerificationRequest({
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        causation: CAUSATION,
      }),
    ).toBe(false);
    expect(
      validateRotationVerificationRequest({
        projectId: "proj-1",
        detectionId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE,
        humanStepId: HUMAN_STEP_ID,
        causation: CAUSATION,
      }),
    ).toBe(false);
    expect(
      validateRotationVerificationRequest({
        projectId: "proj-1",
        detectionId: DETECTION_ID,
        humanStepId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE,
        causation: CAUSATION,
      }),
    ).toBe(false);
    if (!validateRotationVerificationRequest(validInput)) expect.unreachable();

    const baseOutput = {
      remediationId: REMEDIATION_ID,
      completedAt: "2026-12-22T10:00:00.000Z",
      affectedRunIds: ["run-1"],
    } as const;

    const accepted: readonly Record<string, unknown>[] = [
      { ...baseOutput, state: "rotated_verified", rotation: "verified", remaining: [ENTRY_ID] },
      { ...baseOutput, state: "rotated_verified", rotation: "verified", remaining: [] },
      { ...baseOutput, state: "contained", rotation: "still_active", remaining: [ENTRY_ID] },
      { ...baseOutput, state: "contained", rotation: "still_active", remaining: [] },
    ];
    for (const out of accepted) {
      const wrapped = implementActivity(
        activities["remediation.verifyRotation.v1"],
        (async () => out) as unknown as Parameters<typeof implementActivity<"remediation.verifyRotation.v1">>[1],
      );
      expect<unknown>(await wrapped.run(validInput)).toStrictEqual(out);
    }

    const rejected: readonly Record<string, unknown>[] = [
      // Reachable states with mismatched or omitted rotation outcome.
      { ...baseOutput, state: "contained", rotation: "verified", remaining: [] },
      { ...baseOutput, state: "rotated_verified", rotation: "still_active", remaining: [] },
      { ...baseOutput, state: "contained", remaining: [] },
      { ...baseOutput, state: "rotated_verified", remaining: [] },
    ];
    for (const out of rejected) {
      const wrapped = implementActivity(
        activities["remediation.verifyRotation.v1"],
        (async () => out) as unknown as Parameters<typeof implementActivity<"remediation.verifyRotation.v1">>[1],
      );
      await expect(
        (() => wrapped.run(validInput))(),
        `expected contract_violation for ${JSON.stringify(out)}`,
      ).rejects.toThrow(
        expect.toSatisfy((err: unknown) => err instanceof ActivityContractError && err.code === "contract_violation"),
      );
    }
  });

  // Why: workflow routing and tombstone loops read state, affectedRunIds, remaining entries and rotation
  // outcome from RemediationDisposition; expectations are derived from secret_remediation.machine.json so
  // the test and rule table cannot drift together.
  it("RemediationDisposition enforces state compatibility derived from secret_remediation.machine.json", () => {
    const machine = loadRemediationMachine();
    const verifiedSeeds = machine.transitions.filter((t) => t.event === "rotation_verified").map((t) => t.to);
    const verifiedStates = reachableFrom(verifiedSeeds, machine.transitions);
    const stillActiveStates = new Set(
      machine.transitions.filter((t) => t.event === "rotation_human_step").map((t) => t.to),
    );
    // A new detection or late mark changes the state before a disposition can report those entries as remaining.
    const preTombstoneSeeds = machine.transitions.filter((t) => t.event === "tombstone_t3").map((t) => t.from);
    const reverseWithoutNewMarks = machine.transitions
      .filter((t) => t.event !== "detected" && t.event !== "affected_entries_found")
      .map((t) => ({ from: t.to, to: t.from }));
    const remainingStates = reachableFrom(preTombstoneSeeds, reverseWithoutNewMarks);

    if (
      !(machine.states.length > 0 && verifiedStates.size > 0 && stillActiveStates.size > 0 && remainingStates.size > 0)
    )
      expect.unreachable();

    const rotations = [undefined, "verified", "still_active"] as const;
    const remainings = [[], [ENTRY_ID]] as const;

    for (const state of machine.states) {
      for (const rotation of rotations) {
        for (const remaining of remainings) {
          const value = {
            remediationId: REMEDIATION_ID,
            state,
            completedAt: "2026-12-22T10:00:00.000Z",
            affectedRunIds: ["run-1"],
            remaining,
            ...(rotation !== undefined ? { rotation } : {}),
          };
          expect(validateRemediationDisposition(value), `${state}/${String(rotation)}/${remaining.length}`).toBe(true);
          const expectedViolations =
            (rotation === "verified" && !verifiedStates.has(state) ? 1 : 0) +
            (rotation === "still_active" && !stillActiveStates.has(state) ? 1 : 0) +
            (remaining.length > 0 && !remainingStates.has(state) ? 1 : 0);
          const violations = checkRules(value);
          expect(
            violations.length,
            `${state}/${String(rotation)}/remaining=${remaining.length}: got ${JSON.stringify(violations)}`,
          ).toBe(expectedViolations);
          for (const v of violations) if (v.rule !== "remediation-disposition") expect.unreachable();
        }
      }
    }

    expect(
      validateRemediationDisposition({
        remediationId: REMEDIATION_ID,
        state: "applied",
        completedAt: "2026-12-22T10:00:00.000Z",
        affectedRunIds: [],
        remaining: [],
      }),
    ).toBe(false);
    expect(
      validateRemediationDisposition({
        remediationId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE,
        state: "quarantined",
        completedAt: "2026-12-22T10:00:00.000Z",
        affectedRunIds: [],
        remaining: [],
      }),
    ).toBe(false);
    expect(
      validateRemediationDisposition({
        remediationId: REMEDIATION_ID,
        state: "quarantined",
        completedAt: "2026-12-22T10:00:00.000Z",
        affectedRunIds: [],
        remaining: [LOWERCASE_ANTHROPIC_TOKEN_SHAPE],
      }),
    ).toBe(false);
  });

  // Why: owner leak notification consumes factory.remediation.secret_detected.v1 with no secret content,
  // a UUID detectionId, and only a registered scanner ruleId so token-shaped strings can never be emitted.
  it("SecretDetectedEvent accepts UUID detectionId and registered scanner ruleIds, rejects token-shaped values, and is published in catalogue.json", () => {
    for (const ruleId of [...loadFactoryScannerRuleIds(), "jwt", "github-pat", "other"]) {
      expect(validateSecretDetectedEvent({ detectionId: DETECTION_ID, ruleId, targetCount: 2 }), ruleId).toBe(true);
    }
    expect(
      validateSecretDetectedEvent({
        detectionId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE,
        ruleId: "anthropic-oauth-token",
        targetCount: 1,
      }),
    ).toBe(false);
    expect(
      validateSecretDetectedEvent({ detectionId: GOOGLE_TOKEN_SHAPE, ruleId: "anthropic-oauth-token", targetCount: 1 }),
    ).toBe(false);
    expect(validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "anthropic-oauth-token", targetCount: 1 })).toBe(
      false,
    );
    expect(
      validateSecretDetectedEvent({
        detectionId: DETECTION_ID,
        ruleId: LOWERCASE_ANTHROPIC_TOKEN_SHAPE,
        targetCount: 1,
      }),
    ).toBe(false);
    expect(validateSecretDetectedEvent({ detectionId: DETECTION_ID, ruleId: GOOGLE_TOKEN_SHAPE, targetCount: 1 })).toBe(
      false,
    );
    expect(validateSecretDetectedEvent({ detectionId: DETECTION_ID, ruleId: "unknown-rule", targetCount: 1 })).toBe(
      false,
    );
    expect(validateSecretDetectedEvent({ detectionId: DETECTION_ID, ruleId: "UpperCase", targetCount: 1 })).toBe(false);
    expect(
      validateSecretDetectedEvent({ detectionId: DETECTION_ID, ruleId: "anthropic-oauth-token", targetCount: -1 }),
    ).toBe(false);

    const catalogue: unknown = JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8"));
    if (!(typeof catalogue === "object" && catalogue !== null && "events" in catalogue)) expect.unreachable();
    if (!Array.isArray(catalogue.events)) expect.unreachable();
    const ev = catalogue.events.find(
      (e): e is { readonly type: string; readonly data: string } =>
        typeof e === "object" && e !== null && "type" in e && e.type === "factory.remediation.secret_detected.v1",
    );
    if (ev?.data !== "urn:factory:remediation:SecretDetectedEvent:1") expect.unreachable();
  });

  // Why: RunWorkflow records a run's summary via context.recordSummary.v1 using the run ID as retry identity.
  it("context.recordSummary.v1 is declared in ./temporal and validates input and output", async () => {
    expect(activities["context.recordSummary.v1"]).toStrictEqual({
      kind: "activity",
      name: "context.recordSummary.v1",
      execution: "control",
    });

    const rawInput: unknown = {
      projectId: "proj-1",
      runId: "run-1",
      outcome: { variant: "completed", runId: "run-1", resultRef: "art-1" },
    };
    if (!validateRecordSummaryRequest(rawInput)) expect.unreachable();
    expect(validateRecordSummaryResult({ summaryId: "sum-1" })).toBe(true);
    expect(validateRecordSummaryResult({})).toBe(false);

    const wrapped = implementActivity(activities["context.recordSummary.v1"], async () => ({ summaryId: "sum-1" }));
    const result = await wrapped.run(rawInput);
    expect(result).toStrictEqual({ summaryId: "sum-1" });

    const invokeRaw: (input: unknown) => Promise<unknown> = wrapped.run as (input: unknown) => Promise<unknown>;
    await expect((() => invokeRaw({ projectId: "proj-1", runId: "run-1" }))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request"),
    );

    const mismatched = {
      projectId: "proj-1",
      runId: "run-1",
      outcome: { variant: "completed", runId: "run-2", resultRef: "art-2" },
    };
    expect(validateRecordSummaryRequest(mismatched)).toBe(true);
    expect(checkRules(mismatched).map((v) => v.rule)).toStrictEqual(["summary-run-bound"]);
    await expect((() => invokeRaw(mismatched))()).rejects.toThrow(
      expect.toSatisfy((err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request"),
    );
  });
});
