// Contract-checked release domain fixtures and generated-declaration harness for round-trip tests.

import {
  type AdmissionScope,
  type ComponentRef,
  type Cohort as ContractCohort,
  type MigrationDisposition as ContractMigrationDisposition,
  checkRules,
  type Digest,
  type Id,
  type ItemManifest,
  implementActivity,
  type MigrationRequest,
  type ResolutionScope,
  type RuntimeResolution,
  registerActivities,
  validateAdmissionScope,
  validateCommandId,
  validateCommandReceiptKey,
  validateDigest,
  validateId,
  validateMigrationRequest,
  validateResolutionScope,
} from "@acharapakha/factory-contracts";
import { commandKey, digestBytes } from "@acharapakha/factory-contracts/digest";
import { activities } from "@acharapakha/factory-contracts/temporal";
import {
  checkMigration,
  type Cohort as DomainCohort,
  type MigrationDisposition as DomainMigrationDisposition,
  type FollowPolicy,
  type MigrationPolicy,
  type RuntimeCandidate,
  type RuntimeChoice,
  resolveRuntime,
} from "@acharapakha/factory-domain-releases";
import type { Overrides } from "../../src/index.ts";

interface Validator<T> {
  (data: unknown): data is T;
  errors?: readonly { instancePath: string; message?: string }[] | null;
}

function checked<T>(name: string, validate: Validator<T>, value: unknown, projectId?: string): T {
  if (!validate(value)) {
    const why = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "invalid"}`).join("; ");
    throw new Error(`${name} failed schema validation: ${why}`);
  }
  const rules = checkRules(value, projectId === undefined ? {} : { projectId });
  if (rules.length > 0) throw new Error(`${name} failed rules: ${rules.map((r) => `${r.rule}: ${r.what}`).join("; ")}`);
  return value;
}

export const asId = (v: string): Id => checked("Id", validateId, v);
export const sha = (hex: string): Digest => checked("Digest", validateDigest, `sha256:${hex.repeat(64)}`);
const payloadDigest = (v: object): Digest => digestBytes(Buffer.from(JSON.stringify(v), "utf8"));

const component = (kind: ComponentRef["kind"], family: string, hex: string): ComponentRef => ({
  kind,
  family,
  version: "1.0.0",
  digest: sha(hex),
  sourceRevision: `rev-${family}`,
  provenanceRef: `prov-${family}`,
  contractRefs: [],
});
const WORKFLOW_BUILD = component("workflow_build", "factory-worker", "1");
const TICKET_PACK = component("work_type_pack", "ticket", "2");

export const toDomainCohort = (cohort: ContractCohort): DomainCohort =>
  cohort.variant === "stable" ? { channel: "stable" } : { channel: "canary", experimentId: cohort.experimentId };

export const toDomainFollowPolicy = (manifest: ItemManifest): FollowPolicy =>
  manifest.pinnedRuntimeRef === undefined
    ? { kind: "promoted" }
    : { kind: "pinned", runtimeManifestRef: manifest.pinnedRuntimeRef };

export function toDomainRuntimeChoice(resolution: RuntimeResolution): RuntimeChoice {
  if (resolution.variant !== "resolved") throw new Error(`expected resolved, got ${resolution.variant}`);
  return {
    runtimeManifestRef: resolution.runtimeManifestRef,
    compatibilityEvidenceRef: resolution.compatibilityEvidenceRef,
  };
}

export function toDomainMigrationDisposition(d: ContractMigrationDisposition): DomainMigrationDisposition {
  if (d.variant === "not_needed") return { kind: "not_needed" };
  if (d.variant === "authorized") return { kind: "authorized", toBuild: d.toBuild };
  return { kind: "unavailable", reason: d.reason };
}

export const anAdmission = (overrides: Overrides<AdmissionScope> = {}): AdmissionScope =>
  checked("AdmissionScope", validateAdmissionScope, {
    projectId: "proj-1",
    itemId: "item-1",
    admissionId: "adm-1",
    workType: "ticket",
    riskRef: "risk-standard",
    ...overrides,
  });

export function aResolution(overrides: Overrides<ResolutionScope> = {}): ResolutionScope {
  const itemId = String(overrides.itemId ?? "item-1");
  const value = {
    projectId: "proj-1",
    itemId,
    itemManifestRef: `im-${itemId}`,
    workflowId: `wi/${itemId}`,
    effectSeq: 1,
    traversalId: "trav-1",
    trigger: { variant: "stage_entered" as const },
    ...overrides,
  };
  return checked("ResolutionScope", validateResolutionScope, value, String(value.projectId));
}

export const aCommandKey = (cmd: string): string =>
  commandKey(
    checked("CommandReceiptKey", validateCommandReceiptKey, {
      variant: "project",
      instanceId: "inst-1",
      projectId: "proj-1",
      principalScopeId: "owner-1",
      commandId: checked("CommandId", validateCommandId, cmd),
    }),
  );

export function aMigration(overrides: Overrides<MigrationRequest> = {}): MigrationRequest {
  const itemId = String(overrides.itemId ?? "item-1");
  const value = {
    projectId: "proj-1",
    itemId,
    itemManifestRef: `im-${itemId}`,
    workflowId: `wi/${itemId}`,
    effectSeq: 1,
    boundaryTraversalId: "trav-1",
    checkKey: { variant: "command" as const, commandKey: aCommandKey("cmd-mig-1") },
    target: { variant: "planned" as const, targetManifestRef: "im-b", planRef: "plan-b" },
    ...overrides,
  };
  return checked("MigrationRequest", validateMigrationRequest, value, String(value.projectId));
}

export class IdempotencyConflictError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT" as const;
}

export const isIdempotencyConflict = (err: unknown): boolean =>
  err instanceof IdempotencyConflictError && err.code === "IDEMPOTENCY_CONFLICT";

type RuntimeEntry = {
  id: string;
  cohort?: ContractCohort;
  digests: readonly Digest[];
  evidenceRefs: readonly string[];
};
type EvidenceEntry = {
  subjects: readonly string[];
  outcome: "pass" | "fail" | "incomplete";
  mode?: "stage" | "session";
  exchanges?: readonly (readonly [string, string])[];
};
type PlanEntry = { buildId: string; acceptsTransfer: readonly number[]; obligations: readonly string[] };
type ReleaseEntry = { releaseId: string; cohort?: ContractCohort; pinnedRuntimeId?: string; admittedAt: string };
type Pin = {
  projectId: string;
  itemId: string;
  admissionId: string;
  digest: Digest;
  follow: FollowPolicy;
  manifest: ItemManifest;
};

export function createReleaseHarness() {
  const state = {
    releases: [{ releaseId: "rel-1", admittedAt: "2026-12-22T10:00:00.000Z" }] as ReleaseEntry[],
    runtimes: [{ id: "rm-1", digests: [sha("3"), sha("4")], evidenceRefs: ["ce-rm-1"] }] as RuntimeEntry[],
    evidence: new Map<string, EvidenceEntry>([["ce-rm-1", { subjects: ["rm-1"], outcome: "pass" }]]),
    revokedDigests: new Set<string>(),
    revokedItemManifests: new Set<string>(),
    migrationPolicy: "never" as MigrationPolicy,
    ownerDecisions: new Map<string, { decision: "approved" | "declined"; approvalRef: string }>(),
    migrationPlans: new Map<string, PlanEntry>(),
    stageRuntimes: [] as string[],
    versionAdvances: [] as { effectiveBoundary: "stage" | "session"; reason: "safe_substitution" | "promotion" }[],
  };

  const pins: Pin[] = [];
  const runtimeEffects = new Map<string, { digest: Digest; result: RuntimeResolution }>();
  const migrationEffects = new Map<string, { digest: Digest; result: ContractMigrationDisposition }>();
  const authorizedSlots = new Set<string>();
  const traversals = new Map<string, string[]>();
  const sessions = new Set<string>();

  function replayOrConflict<T>(map: Map<string, { digest: Digest; result: T }>, key: string, d: Digest): T | undefined {
    const prior = map.get(key);
    if (prior === undefined) return undefined;
    if (prior.digest === d) return prior.result;
    throw new IdempotencyConflictError(`idempotency conflict on ${key}`);
  }

  function saveEffect<T>(map: Map<string, { digest: Digest; result: T }>, key: string, d: Digest, result: T): T {
    map.set(key, { digest: d, result });
    return result;
  }

  function requirePin(projectId: string, itemId: string, manifestRef: string): Pin {
    const pin = pins.find(
      (p) => p.projectId === projectId && p.itemId === itemId && p.manifest.manifestId === manifestRef,
    );
    if (pin === undefined) throw new IdempotencyConflictError("unknown or mismatched item manifest pin");
    return pin;
  }

  function buildCandidates(mode: "stage" | "session", peers: ReadonlySet<string> = new Set()): RuntimeCandidate[] {
    return state.runtimes.map((rm) => {
      const evId = rm.evidenceRefs.find((ref) => {
        const rec = state.evidence.get(ref);
        if (rec?.outcome !== "pass" || !rec.subjects.includes(rm.id)) return false;
        if (mode !== "session" || (peers.size === 1 && peers.has(rm.id))) return true;
        const ok = (a: string, b: string) => (rec.exchanges ?? []).some(([p, c]) => p === a && c === b);
        return rec.mode === "session" && [...peers].every((p) => p === rm.id || (ok(p, rm.id) && ok(rm.id, p)));
      });
      return {
        runtimeManifestRef: rm.id,
        cohort: toDomainCohort(rm.cohort ?? { variant: "stable" }),
        digests: rm.digests,
        ...(evId ? { compatibilityEvidenceRef: evId } : {}),
      };
    });
  }

  const resolveItemManifest = implementActivity(activities["releases.resolveItemManifest.v1"], async (input) => {
    const d = payloadDigest(input);
    const hit = pins.find(
      (p) => p.projectId === input.projectId && (p.itemId === input.itemId || p.admissionId === input.admissionId),
    );
    if (hit !== undefined) {
      if (hit.itemId === input.itemId && hit.admissionId === input.admissionId && hit.digest === d) return hit.manifest;
      throw new IdempotencyConflictError("admission conflicts with recorded item manifest pin");
    }
    const candidates = buildCandidates("stage");
    for (const rel of state.releases) {
      if (input.workType !== "ticket") continue;
      const cohort: ContractCohort = rel.cohort ?? { variant: "stable" };
      const follow: FollowPolicy =
        rel.pinnedRuntimeId !== undefined
          ? { kind: "pinned", runtimeManifestRef: asId(rel.pinnedRuntimeId) }
          : { kind: "promoted" };
      const check = resolveRuntime({
        cohort: toDomainCohort(cohort),
        follow,
        candidates,
        revokedDigests: [...state.revokedDigests],
      });
      if (!check.ok) continue;
      const manifest: ItemManifest = {
        manifestId: asId(`im-${input.itemId}`),
        projectId: input.projectId,
        itemId: input.itemId,
        admittedReleaseRef: asId(rel.releaseId),
        workflowBuild: WORKFLOW_BUILD,
        pack: TICKET_PACK,
        effectiveWorkDefinitionRef: asId("wd-ticket-1"),
        contractMajors: { work: 1, messaging: 1 },
        cohort,
        followPolicyRef: asId(rel.pinnedRuntimeId !== undefined ? "follow-pinned" : "follow-promoted"),
        ...(rel.pinnedRuntimeId !== undefined ? { pinnedRuntimeRef: asId(check.value.runtimeManifestRef) } : {}),
        admittedAt: rel.admittedAt,
      };
      const { projectId, itemId, admissionId } = input;
      pins.push({ projectId, itemId, admissionId, digest: d, follow, manifest });
      return manifest;
    }
    throw new Error("runtime_revoked");
  });

  const resolveRuntimeActivity = implementActivity(activities["releases.resolveRuntime.v1"], async (input) => {
    const { trigger } = input;
    const effectKey = `${input.projectId}:${input.workflowId}:${input.effectSeq}`;
    const d = payloadDigest(input);
    const prior = replayOrConflict(runtimeEffects, effectKey, d);
    if (prior !== undefined) return prior;

    const pin = requirePin(input.projectId, input.itemId, input.itemManifestRef);
    const save = (r: RuntimeResolution) => saveEffect(runtimeEffects, effectKey, d, r);

    if (state.revokedItemManifests.has(input.itemManifestRef)) {
      return save({
        variant: "parked",
        reason: "MIGRATION_REQUIRED",
        evidenceRef: asId(`ev-migration-required-${input.itemManifestRef}`),
      });
    }

    const travKey = `${input.projectId}:${input.itemId}:${input.traversalId}`;
    const history = traversals.get(travKey) ?? [];
    const rev = history.length;
    if ((trigger.variant === "stage_entered") !== (rev === 0)) {
      throw new IdempotencyConflictError(
        "stage_entered must be revision 0; later triggers require an active traversal",
      );
    }
    if (trigger.variant === "provision_session" && sessions.has(`${input.projectId}:${trigger.sessionId}`)) {
      throw new IdempotencyConflictError("sessionId already reserved");
    }
    const currentId = history.at(-1);
    const current = currentId ? state.runtimes.find((rm) => rm.id === currentId) : undefined;
    if (trigger.variant === "runtime_revoked" && current && !current.digests.includes(trigger.revokedDigest)) {
      return save({ variant: "revocation_not_affecting", evidenceRef: asId(`ev-unaffected-${trigger.revocationId}`) });
    }
    const decision = resolveRuntime({
      cohort: toDomainCohort(pin.manifest.cohort),
      follow: pin.follow,
      candidates: buildCandidates(trigger.variant === "provision_session" ? "session" : "stage", new Set(history)),
      revokedDigests: [...state.revokedDigests],
    });
    if (!decision.ok) {
      const noElig = decision.error.reason === "no_eligible_runtime";
      const ref = asId(`ev-${noElig ? "no-eligible" : "runtime-revoked"}-${input.traversalId}-${rev}`);
      return save(
        noElig
          ? { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: ref }
          : { variant: "parked", reason: "runtime_revoked", evidenceRef: ref },
      );
    }
    const chosen = state.runtimes.find((rm) => rm.id === decision.value.runtimeManifestRef);
    if (chosen === undefined) throw new Error(`unknown runtime ${decision.value.runtimeManifestRef}`);
    traversals.set(travKey, [...history, chosen.id]);
    state.stageRuntimes.push(chosen.id);
    if (trigger.variant === "provision_session") sessions.add(`${input.projectId}:${trigger.sessionId}`);
    if (
      current &&
      (current.digests.length !== chosen.digests.length || chosen.digests.some((x) => !current.digests.includes(x)))
    ) {
      state.versionAdvances.push({
        effectiveBoundary: trigger.variant === "provision_session" ? "session" : "stage",
        reason: trigger.variant === "runtime_revoked" ? "safe_substitution" : "promotion",
      });
    }
    return save({
      variant: "resolved",
      stageRuntimeRef: asId(`sr-${input.traversalId}-${rev}`),
      runtimeManifestRef: asId(decision.value.runtimeManifestRef),
      compatibilityEvidenceRef: asId(decision.value.compatibilityEvidenceRef),
      selectionRevision: rev,
    });
  });

  const checkMigrationActivity = implementActivity(activities["releases.checkMigration.v1"], async (input) => {
    const effectKey = `${input.projectId}:${input.workflowId}:${input.effectSeq}`;
    const d = payloadDigest(input);
    const prior = replayOrConflict(migrationEffects, effectKey, d);
    if (prior !== undefined) return prior;

    const pin = requirePin(input.projectId, input.itemId, input.itemManifestRef);
    const owner = state.ownerDecisions.get(`${input.projectId}:${input.itemManifestRef}`);
    let current: { build: string; acceptsTransfer: readonly number[] } = { build: "build-b", acceptsTransfer: [1] };
    let evidenceId: string | undefined;
    let plan: PlanEntry | undefined;

    if (input.target.variant === "planned") {
      const targetRef = input.target.targetManifestRef;
      plan = state.migrationPlans.get(`${targetRef}:${input.target.planRef}`);
      if (plan === undefined) throw new IdempotencyConflictError("unknown migration plan");
      current = { build: plan.buildId, acceptsTransfer: plan.acceptsTransfer };
      evidenceId = [...state.evidence.entries()].find(
        ([, r]) => r.outcome === "pass" && r.subjects.includes(input.itemManifestRef) && r.subjects.includes(targetRef),
      )?.[0];
    }

    const outcome = checkMigration({
      pinnedBuild: pin.manifest.workflowBuild.version,
      transferMajor: 1,
      current,
      policy: state.migrationPolicy,
      tested: evidenceId !== undefined,
      ...(owner ? { decision: owner.decision } : {}),
    });

    const save = (r: ContractMigrationDisposition) => saveEffect(migrationEffects, effectKey, d, r);

    if (outcome.kind === "not_needed") return save({ variant: "not_needed" });
    if (outcome.kind === "unavailable") {
      return save({
        variant: "unavailable",
        reason: outcome.reason,
        evidenceRef: asId(`ev-mig-${outcome.reason}-${input.boundaryTraversalId}`),
      });
    }
    if (!evidenceId || !plan) throw new Error("authorized migration requires plan and passing evidence");

    const slot = `${input.projectId}:${input.itemId}:${input.itemManifestRef}:${input.boundaryTraversalId}`;
    if (authorizedSlots.has(slot))
      throw new IdempotencyConflictError("only one authorized move per manifest and boundary");
    authorizedSlots.add(slot);

    return save({
      variant: "authorized",
      toBuild: asId(outcome.toBuild),
      compatibilityEvidenceRef: asId(evidenceId),
      authorization:
        state.migrationPolicy === "ask" && owner?.decision === "approved"
          ? { variant: "owner", ownerAuthorizationRef: asId(owner.approvalRef) }
          : { variant: "rule", ruleRef: asId("rule-mig-boundary") },
      evidenceObligationRefs: plan.obligations.map(asId),
    });
  });

  return {
    state,
    activities: registerActivities([resolveItemManifest, resolveRuntimeActivity, checkMigrationActivity]),
  };
}
