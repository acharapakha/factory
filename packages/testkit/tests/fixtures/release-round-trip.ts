// Contract-checked release domain fixtures and generated-declaration harness for round-trip tests.

import {
  type AdmissionScope,
  type CompatibilityEvidence,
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
  type RuntimeManifest,
  type RuntimeResolution,
  registerActivities,
  type StageRuntime,
  validateAdmissionScope,
  validateCommandId,
  validateCommandReceiptKey,
  validateCompatibilityEvidence,
  validateDigest,
  validateId,
  validateMigrationRequest,
  validateResolutionScope,
  validateRuntimeManifest,
  validateStageRuntime,
} from "@acharapakha/factory-contracts";
import { commandKey, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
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
  type SelectionEvent,
} from "@acharapakha/factory-domain-releases";
import type { Overrides } from "../../src/index.ts";

type Validator<T> = ((data: unknown) => data is T) & {
  errors?: readonly { instancePath: string; message?: string }[] | null;
};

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
const payloadDigest = (v: unknown): Digest => digest(v as JsonValue);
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
const SANDBOX_IMAGE = component("sandbox_image", "sandbox", "0");

export function aRuntimeManifest(
  id: string,
  digests: readonly [string, string],
  evidenceRefs: readonly string[],
  cohort: ContractCohort = { variant: "stable" },
): RuntimeManifest {
  const adapter = component("adapter", `adp-${id}`, digests[0]);
  const cli = component("cli", `cli-${id}`, digests[1]);
  const components = [SANDBOX_IMAGE, adapter, cli];
  return checked("RuntimeManifest", validateRuntimeManifest, {
    manifestId: id,
    digest: payloadDigest(components),
    cohort,
    components,
    skills: [],
    tools: [],
    sandboxImage: SANDBOX_IMAGE,
    profiles: [
      { profileId: "prof-1", provider: "prov-1", adapter, cli, capabilityRef: "cap-1", credentialProbeRef: "probe-1" },
    ],
    providerAlternatives: ["prof-1"],
    compatibilityRef: "compat-1",
    compatibilityEvidenceRefs: evidenceRefs,
  });
}

export function aCompatibilityEvidence(
  id: string,
  subjects: readonly string[],
  opts: {
    outcome?: "pass" | "fail" | "incomplete";
    mode?: "stage" | "session";
    exchanges?: readonly (readonly [string, string])[];
  } = {},
): CompatibilityEvidence {
  const outcome = opts.outcome ?? "pass";
  return checked("CompatibilityEvidence", validateCompatibilityEvidence, {
    evidenceId: id,
    testedManifestIds: subjects,
    subjectManifestRefs: subjects,
    itemContractRef: "ic-1",
    workDefinitionRefs: ["wd-ticket-1"],
    mode: opts.mode ?? "stage",
    suiteRef: "suite-1",
    goldenTaskRefs: ["gt-1"],
    goldenResults: outcome === "incomplete" ? [] : ["gr-1"],
    mixedSetTaskRefs: [],
    exchanges: (opts.exchanges ?? []).map(([producerAssemblyRef, consumerAssemblyRef], i) => ({
      producerAssemblyRef,
      consumerAssemblyRef,
      artifactContractRef: "art-1",
      direction: "forward",
      fixtureRef: `fix-${i}`,
      observedResultRef: `obs-${i}`,
      schemaPass: true,
      semanticPass: true,
      gateMeaningPreserved: true,
    })),
    credentialProbeRefs: ["probe-1"],
    servingBuilds: [WORKFLOW_BUILD],
    outcome,
  });
}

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

export function toSelectionEventFromResolution(request: ResolutionScope, result: RuntimeResolution): SelectionEvent {
  const { trigger } = request;
  if (trigger.variant === "stage_entered") {
    return { type: "stage_entered", traversalId: request.traversalId, runtime: toDomainRuntimeChoice(result) };
  }
  if (trigger.variant === "runtime_revoked") {
    const substitute =
      result.variant === "resolved"
        ? ({ ok: true, value: toDomainRuntimeChoice(result) } as const)
        : result.variant === "parked" && result.reason === "runtime_revoked"
          ? ({ ok: false, error: { reason: "runtime_revoked" } } as const)
          : undefined;
    if (substitute === undefined) throw new Error(`cannot derive runtime_revoked event from ${result.variant}`);
    return { type: "runtime_revoked", revokedDigest: trigger.revokedDigest, substitute };
  }
  if (trigger.variant === "new_eligible_set_promoted") {
    return { type: "new_eligible_set_promoted", runtime: toDomainRuntimeChoice(result) };
  }
  return { type: "provision_session" };
}

export function toSelectionEventFromMigration(
  request: MigrationRequest,
  result: ContractMigrationDisposition,
): SelectionEvent {
  if (request.checkKey.variant === "manifest_revoked") {
    return {
      type: "manifest_revoked",
      revokedDigest: request.checkKey.revokedDigest,
      migration: toDomainMigrationDisposition(result),
    };
  }
  const disposition = toDomainMigrationDisposition(result);
  if (disposition.kind !== "authorized") throw new Error(`expected authorized, got ${disposition.kind}`);
  return { type: "migration_authorized", toBuild: disposition.toBuild };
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
  // Store-owned rules (shared effect index across operations, boundary/check-key index, park and
  // traversal history, session reservation uniqueness, single authorized move per boundary, and
  // races) are tested directly against the real store.
  const state = {
    releases: [{ releaseId: "rel-1", admittedAt: "2026-12-22T10:00:00.000Z" }] as ReleaseEntry[],
    runtimes: [aRuntimeManifest("rm-1", ["3", "4"], ["ce-rm-1"])] as RuntimeManifest[],
    evidence: new Map<string, CompatibilityEvidence>([["ce-rm-1", aCompatibilityEvidence("ce-rm-1", ["rm-1"])]]),
    revokedDigests: new Set<string>(),
    revokedItemManifests: new Set<string>(),
    migrationPolicy: "never" as MigrationPolicy,
    ownerDecisions: new Map<string, { decision: "approved" | "declined"; approvalRef: string }>(),
    migrationPlans: new Map<string, PlanEntry>(),
    stageRuntimes: [] as StageRuntime[],
    recorded: {
      admissions: [] as { request: AdmissionScope; result: ItemManifest }[],
      resolutions: [] as { request: ResolutionScope; result: RuntimeResolution }[],
      migrations: [] as { request: MigrationRequest; result: ContractMigrationDisposition }[],
    },
  };

  const pins: Pin[] = [];
  const runtimeEffects = new Map<string, { digest: Digest; result: RuntimeResolution }>();
  const migrationEffects = new Map<string, { digest: Digest; result: ContractMigrationDisposition }>();
  const traversals = new Map<string, string[]>();

  function withReplay<Req extends { projectId: string; workflowId: string; effectSeq: number }, Res>(
    map: Map<string, { digest: Digest; result: Res }>,
    log: { request: Req; result: Res }[],
    input: Req,
    compute: () => Res,
  ): Res {
    const key = `${input.projectId}:${input.workflowId}:${input.effectSeq}`;
    const d = payloadDigest(input);
    const prior = map.get(key);
    if (prior !== undefined) {
      if (prior.digest === d) return prior.result;
      throw new IdempotencyConflictError(`idempotency conflict on ${key}`);
    }
    const result = compute();
    map.set(key, { digest: d, result });
    log.push({ request: input, result });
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
      const evId = rm.compatibilityEvidenceRefs.find((ref) => {
        const rec = state.evidence.get(ref);
        if (rec?.outcome !== "pass" || !rec.subjectManifestRefs.includes(rm.manifestId)) return false;
        if (mode !== "session" || (peers.size === 1 && peers.has(rm.manifestId))) return true;
        const ok = (a: string, b: string) =>
          rec.exchanges.some(
            (x) =>
              x.producerAssemblyRef === a &&
              x.consumerAssemblyRef === b &&
              x.schemaPass &&
              x.semanticPass &&
              x.gateMeaningPreserved,
          );
        return (
          rec.mode === "session" &&
          [...peers].every((p) => p === rm.manifestId || (ok(p, rm.manifestId) && ok(rm.manifestId, p)))
        );
      });
      return {
        runtimeManifestRef: rm.manifestId,
        cohort: toDomainCohort(rm.cohort),
        digests: rm.components.map((c) => c.digest),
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
      const { projectId, itemId, admissionId } = input;
      const manifest: ItemManifest = {
        manifestId: asId(`im-${itemId}`),
        projectId,
        itemId,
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
      pins.push({ projectId, itemId, admissionId, digest: d, follow, manifest });
      state.recorded.admissions.push({ request: input, result: manifest });
      return manifest;
    }
    throw new Error("runtime_revoked");
  });

  const resolveRuntimeActivity = implementActivity(activities["releases.resolveRuntime.v1"], async (input) =>
    withReplay(runtimeEffects, state.recorded.resolutions, input, (): RuntimeResolution => {
      const { trigger } = input;
      const pin = requirePin(input.projectId, input.itemId, input.itemManifestRef);
      if (state.revokedItemManifests.has(input.itemManifestRef)) {
        return {
          variant: "parked",
          reason: "MIGRATION_REQUIRED",
          evidenceRef: asId(`ev-migration-required-${input.itemManifestRef}`),
        };
      }
      const travKey = `${input.projectId}:${input.itemId}:${input.traversalId}`;
      const history = traversals.get(travKey) ?? [];
      const rev = history.length;
      const current = state.runtimes.find((rm) => rm.manifestId === history.at(-1));
      if (
        trigger.variant === "runtime_revoked" &&
        current &&
        !current.components.some((c) => c.digest === trigger.revokedDigest)
      ) {
        return { variant: "revocation_not_affecting", evidenceRef: asId(`ev-unaffected-${trigger.revocationId}`) };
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
        return noElig
          ? { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: ref }
          : { variant: "parked", reason: "runtime_revoked", evidenceRef: ref };
      }
      const stageRuntime = checked("StageRuntime", validateStageRuntime, {
        projectId: input.projectId,
        itemId: input.itemId,
        traversalId: input.traversalId,
        itemManifestRef: input.itemManifestRef,
        runtimeManifestRef: decision.value.runtimeManifestRef,
        selectionRevision: rev,
        settingsSnapshotRef: "settings-1",
        compatibilityEvidenceRef: decision.value.compatibilityEvidenceRef,
      });
      traversals.set(travKey, [...history, stageRuntime.runtimeManifestRef]);
      state.stageRuntimes.push(stageRuntime);
      return {
        variant: "resolved",
        stageRuntimeRef: asId(`sr-${input.traversalId}-${rev}`),
        runtimeManifestRef: stageRuntime.runtimeManifestRef,
        compatibilityEvidenceRef: stageRuntime.compatibilityEvidenceRef,
        selectionRevision: rev,
      };
    }),
  );

  const checkMigrationActivity = implementActivity(activities["releases.checkMigration.v1"], async (input) =>
    withReplay(migrationEffects, state.recorded.migrations, input, (): ContractMigrationDisposition => {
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
          ([, r]) =>
            r.outcome === "pass" &&
            r.subjectManifestRefs.includes(input.itemManifestRef) &&
            r.subjectManifestRefs.includes(targetRef),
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
      if (outcome.kind === "not_needed") return { variant: "not_needed" };
      if (outcome.kind === "unavailable") {
        return {
          variant: "unavailable",
          reason: outcome.reason,
          evidenceRef: asId(`ev-mig-${outcome.reason}-${input.boundaryTraversalId}`),
        };
      }
      if (!evidenceId || !plan) throw new Error("authorized migration requires plan and passing evidence");
      return {
        variant: "authorized",
        toBuild: asId(outcome.toBuild),
        compatibilityEvidenceRef: asId(evidenceId),
        authorization:
          state.migrationPolicy === "ask" && owner?.decision === "approved"
            ? { variant: "owner", ownerAuthorizationRef: asId(owner.approvalRef) }
            : { variant: "rule", ruleRef: asId("rule-mig-boundary") },
        evidenceObligationRefs: plan.obligations.map(asId),
      };
    }),
  );

  return {
    state,
    activities: registerActivities([resolveItemManifest, resolveRuntimeActivity, checkMigrationActivity]),
  };
}
