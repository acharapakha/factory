import { isDeepStrictEqual } from "node:util";
import {
  type ClientPrincipal,
  QUESTION_DENY,
  type Ref,
  type SettingsSnapshot,
  type SettingsSnapshotResult,
  validateDigest,
  validateId,
} from "@acharapakha/factory-contracts";
import type { Instant, ProjectId } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject, lifecycle } from "../directory.ts";
import { ProvisionError, StorageRefusal } from "../errors.ts";
import { blockers } from "../statements/archive.ts";
import {
  finishStep,
  insertChange,
  insertPlace,
  moveProject,
  type OwnerLayer,
  type PlaceAccess,
  placeChoice,
  type StoredSetup,
  storedSetup,
} from "../statements/projects.ts";
import { hasOpenItem, holdPlaces, holdQuestions } from "../statements/releases.ts";
import { clock } from "../statements/step-up.ts";
import type { Tx } from "../transaction.ts";
import type { ProjectTag } from "./projects.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";
import { invalid, stale } from "./refusal.ts";
import { runtimeReleaseOf } from "./releases.ts";
import {
  latest,
  lockSettings,
  machinePointer,
  readSettingsLayer,
  recordSettingsLayerWithin,
  recordSnapshotWithin,
  type SettingsLayerRevision,
  type SnapshotLayers,
} from "./settings.ts";

export type ProjectChangeRequest = CommandRequest &
  (
    | { operationName: "add_protected_path"; payload: { path: string } }
    | { operationName: "allow_questions"; payload: { expectedRevision: number } }
    | { operationName: "archive"; payload: { variant: "archive" } }
    | { operationName: "run_place"; payload: PlaceRequest }
  );

/** Where the agents of a project's new tickets work: in the sandbox, or directly on this computer. */
export type RunPlace = PlaceAccess["place"];
/** As the owner asked. What is left out comes from the project file, and the confirmed subject names it. */
export interface PlaceRequest {
  readonly place: RunPlace;
  readonly readable?: string[];
  readonly commands?: Record<string, string>;
}
const placeOperation = { machine: "run_on_machine", sandbox: "run_in_sandbox" } as const;

export interface QuestionGuard {
  instance: ProjectContext;
  checkFile(): Promise<void>;
}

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
      subject: { patch: { "policy.protected_paths": string[] } | { "policy.hard_deny": string[] } };
      machine?: SettingsLayerRevision;
      resolve(layers: SnapshotLayers): Pick<SettingsSnapshot, "values" | "provenance">;
    }
  | { subjectDigest: string; subject: { lifecycle: "archived" } }
  | { subjectDigest: string; subject: { choices: number; access: PlaceAccess } }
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
  guard?: QuestionGuard,
) {
  const { projectId } = ctx;
  if (
    request.target !== projectId ||
    (!(
      request.operationName === "allow_questions" &&
      Number.isSafeInteger(request.payload?.expectedRevision) &&
      Object.keys(request.payload).length === 1
    ) &&
      !(request.operationName === "archive" && request.payload?.variant === "archive") &&
      !(request.operationName === "run_place" && Object.hasOwn(placeOperation, request.payload?.place)) &&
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
    } else if (request.operationName === "add_protected_path" && (await tx.query(hasOpenItem))[0])
      throw new ProvisionError("ticket_open");
    const [stored] = await tx.query(storedSetup);
    if (!stored?.snapshot || !stored.ownerLayer) throw new ProvisionError("incomplete");
    const { snapshot, ownerLayer } = stored;
    const { machineId } = snapshot.effectiveScope;
    if (!machineId || snapshot.effectiveScope.projectId !== projectId) throw new ProvisionError("incomplete");
    if (request.operationName === "allow_questions") {
      if (guard?.instance.projectId !== instanceProject) stale();
      // The service reads in its own tenant. This transaction excludes user writes until commit.
      await lockSettings(tx, instanceProject);
      const current = await readSettingsLayer(guard.instance, { layer: "user", subjectId: principal.actor.actorId });
      if (current?.values["policy.hard_deny"]?.includes(QUESTION_DENY)) throw new ProvisionError("user_denied");
      if (!isDeepStrictEqual(current, ownerLayer)) throw new ProvisionError("user_changed");
      await guard.checkFile();
    }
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
    const recordUse = async (
      before: number,
      after: number,
      oldSnapshot: string | null,
      newSnapshot: string | null,
      operation: string = request.operationName,
    ) => {
      const [used] = await tx.query(
        insertChange,
        projectId,
        key,
        principal.actor.actorId,
        at,
        operation,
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
    if (request.operationName === "run_place") {
      const { place } = request.payload;
      const choices = (await tx.query(placeChoice))[0]?.choices ?? 0;
      if (!("access" in checked.subject)) stale();
      const { access } = checked.subject;
      if (access.place !== place || checked.subject.choices !== choices) stale();
      await recordUse(choices, choices + 1, null, null, placeOperation[place]);
      const { readable, commands } = access.place === "machine" ? access : { readable: [], commands: {} };
      const stored = [JSON.stringify(readable), JSON.stringify(commands)] as const;
      await tx.query(insertPlace, projectId, choices + 1, place, ...stored);
      await tx.query(holdPlaces, projectId, choices);
      return {
        variant: "applied",
        resultingRef: {
          projectId,
          kind: "project_place",
          id: projectId,
          revision: String(choices + 1),
          schemaId: "urn:factory:projects:ProjectPlaceCommand:1",
          labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
          provenanceRef: request.commandId,
        },
      };
    }
    if (!("resolve" in checked)) stale();
    if (checked.machine ? refs.length !== 3 || !pinned(refs[0], checked.machine) : refs.length !== 2) stale();

    const values = { ...layer.values };
    const { patch } = checked.subject;
    if (request.operationName === "allow_questions") {
      if (request.payload.expectedRevision !== layer.revision) stale();
      const prior = values["policy.hard_deny"];
      if (!prior || !("policy.hard_deny" in patch)) stale();
      const next = patch["policy.hard_deny"];
      const removed = prior.filter((entry) => !next.includes(entry));
      // The release of an open ticket may not have these skills, so its next start would fail.
      const skills = removed.filter((entry) => entry.startsWith("skill:"));
      if (skills.length > 0) {
        if ((await tx.query(hasOpenItem))[0]) throw new ProvisionError("ticket_open");
        const release = await runtimeReleaseOf(tx);
        const served = release?.revoked === false ? release.manifest.skills.map(({ family }) => `skill:${family}`) : [];
        if (!skills.every((entry) => served.includes(entry))) stale();
      }
      values["policy.hard_deny"] = next;
      await tx.query(holdQuestions, projectId, layer.revision);
    } else {
      const paths = "policy.protected_paths" in patch && patch["policy.protected_paths"];
      const prior = layer.values["policy.protected_paths"] ?? [];
      if (
        !Array.isArray(paths) ||
        !paths.includes(request.payload.path) ||
        !prior.every((path) => paths.includes(path))
      )
        invalid("Invalid protected path addition");
      values["policy.protected_paths"] = paths;
    }
    const revision = await recordSettingsLayerWithin(
      tx,
      projectId,
      {
        layer: "project",
        subjectId: projectId,
        expectedRevision: layer.revision,
        values,
        effectiveFrom: at,
      },
      principal.actor,
      request.operationName,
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
