import {
  type ClientPrincipal,
  type Ref,
  type SettingsSnapshot,
  type SettingsSnapshotResult,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import type { Instant, ProjectId } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { lifecycle } from "../directory.ts";
import { ProvisionError, StorageRefusal } from "../errors.ts";
import { blockers } from "../statements/archive.ts";
import {
  finishStep,
  insertChange,
  moveProject,
  type OwnerLayer,
  type StoredSetup,
  storedSetup,
} from "../statements/projects.ts";
import { hasOpenItem } from "../statements/releases.ts";
import { clock } from "../statements/step-up.ts";
import type { Tx } from "../transaction.ts";
import type { ProjectTag } from "./projects.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";
import { invalid, stale } from "./refusal.ts";
import {
  latest,
  lockSettings,
  machinePointer,
  recordSettingsLayerWithin,
  recordSnapshotWithin,
  type SettingsLayerRevision,
  type SnapshotLayers,
} from "./settings.ts";

export type ProjectChangeRequest = CommandRequest &
  (
    | { operationName: "add_protected_path"; payload: { path: string } }
    | { operationName: "archive"; payload: { variant: "archive" } }
  );

export interface ProjectChangeProof {
  readonly tag: "verified";
  readonly challenge: { challengeId: string; aggregateDigest: string; expiresAt: number };
}

/** The feature rebuilds the subject and verifies the proof against it at the database time. */
export type CheckProjectChange = (current: {
  principal: ClientPrincipal;
  projectId: ProjectId;
  projectVersion: number;
  request: ProjectChangeRequest;
  stored: StoredSetup & { snapshot: SettingsSnapshotResult; ownerLayer: OwnerLayer };
  layer: SettingsLayerRevision;
  now: Instant;
}) =>
  | {
      subjectDigest: string;
      subject: { patch: { "policy.protected_paths": string[] } };
      machine?: SettingsLayerRevision;
      resolve(layers: SnapshotLayers): Pick<SettingsSnapshot, "values" | "provenance">;
    }
  | { subjectDigest: string; subject: { lifecycle: "archived" } }
  | undefined;

function pinned(ref: Ref | undefined, layer: SettingsLayerRevision) {
  return (
    ref?.kind === `settings_${layer.layer}` &&
    ref.id === layer.subjectId &&
    ref.revision === String(layer.revision) &&
    ref.digest === layer.hash
  );
}

/** The operator owns this transaction. Only the identity for the receipt comes from the client context. */
export function applyChange(
  tx: Tx,
  ctx: ProjectContext,
  principal: ClientPrincipal,
  row: { tag: ProjectTag; version: number },
  request: ProjectChangeRequest,
  proof: ProjectChangeProof,
  check: CheckProjectChange,
) {
  const { projectId } = ctx;
  if (
    request.target !== projectId ||
    (!(request.operationName === "archive" && request.payload?.variant === "archive") &&
      !(request.operationName === "add_protected_path" && typeof request.payload?.path === "string"))
  )
    invalid("Invalid project change request");
  return disposeWithin(tx, ctx, request, async (_, key) => {
    if (row.tag !== "active" && !(row.tag === "suspended" && request.operationName === "archive"))
      throw new ProvisionError("not_available");
    if (request.operationName === "archive") {
      const pending = await tx.query(blockers);
      if (pending.length)
        throw new ProvisionError("archive_blocked", pending.map(({ kind, id }) => `${kind} ${id}`).join(", "));
    } else if ((await tx.query(hasOpenItem))[0]) throw new ProvisionError("ticket_open");
    const [stored] = await tx.query(storedSetup);
    if (!stored?.snapshot || !stored.ownerLayer) throw new ProvisionError("incomplete");
    const { snapshot, ownerLayer } = stored;
    const { machineId } = snapshot.effectiveScope;
    if (!machineId || snapshot.effectiveScope.projectId !== projectId) throw new ProvisionError("incomplete");
    await lockSettings(tx, projectId, machineId);
    const layer = await latest(tx, projectId, { layer: "project", subjectId: projectId });
    const refs = snapshot.layerRevisionRefs;
    if (!layer || !pinned(refs.at(-1), layer) || !pinned(refs.at(-2), ownerLayer)) stale();
    const pointer = await machinePointer(tx, machineId);
    const machine = refs.length === 3 ? refs[0] : undefined;
    if (machine?.revision !== pointer?.revision.toString() || machine?.digest !== pointer?.hash) stale();

    const [now] = await tx.query(clock);
    if (!now || proof.tag !== "verified") throw new StorageRefusal("step_up_required");
    const { challengeId, aggregateDigest, expiresAt } = proof.challenge;
    if (
      !validateId(challengeId) ||
      !validateDigest(aggregateDigest) ||
      !Number.isSafeInteger(expiresAt) ||
      now >= expiresAt
    )
      throw new StorageRefusal("step_up_required");
    const checked = check(
      structuredClone({
        principal,
        projectId,
        projectVersion: row.version,
        request,
        stored: { ...stored, snapshot, ownerLayer },
        layer,
        now,
      }),
    );
    if (!checked || checked.subjectDigest !== aggregateDigest) stale();
    const at = new Date(now).toISOString();
    const recordUse = async (before: number, after: number, oldSnapshot: string | null, newSnapshot: string | null) => {
      const [used] = await tx.query(
        insertChange,
        projectId,
        key,
        principal.actor.actorId,
        at,
        request.operationName,
        before,
        after,
        oldSnapshot,
        newSnapshot,
        challengeId,
        aggregateDigest.slice(7),
      );
      if (!used) throw new StorageRefusal("challenge_closed");
    };
    if (request.operationName === "archive") {
      if (!("lifecycle" in checked.subject) || checked.subject.lifecycle !== "archived") stale();
      if (!(await tx.query(moveProject, projectId, lifecycle.archived))[0]) throw new ProvisionError("not_available");
      await recordUse(row.version, row.version + 1, null, null);
      return {
        variant: "applied",
        resultingRef: {
          projectId,
          kind: "project",
          id: projectId,
          revision: String(row.version + 1),
          schemaId: "urn:factory:projects:ProjectLifecycleCommand:1",
          labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
          provenanceRef: request.commandId,
        },
      };
    }
    if (!("resolve" in checked)) stale();
    if (checked.machine ? refs.length !== 3 || !pinned(refs[0], checked.machine) : refs.length !== 2) stale();

    const paths = checked.subject.patch?.["policy.protected_paths"];
    const prior = layer.values["policy.protected_paths"] ?? [];
    if (!Array.isArray(paths) || !paths.includes(request.payload.path) || !prior.every((path) => paths.includes(path)))
      invalid("Invalid protected path addition");
    const revision = await recordSettingsLayerWithin(
      tx,
      projectId,
      {
        layer: "project",
        subjectId: projectId,
        expectedRevision: layer.revision,
        values: { ...layer.values, "policy.protected_paths": paths },
        effectiveFrom: at,
      },
      principal.actor,
    );
    const next = await recordSnapshotWithin(
      tx,
      projectId,
      {
        machineId,
        machine: checked.machine ?? null,
        user: ownerLayer,
        labels: snapshot.snapshotRef.labels,
        provenanceRef: "project-change",
        resolvedAt: at,
      },
      [],
      checked.resolve,
    );
    if (!(await tx.query(finishStep, null, JSON.stringify(next), null))[0]) throw new ProvisionError("incomplete");
    await recordUse(layer.revision, revision, snapshot.snapshotRef.id, next.snapshotRef.id);
    return { variant: "applied", resultingRef: next.snapshotRef };
  });
}
