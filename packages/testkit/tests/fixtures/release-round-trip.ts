// Contract-checked release domain fixtures and generated-declaration harness for round-trip tests.

import {
  type AdmissionScope,
  type CommandId,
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
  type VersionSetAdvanced,
  validateAdmissionScope,
  validateCommandId,
  validateCommandReceiptKey,
  validateCompatibilityEvidence,
  validateComponentRef,
  validateDigest,
  validateId,
  validateItemManifest,
  validateMigrationDisposition,
  validateMigrationRequest,
  validateResolutionScope,
  validateRuntimeManifest,
  validateRuntimeResolution,
  validateStageRuntime,
  validateVersionSetAdvanced,
} from "@acharapakha/factory-contracts";
import { commandKey, digest } from "@acharapakha/factory-contracts/digest";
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
  if (rules.length > 0) {
    const why = rules.map((r) => `${r.rule} at ${r.path || "/"}: ${r.what}`).join("; ");
    throw new Error(`${name} failed cross-field rules: ${why}`);
  }
  return value;
}

const asCommandId = (value: string): CommandId => checked("CommandId", validateCommandId, value);
const asId = (value: string): Id => checked("Id", validateId, value);
const asDigest = (value: string): Digest => checked("Digest", validateDigest, value);

export const sha = (hexChar: string): Digest => asDigest(`sha256:${hexChar.repeat(64)}`);

export function aComponent(kind: ComponentRef["kind"], family: string, version: string, hexChar: string): ComponentRef {
  return checked("ComponentRef", validateComponentRef, {
    kind,
    family,
    version,
    digest: sha(hexChar),
    sourceRevision: `rev-${family}-${version}`,
    provenanceRef: `prov-${family}-${version}`,
    contractRefs: [],
  });
}

export interface RuntimeFixtureOptions {
  readonly manifestId: string;
  readonly cohort?: ContractCohort;
  readonly skillHex: string;
  readonly cliHex: string;
  readonly compatibilityEvidenceRefs?: readonly string[];
}

/** Builds a contract-valid RuntimeManifest whose canonical closure matches its projected components. */
export function aRuntimeManifest(options: RuntimeFixtureOptions): RuntimeManifest {
  const skill = aComponent("skill", "core-skill", `1.0.${options.skillHex}`, options.skillHex);
  const tool = aComponent("tool", "core-tool", "1.0.0", "a");
  const sandboxImage = aComponent("sandbox_image", "base-sandbox", "1.0.0", "b");
  const adapter = aComponent("adapter", "codex-adapter", "1.0.0", "c");
  const cli = aComponent("cli", "codex-cli", `1.0.${options.cliHex}`, options.cliHex);
  const components = [skill, tool, sandboxImage, adapter, cli];
  const manifestDigest = digest({
    manifestId: options.manifestId,
    componentDigests: components.map((c) => c.digest),
  });
  return checked("RuntimeManifest", validateRuntimeManifest, {
    manifestId: options.manifestId,
    digest: manifestDigest,
    cohort: options.cohort ?? { variant: "stable" },
    components,
    skills: [skill],
    tools: [tool],
    sandboxImage,
    profiles: [
      {
        profileId: "codex-primary",
        provider: "openai",
        adapter,
        cli,
        capabilityRef: "cap-codex-1",
        credentialProbeRef: "probe-codex-1",
      },
    ],
    providerAlternatives: ["codex-primary"],
    compatibilityRef: `compat-${options.manifestId}`,
    compatibilityEvidenceRefs: [...(options.compatibilityEvidenceRefs ?? [])],
  });
}

export interface EvidenceFixtureOptions {
  readonly evidenceId: string;
  readonly subjectManifestRefs: readonly string[];
  readonly testedManifestIds?: readonly string[];
  readonly mode?: "stage" | "session";
  readonly outcome?: "pass" | "fail" | "incomplete";
  readonly servingBuilds?: readonly ComponentRef[];
  readonly exchanges?: readonly {
    readonly producer: string;
    readonly consumer: string;
    readonly direction: string;
  }[];
}

/** Builds a contract-valid CompatibilityEvidence record (including required golden/exchange coverage on pass). */
export function aCompatibilityEvidence(options: EvidenceFixtureOptions): CompatibilityEvidence {
  const mode = options.mode ?? "stage";
  const outcome = options.outcome ?? "pass";
  const exchanges = (options.exchanges ?? []).map((ex, idx) => ({
    producerAssemblyRef: ex.producer,
    consumerAssemblyRef: ex.consumer,
    artifactContractRef: "contract-work-1",
    direction: ex.direction,
    fixtureRef: `fx-${idx}`,
    observedResultRef: `obs-${idx}`,
    schemaPass: outcome === "pass",
    semanticPass: outcome === "pass",
    gateMeaningPreserved: outcome === "pass",
  }));
  return checked("CompatibilityEvidence", validateCompatibilityEvidence, {
    evidenceId: options.evidenceId,
    testedManifestIds: [...(options.testedManifestIds ?? options.subjectManifestRefs)],
    subjectManifestRefs: [...options.subjectManifestRefs],
    itemContractRef: "contract-item-1",
    workDefinitionRefs: ["wd-ticket-1"],
    mode,
    suiteRef: "suite-compat-1",
    goldenTaskRefs: ["golden-1"],
    goldenResults: outcome === "incomplete" ? [] : ["golden-res-1"],
    mixedSetTaskRefs: exchanges.length > 0 ? ["mixed-1"] : [],
    exchanges,
    credentialProbeRefs: ["probe-codex-1"],
    servingBuilds: [...(options.servingBuilds ?? [aComponent("workflow_build", "factory-worker", "1.0.0", "d")])],
    outcome,
  });
}

/** Maps a wire Cohort (`variant`) to domain-releases Cohort (`channel`). */
export function toDomainCohort(cohort: ContractCohort): DomainCohort {
  return cohort.variant === "stable" ? { channel: "stable" } : { channel: "canary", experimentId: cohort.experimentId };
}

/** Reconstructs domain-releases FollowPolicy from a saved wire ItemManifest. */
export function toDomainFollowPolicy(manifest: ItemManifest): FollowPolicy {
  return manifest.pinnedRuntimeRef === undefined
    ? { kind: "promoted" }
    : { kind: "pinned", runtimeManifestRef: manifest.pinnedRuntimeRef };
}

/** Extracts domain-releases RuntimeChoice from a resolved wire RuntimeResolution. */
export function toDomainRuntimeChoice(resolution: RuntimeResolution): RuntimeChoice {
  if (resolution.variant !== "resolved") {
    throw new Error(`expected resolved RuntimeResolution, got ${resolution.variant}`);
  }
  return {
    runtimeManifestRef: resolution.runtimeManifestRef,
    compatibilityEvidenceRef: resolution.compatibilityEvidenceRef,
  };
}

/** Projects a wire MigrationDisposition back onto domain-releases MigrationDisposition without loss. */
export function toDomainMigrationDisposition(disposition: ContractMigrationDisposition): DomainMigrationDisposition {
  switch (disposition.variant) {
    case "not_needed":
      return { kind: "not_needed" };
    case "authorized":
      return { kind: "authorized", toBuild: disposition.toBuild };
    case "unavailable":
      return { kind: "unavailable", reason: disposition.reason };
  }
}

export function anAdmissionScope(overrides: Overrides<AdmissionScope> = {}): AdmissionScope {
  return checked("AdmissionScope", validateAdmissionScope, {
    projectId: "proj-1",
    itemId: "item-1",
    admissionId: "adm-1",
    workType: "ticket",
    riskRef: "risk-standard",
    ...overrides,
  });
}

export function aResolutionScope(overrides: Overrides<ResolutionScope> = {}): ResolutionScope {
  const value = {
    projectId: "proj-1",
    itemId: "item-1",
    itemManifestRef: "im-1",
    workflowId: "wi/item-1",
    effectSeq: 1,
    traversalId: "trav-1",
    trigger: { variant: "stage_entered" as const },
    ...overrides,
  };
  return checked("ResolutionScope", validateResolutionScope, value, String(value.projectId));
}

export function aMigrationCommandKey(commandIdText: string, projectIdText = "proj-1"): string {
  const key = checked("CommandReceiptKey", validateCommandReceiptKey, {
    variant: "project",
    instanceId: "inst-1",
    projectId: projectIdText,
    principalScopeId: "owner-1",
    commandId: asCommandId(commandIdText),
  });
  return commandKey(key);
}

export function aMigrationRequest(overrides: Overrides<MigrationRequest> = {}): MigrationRequest {
  const value = {
    projectId: "proj-1",
    itemId: "item-1",
    itemManifestRef: "im-1",
    workflowId: "wi/item-1",
    effectSeq: 1,
    boundaryTraversalId: "trav-1",
    checkKey: { variant: "command" as const, commandKey: aMigrationCommandKey("cmd-mig-1") },
    target: { variant: "planned" as const, targetManifestRef: "im-target-2", planRef: "plan-1" },
    ...overrides,
  };
  return checked("MigrationRequest", validateMigrationRequest, value, String(value.projectId));
}

export interface ReleaseCandidateRelease {
  readonly releaseId: string;
  readonly workflowBuild: ComponentRef;
  readonly pack: ComponentRef;
  readonly effectiveWorkDefinitionRef: string;
  readonly cohort: ContractCohort;
  readonly followPolicy: "promoted" | "pinned";
  readonly runtimeManifestId: string;
  readonly admittedAt: string;
}

export interface TargetBuildConfig {
  readonly targetManifestRef: string;
  readonly planRef: string;
  readonly buildId: string;
  readonly acceptsTransfer: readonly number[];
  readonly evidenceObligationRefs: readonly string[];
}

export class ReleaseConflictError extends Error {
  readonly code = "release_conflict";
}

export interface ReleaseHarnessState {
  promotedReleases: ReleaseCandidateRelease[];
  promotedRuntimes: RuntimeManifest[];
  compatibilityEvidence: Map<string, CompatibilityEvidence>;
  revokedDigests: Set<string>;
  revokedItemManifests: Set<string>;
  currentBuild: { buildId: string; acceptsTransfer: readonly number[] };
  itemTransferMajors: Map<string, number>;
  migrationPolicy: MigrationPolicy;
  migrationRuleRef: string;
  ownerDecisions: Map<string, { decision: "approved" | "declined"; approvalRef: string }>;
  migrationPlans: Map<string, TargetBuildConfig>;
  readonly stageRuntimes: StageRuntime[];
  readonly versionAdvances: VersionSetAdvanced[];
}

export function createReleaseHarness(initial?: Partial<ReleaseHarnessState>) {
  const buildA = aComponent("workflow_build", "factory-worker", "1.0.0", "1");
  const packTicket = aComponent("work_type_pack", "ticket", "1.0.0", "2");
  const runtimeV1 = aRuntimeManifest({
    manifestId: "rm-1",
    skillHex: "3",
    cliHex: "4",
    compatibilityEvidenceRefs: ["ce-rm-1"],
  });
  const ceV1 = aCompatibilityEvidence({
    evidenceId: "ce-rm-1",
    subjectManifestRefs: ["rm-1"],
    servingBuilds: [buildA],
  });

  const state: ReleaseHarnessState = {
    promotedReleases: initial?.promotedReleases ?? [
      {
        releaseId: "rel-1",
        workflowBuild: buildA,
        pack: packTicket,
        effectiveWorkDefinitionRef: "wd-ticket-1",
        cohort: { variant: "stable" },
        followPolicy: "promoted",
        runtimeManifestId: "rm-1",
        admittedAt: "2026-12-22T10:00:00.000Z",
      },
    ],
    promotedRuntimes: initial?.promotedRuntimes ?? [runtimeV1],
    compatibilityEvidence: initial?.compatibilityEvidence ?? new Map([[ceV1.evidenceId, ceV1]]),
    revokedDigests: initial?.revokedDigests ?? new Set(),
    revokedItemManifests: initial?.revokedItemManifests ?? new Set(),
    currentBuild: initial?.currentBuild ?? { buildId: "build-a", acceptsTransfer: [1] },
    itemTransferMajors: initial?.itemTransferMajors ?? new Map(),
    migrationPolicy: initial?.migrationPolicy ?? "never",
    migrationRuleRef: initial?.migrationRuleRef ?? "rule-mig-boundary",
    ownerDecisions: initial?.ownerDecisions ?? new Map(),
    migrationPlans: initial?.migrationPlans ?? new Map(),
    stageRuntimes: [],
    versionAdvances: [],
  };

  interface StoredPin {
    readonly itemId: string;
    readonly admissionId: string;
    readonly inputDigest: Digest;
    readonly selectedRuntimeRef: string;
    readonly resolvedFollow: FollowPolicy;
    readonly manifest: ItemManifest;
  }

  const pinsByItem = new Map<string, StoredPin>();
  const pinsByAdmission = new Map<string, StoredPin>();
  const pinsByManifestRef = new Map<string, StoredPin>();
  const runtimeEffects = new Map<string, { readonly inputDigest: Digest; readonly result: RuntimeResolution }>();
  const migrationEffects = new Map<
    string,
    { readonly inputDigest: Digest; readonly result: ContractMigrationDisposition }
  >();
  const migrationChecks = new Map<
    string,
    { readonly inputDigest: Digest; readonly result: ContractMigrationDisposition }
  >();
  const authorizedAtBoundary = new Set<string>();
  const traversalRuntimes = new Map<string, StageRuntime[]>();
  const reservedSessions = new Set<string>();

  function hasBidirectionalPeerCoverage(
    evidence: CompatibilityEvidence,
    candidateId: string,
    peers: ReadonlySet<string>,
  ): boolean {
    for (const peerId of peers) {
      if (peerId === candidateId) continue;
      const forward = evidence.exchanges.some(
        (ex) =>
          ex.producerAssemblyRef === peerId &&
          ex.consumerAssemblyRef === candidateId &&
          ex.schemaPass &&
          ex.semanticPass &&
          ex.gateMeaningPreserved,
      );
      const reverse = evidence.exchanges.some(
        (ex) =>
          ex.producerAssemblyRef === candidateId &&
          ex.consumerAssemblyRef === peerId &&
          ex.schemaPass &&
          ex.semanticPass &&
          ex.gateMeaningPreserved,
      );
      if (!forward || !reverse) return false;
    }
    return true;
  }

  function verifiedEvidenceFor(
    runtime: RuntimeManifest,
    mode: "stage" | "session",
    peers: ReadonlySet<string> = new Set(),
  ): CompatibilityEvidence | undefined {
    for (const ref of runtime.compatibilityEvidenceRefs) {
      const record = state.compatibilityEvidence.get(ref);
      if (record === undefined) continue;
      if (record.outcome !== "pass") continue;
      if (!record.subjectManifestRefs.includes(runtime.manifestId)) continue;
      if (mode === "session") {
        const onlySelfPeer = peers.size === 1 && peers.has(runtime.manifestId);
        if (
          !onlySelfPeer &&
          (record.mode !== "session" || !hasBidirectionalPeerCoverage(record, runtime.manifestId, peers))
        ) {
          continue;
        }
      }
      return record;
    }
    return undefined;
  }

  function buildCandidates(mode: "stage" | "session", peers: ReadonlySet<string> = new Set()): RuntimeCandidate[] {
    return state.promotedRuntimes.map((rm) => {
      const ev = verifiedEvidenceFor(rm, mode, peers);
      return {
        runtimeManifestRef: rm.manifestId,
        cohort: toDomainCohort(rm.cohort),
        digests: rm.components.map((c) => c.digest),
        ...(ev === undefined ? {} : { compatibilityEvidenceRef: ev.evidenceId }),
      };
    });
  }

  const resolveItemManifest = implementActivity(activities["releases.resolveItemManifest.v1"], async (input) => {
    const itemKey = `${input.projectId}:${input.itemId}`;
    const admKey = `${input.projectId}:${input.admissionId}`;
    const inputDigest = digest({
      projectId: input.projectId,
      itemId: input.itemId,
      admissionId: input.admissionId,
      workType: input.workType,
      riskRef: input.riskRef,
    });
    const existingByItem = pinsByItem.get(itemKey);
    const existingByAdm = pinsByAdmission.get(admKey);
    const existing = existingByItem ?? existingByAdm;
    if (existing !== undefined) {
      if (
        existingByItem === existingByAdm &&
        existing.itemId === input.itemId &&
        existing.admissionId === input.admissionId &&
        existing.inputDigest === inputDigest
      ) {
        return existing.manifest;
      }
      throw new ReleaseConflictError("admission request conflicts with recorded item manifest pin");
    }

    const candidates = buildCandidates("stage");
    const revokedDigests = [...state.revokedDigests];
    for (const rel of state.promotedReleases) {
      if (rel.pack.family !== input.workType) continue;
      if (state.revokedDigests.has(rel.workflowBuild.digest) || state.revokedDigests.has(rel.pack.digest)) continue;
      const follow: FollowPolicy =
        rel.followPolicy === "pinned"
          ? { kind: "pinned", runtimeManifestRef: asId(rel.runtimeManifestId) }
          : { kind: "promoted" };
      const runtimeCheck = resolveRuntime({
        cohort: toDomainCohort(rel.cohort),
        follow,
        candidates,
        revokedDigests,
      });
      if (!runtimeCheck.ok) continue;

      const manifestId = asId(`im-${input.itemId}`);
      const manifest = checked(
        "ItemManifest",
        validateItemManifest,
        {
          manifestId,
          projectId: input.projectId,
          itemId: input.itemId,
          admittedReleaseRef: rel.releaseId,
          workflowBuild: rel.workflowBuild,
          pack: rel.pack,
          effectiveWorkDefinitionRef: rel.effectiveWorkDefinitionRef,
          contractMajors: { work: 1, messaging: 1 },
          cohort: rel.cohort,
          followPolicyRef: rel.followPolicy === "pinned" ? "follow-pinned" : "follow-promoted",
          ...(rel.followPolicy === "pinned" ? { pinnedRuntimeRef: runtimeCheck.value.runtimeManifestRef } : {}),
          admittedAt: rel.admittedAt,
        },
        input.projectId,
      );
      const pin: StoredPin = {
        itemId: input.itemId,
        admissionId: input.admissionId,
        inputDigest,
        selectedRuntimeRef: runtimeCheck.value.runtimeManifestRef,
        resolvedFollow: follow,
        manifest,
      };
      pinsByItem.set(itemKey, pin);
      pinsByAdmission.set(admKey, pin);
      pinsByManifestRef.set(`${input.projectId}:${manifestId}`, pin);
      return manifest;
    }
    throw new Error("runtime_revoked");
  });

  function resolutionDigest(input: ResolutionScope): Digest {
    const { trigger } = input;
    const triggerJson =
      trigger.variant === "stage_entered"
        ? { variant: trigger.variant }
        : trigger.variant === "runtime_revoked"
          ? { variant: trigger.variant, revocationId: trigger.revocationId, revokedDigest: trigger.revokedDigest }
          : trigger.variant === "new_eligible_set_promoted"
            ? { variant: trigger.variant, promotionId: trigger.promotionId }
            : { variant: trigger.variant, assignmentId: trigger.assignmentId, sessionId: trigger.sessionId };
    return digest({
      projectId: input.projectId,
      itemId: input.itemId,
      itemManifestRef: input.itemManifestRef,
      workflowId: input.workflowId,
      effectSeq: input.effectSeq,
      traversalId: input.traversalId,
      trigger: triggerJson,
    });
  }

  const resolveRuntimeActivity = implementActivity(activities["releases.resolveRuntime.v1"], async (input) => {
    const { trigger } = input;
    const effectKey = `${input.projectId}:${input.workflowId}:${input.effectSeq}`;
    const inputDigest = resolutionDigest(input);
    const priorEffect = runtimeEffects.get(effectKey);
    if (priorEffect !== undefined) {
      if (priorEffect.inputDigest === inputDigest) return priorEffect.result;
      throw new ReleaseConflictError("runtime resolution request conflicts with recorded workflow effect");
    }

    const pin = pinsByManifestRef.get(`${input.projectId}:${input.itemManifestRef}`);
    if (pin === undefined || pin.itemId !== input.itemId) {
      throw new ReleaseConflictError("unknown or mismatched item manifest pin");
    }

    const recordResult = (result: RuntimeResolution): RuntimeResolution => {
      const validated = checked("RuntimeResolution", validateRuntimeResolution, result, input.projectId);
      runtimeEffects.set(effectKey, { inputDigest, result: validated });
      return validated;
    };

    if (state.revokedItemManifests.has(input.itemManifestRef)) {
      return recordResult({
        variant: "parked",
        reason: "MIGRATION_REQUIRED",
        evidenceRef: asId(`ev-migration-required-${input.itemManifestRef}`),
      });
    }

    const travKey = `${input.projectId}:${input.itemId}:${input.traversalId}`;
    const history = traversalRuntimes.get(travKey) ?? [];
    const nextRevision = history.length;

    if (trigger.variant === "stage_entered" && nextRevision > 0) {
      throw new ReleaseConflictError("revision zero is the sole initial stage entry selection");
    }
    if (trigger.variant !== "stage_entered" && nextRevision === 0) {
      throw new ReleaseConflictError("non-initial runtime trigger requires an existing traversal selection");
    }
    if (trigger.variant === "provision_session") {
      const sessionKey = `${input.projectId}:${trigger.sessionId}`;
      if (reservedSessions.has(sessionKey)) {
        throw new ReleaseConflictError("sessionId already reserved");
      }
    }

    const currentStageRow = history.at(-1);
    const currentRuntime =
      currentStageRow === undefined
        ? undefined
        : state.promotedRuntimes.find((rm) => rm.manifestId === currentStageRow.runtimeManifestRef);

    if (trigger.variant === "runtime_revoked" && currentRuntime !== undefined) {
      const affected = currentRuntime.components.some((c) => c.digest === trigger.revokedDigest);
      if (!affected) {
        return recordResult({
          variant: "revocation_not_affecting",
          evidenceRef: asId(`ev-unaffected-${trigger.revocationId}`),
        });
      }
    }

    const peers = new Set(history.map((row) => String(row.runtimeManifestRef)));
    const mode = trigger.variant === "provision_session" ? "session" : "stage";
    const decision = resolveRuntime({
      cohort: toDomainCohort(pin.manifest.cohort),
      follow: pin.resolvedFollow,
      candidates: buildCandidates(mode, peers),
      revokedDigests: [...state.revokedDigests],
    });

    if (!decision.ok) {
      if (decision.error.reason === "no_eligible_runtime") {
        return recordResult({
          variant: "unavailable",
          reason: "no_eligible_runtime",
          evidenceRef: asId(`ev-no-eligible-${input.traversalId}-${nextRevision}`),
        });
      }
      return recordResult({
        variant: "parked",
        reason: "runtime_revoked",
        evidenceRef: asId(`ev-runtime-revoked-${input.traversalId}-${nextRevision}`),
      });
    }

    const chosenManifest = state.promotedRuntimes.find((rm) => rm.manifestId === decision.value.runtimeManifestRef);
    if (chosenManifest === undefined) {
      throw new Error(`selected unknown runtime manifest ${decision.value.runtimeManifestRef}`);
    }

    const stageRuntimeRef = asId(`sr-${input.traversalId}-${nextRevision}`);
    const stageRow = checked(
      "StageRuntime",
      validateStageRuntime,
      {
        projectId: input.projectId,
        itemId: input.itemId,
        traversalId: input.traversalId,
        itemManifestRef: input.itemManifestRef,
        runtimeManifestRef: decision.value.runtimeManifestRef,
        selectionRevision: nextRevision,
        settingsSnapshotRef: "snap-1",
        compatibilityEvidenceRef: decision.value.compatibilityEvidenceRef,
      },
      input.projectId,
    );
    const updatedHistory = [...history, stageRow];
    traversalRuntimes.set(travKey, updatedHistory);
    state.stageRuntimes.push(stageRow);

    if (trigger.variant === "provision_session") {
      reservedSessions.add(`${input.projectId}:${trigger.sessionId}`);
    }

    if (currentRuntime !== undefined) {
      const oldDigests = currentRuntime.components.map((c) => c.digest);
      const newDigests = chosenManifest.components.map((c) => c.digest);
      const oldSet = new Set(oldDigests);
      const changed = oldSet.size !== newDigests.length || newDigests.some((d) => !oldSet.has(d));
      if (changed) {
        const advanced = checked(
          "VersionSetAdvanced",
          validateVersionSetAdvanced,
          {
            projectId: input.projectId,
            itemId: input.itemId,
            traversalId: input.traversalId,
            oldDigests,
            newDigests,
            selectionRevision: nextRevision,
            compatibilityEvidenceRef: decision.value.compatibilityEvidenceRef,
            effectiveBoundary: trigger.variant === "provision_session" ? "session" : "stage",
            reason: trigger.variant === "runtime_revoked" ? "safe_substitution" : "promotion",
          },
          input.projectId,
        );
        state.versionAdvances.push(advanced);
      }
    }

    return recordResult({
      variant: "resolved",
      stageRuntimeRef,
      runtimeManifestRef: asId(decision.value.runtimeManifestRef),
      compatibilityEvidenceRef: asId(decision.value.compatibilityEvidenceRef),
      selectionRevision: nextRevision,
    });
  });

  function migrationDigest(input: MigrationRequest): Digest {
    const { checkKey, target } = input;
    const checkKeyJson =
      checkKey.variant === "command"
        ? { variant: checkKey.variant, commandKey: checkKey.commandKey }
        : checkKey.variant === "trigger"
          ? { variant: checkKey.variant, triggerRef: checkKey.triggerRef }
          : { variant: checkKey.variant, triggerRef: checkKey.triggerRef, revokedDigest: checkKey.revokedDigest };
    const targetJson =
      target.variant === "unplanned"
        ? { variant: target.variant }
        : { variant: target.variant, targetManifestRef: target.targetManifestRef, planRef: target.planRef };
    return digest({
      projectId: input.projectId,
      itemId: input.itemId,
      itemManifestRef: input.itemManifestRef,
      workflowId: input.workflowId,
      effectSeq: input.effectSeq,
      boundaryTraversalId: input.boundaryTraversalId,
      checkKey: checkKeyJson,
      target: targetJson,
    });
  }

  function serializeCheckKey(checkKey: MigrationRequest["checkKey"]): string {
    switch (checkKey.variant) {
      case "command":
        return `command:${checkKey.commandKey}`;
      case "trigger":
        return `trigger:${checkKey.triggerRef}`;
      case "manifest_revoked":
        return `manifest_revoked:${checkKey.triggerRef}:${checkKey.revokedDigest}`;
    }
  }

  function verifiedMigrationEvidence(
    sourceManifestRef: string,
    targetManifestRef: string,
  ): CompatibilityEvidence | undefined {
    for (const record of state.compatibilityEvidence.values()) {
      if (record.outcome !== "pass") continue;
      if (
        record.subjectManifestRefs.includes(asId(sourceManifestRef)) &&
        record.subjectManifestRefs.includes(asId(targetManifestRef))
      ) {
        return record;
      }
    }
    return undefined;
  }

  const checkMigrationActivity = implementActivity(activities["releases.checkMigration.v1"], async (input) => {
    const effectKey = `${input.projectId}:${input.workflowId}:${input.effectSeq}`;
    const inputDigest = migrationDigest(input);
    const priorEffect = migrationEffects.get(effectKey);
    if (priorEffect !== undefined) {
      if (priorEffect.inputDigest === inputDigest) return priorEffect.result;
      throw new ReleaseConflictError("migration check conflicts with recorded workflow effect");
    }

    const pin = pinsByManifestRef.get(`${input.projectId}:${input.itemManifestRef}`);
    if (pin === undefined || pin.itemId !== input.itemId) {
      throw new ReleaseConflictError("unknown or mismatched item manifest pin");
    }

    const boundaryKey = `${input.projectId}:${input.itemId}:${input.boundaryTraversalId}:${serializeCheckKey(input.checkKey)}`;
    const priorBoundaryCheck = migrationChecks.get(boundaryKey);
    if (priorBoundaryCheck !== undefined) {
      if (priorBoundaryCheck.inputDigest === inputDigest) {
        migrationEffects.set(effectKey, priorBoundaryCheck);
        return priorBoundaryCheck.result;
      }
      throw new ReleaseConflictError("migration check conflicts with recorded boundary check");
    }

    const pinnedBuild = pin.manifest.workflowBuild.version;
    const transferMajor = state.itemTransferMajors.get(`${input.projectId}:${input.itemId}`) ?? 1;
    const ownerDecision = state.ownerDecisions.get(`${input.projectId}:${input.itemManifestRef}`);

    let current = { build: state.currentBuild.buildId, acceptsTransfer: state.currentBuild.acceptsTransfer };
    let passingEvidence: CompatibilityEvidence | undefined;
    let plan: TargetBuildConfig | undefined;

    if (input.target.variant === "planned") {
      plan = state.migrationPlans.get(`${input.target.targetManifestRef}:${input.target.planRef}`);
      if (plan === undefined) {
        throw new ReleaseConflictError("unknown migration plan");
      }
      current = { build: plan.buildId, acceptsTransfer: plan.acceptsTransfer };
      passingEvidence = verifiedMigrationEvidence(input.itemManifestRef, input.target.targetManifestRef);
    }

    const domainOutcome = checkMigration({
      pinnedBuild,
      transferMajor,
      current,
      policy: state.migrationPolicy,
      tested: passingEvidence !== undefined,
      ...(ownerDecision === undefined ? {} : { decision: ownerDecision.decision }),
    });

    const recordDisposition = (result: ContractMigrationDisposition): ContractMigrationDisposition => {
      const validated = checked("MigrationDisposition", validateMigrationDisposition, result, input.projectId);
      const entry = { inputDigest, result: validated };
      migrationEffects.set(effectKey, entry);
      migrationChecks.set(boundaryKey, entry);
      return validated;
    };

    if (domainOutcome.kind === "not_needed") {
      return recordDisposition({ variant: "not_needed" });
    }
    if (domainOutcome.kind === "unavailable") {
      return recordDisposition({
        variant: "unavailable",
        reason: domainOutcome.reason,
        evidenceRef: asId(`ev-mig-${domainOutcome.reason}-${input.boundaryTraversalId}`),
      });
    }

    if (passingEvidence === undefined || plan === undefined) {
      throw new Error("authorized migration requires a planned target and passing compatibility evidence");
    }
    const authSlot = `${input.projectId}:${input.itemId}:${input.itemManifestRef}:${input.boundaryTraversalId}`;
    if (authorizedAtBoundary.has(authSlot)) {
      throw new ReleaseConflictError("at most one authorized move is permitted per source manifest and boundary");
    }
    authorizedAtBoundary.add(authSlot);

    let authorization: Extract<ContractMigrationDisposition, { variant: "authorized" }>["authorization"];
    if (state.migrationPolicy === "ask") {
      if (ownerDecision === undefined || ownerDecision.decision !== "approved") {
        throw new Error("ask policy requires an approved owner decision");
      }
      authorization = {
        variant: "owner",
        ownerAuthorizationRef: asId(ownerDecision.approvalRef),
      };
    } else {
      authorization = {
        variant: "rule",
        ruleRef: asId(state.migrationRuleRef),
      };
    }

    return recordDisposition({
      variant: "authorized",
      toBuild: asId(domainOutcome.toBuild),
      compatibilityEvidenceRef: passingEvidence.evidenceId,
      authorization,
      evidenceObligationRefs: plan.evidenceObligationRefs.map(asId),
    });
  });

  return {
    state,
    activities: registerActivities([resolveItemManifest, resolveRuntimeActivity, checkMigrationActivity]),
  };
}
