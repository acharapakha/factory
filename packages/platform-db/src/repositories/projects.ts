import { isDeepStrictEqual } from "node:util";
import {
  type ActorRef,
  type ClientPrincipal,
  type SettingsSnapshotResult,
  validateClientPrincipal,
  validateDigest,
  validateId,
  validateProjectId,
  validateSettingsSnapshotResult,
} from "@acharapakha/factory-contracts";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { grantKind, instanceProject, lifecycle } from "../directory.ts";
import { ProvisionError, StorageRefusal } from "../errors.ts";
import { claimSetup } from "../runner.ts";
import { blockers } from "../statements/archive.ts";
import { installedPool } from "../statements/capacity.ts";
import { admissionPolicy, lockStarts, saveAdmissionPolicy } from "../statements/intakes.ts";
import { projectActive, projectStatus } from "../statements/project-active.ts";
import * as sql from "../statements/projects.ts";
import { active, hasOpenItem, openItemId } from "../statements/releases.ts";
import { connect, type Options, principalKey, type Tx } from "../transaction.ts";
import { rejectNul, repository } from "./activity.ts";
import { openTicket, runPlaceIn } from "./intakes.ts";
import {
  applyChange,
  type CheckProjectChange,
  type ProjectChangeProof,
  type ProjectChangeRequest,
  type QuestionGuard,
} from "./project-change.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";

export function readProjectStatus(ctx: ProjectContext) {
  return repository(ctx).run(async (tx) => (await tx.query(projectStatus))[0]);
}

export type { OwnerLayer, PlaceAccess, ProjectSetup, StoredSetup } from "../statements/projects.ts";

/** An owner can still open a suspended or archived project for its history. */
export function isProjectActive(ctx: ProjectContext): Promise<boolean> {
  return repository(ctx).run(async (tx) => (await tx.query(projectActive))[0] === true);
}

/** What the operator set up for this project. Undefined for a project that was made another way. */
export async function readProjectSetup(ctx: ProjectContext): Promise<sql.StoredSetup | undefined> {
  return repository(ctx).run(async (tx) => (await tx.query(sql.readSetup))[0]);
}

/**
 * Where the agents of the project's new tickets work. The owner's last confirmed choice holds over the file, whose
 * place setup stored. Undefined for a project without setup.
 */
export async function readRunPlace(ctx: ProjectContext) {
  return repository(ctx).run((tx) => runPlaceIn(tx));
}

/**
 * The owner's choice that counts for this ticket: the one it began under. Undefined when it began before the first
 * choice, so that the project file says it.
 */
export async function readTicketPlace(ctx: ProjectContext, itemId: string) {
  return repository(ctx).run(async (tx) => (await tx.query(sql.ticketPlace, itemId))[0]);
}

export async function readActiveRelease(ctx: ProjectContext) {
  return repository(ctx).run(async (tx) => (await tx.query(active))[0]);
}

export async function hasOpenItems(ctx: ProjectContext): Promise<boolean> {
  return repository(ctx).run(async (tx) => (await tx.query(hasOpenItem)).length > 0);
}

export interface ProjectIdentities {
  readonly projectId: ProjectId;
  readonly owner: ActorRef;
  /** Each service gets member access to this project and nothing else. */
  readonly services: readonly ActorRef[];
}
export interface ProjectClaim extends ProjectIdentities {
  readonly setup: sql.ProjectSetup;
  /** Of the whole project file. */
  readonly digest: string;
  /** Whether the caller found the file usable. One that it didn't look at is only taken if nothing changed. */
  readonly checked: boolean;
  /** A setting that needs the owner's proof and is looser in this file than in the settings stored last. */
  readonly loosened?: string | undefined;
}
export type ProjectTag = keyof typeof lifecycle;
export interface ProjectPosition {
  readonly projectId: ProjectId;
  readonly tag: ProjectTag;
  readonly step?: string;
}
/** What a claim found. `used` says that a ticket was started in this project, so something may rest on its files. */
export interface ClaimedProject extends ProjectPosition {
  readonly used: boolean;
}
export interface ResolvedSettings {
  readonly snapshot: SettingsSnapshotResult;
  readonly ownerLayer: sql.OwnerLayer;
}
export type ProjectDirectory = Pick<ReturnType<typeof openDirectory>, "exclusively" | "claim" | "move">;

interface InventoryProject {
  readonly projectId: ProjectId;
  readonly lifecycle: ProjectTag;
  readonly places?: number;
  readonly step?: string;
  readonly version: number;
  readonly openWork: boolean;
  readonly openKinds: readonly string[];
  /** Only for the project asked about: the key of its open ticket, or the ID of work that has none. */
  readonly ticket?: string;
  /** What the last claim asked for, whether its setup finished or not. */
  readonly setup?: sql.ProjectSetup;
  /** Its setup failed, it was never active and it has no work, so it stands in nobody's way. */
  readonly unused?: true;
}

/** The parts of a setup that finished tickets still point to, and the run slot that belongs to the profile. */
function fixedPart(before: sql.ProjectSetup, after: sql.ProjectSetup): string | undefined {
  for (const part of ["repos", "connectors", "configId", "profileImports"] as const)
    if (!isDeepStrictEqual(before.configuration[part], after.configuration[part])) return `configuration.${part}`;
  return before.profileId === after.profileId ? undefined : "profileId";
}

/** Changes who may open a project. It needs the login that owns the schema, which no service holds. */
export function openDirectory(options: Options) {
  const { close, transact } = connect(options, "factory_migrator");

  function identities({ projectId, owner, services }: ProjectIdentities) {
    const ownerKey = owner.kind === "human" ? principalKey(owner) : undefined;
    const members = services.map((service) => (service.kind === "service" ? principalKey(service) : undefined));
    if (!validateProjectId(projectId) || projectId === instanceProject || !ownerKey)
      throw new ProvisionError("invalid");
    return {
      ownerKey,
      members: members.map((member) => {
        if (!member) throw new ProvisionError("invalid");
        return member;
      }),
    };
  }

  async function verify(run: Tx["query"], projectId: string, ownerKey: string, members: readonly string[]) {
    for (const [key, project, kind] of [
      [ownerKey, instanceProject, grantKind.owner],
      [ownerKey, projectId, grantKind.owner],
      ...members.map((member) => [member, projectId, grantKind.member] as const),
    ] as const)
      if (!(await run(sql.liveGrant, key, project, kind))[0]) throw new ProvisionError("identity_closed");
  }

  /** Directory operations run before the callback, because a callback can't run these statements. */
  async function scoped<T>(projectId: string, change: (run: Tx["query"]) => Promise<T>): Promise<T> {
    let refusal: unknown;
    try {
      return await transact(
        projectId,
        async (run) => {
          const result = await change(run).catch((error: unknown) => {
            refusal = error;
            throw error;
          });
          return { readOnly: false, result };
        },
        async (_tx, { result }) => result,
      );
    } catch (error) {
      throw refusal instanceof ProvisionError || refusal instanceof StorageRefusal ? refusal : error;
    }
  }

  function locked<T>(projectId: string, change: (run: Tx["query"]) => Promise<T>) {
    return scoped(projectId, async (run) => {
      await run(sql.lockDirectory);
      return change(run);
    });
  }

  return {
    close,

    /** Lock in intake order. Its authority holds the same project row for share before taking lockStarts. */
    async control(
      ctx: ProjectContext,
      request: CommandRequest & {
        preconditions: { expectedRevision: string };
        payload: { variant: "suspend" | "resume" };
      },
      next: (from: "active" | "suspended") => "active" | "suspended" | undefined,
    ) {
      const { projectId } = ctx;
      const { owner, client } = repository(ctx);
      if (!owner || !client?.verifiedOwnerChannel || projectId === instanceProject)
        throw new ProvisionError("not_owner");
      const key = principalKey(client.actor);
      const input = structuredClone(request);
      if (!key || input.operationName !== "ControlProjectLifecycle" || input.target !== projectId)
        throw new ProvisionError("invalid");
      return scoped(projectId, async (run) => {
        await run(sql.lockSetup);
        await run(sql.lockDirectory);
        await verify(run, projectId, key, []);
        const [row] = await run(sql.projectRow, projectId);
        if (!row?.standard || (row.tag !== "active" && row.tag !== "suspended"))
          throw new ProvisionError("not_available");
        const from = row.tag;
        await run(lockStarts, projectId);
        return disposeWithin({ query: run }, ctx, input, async () => {
          if (input.preconditions.expectedRevision !== String(row.version))
            return { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } };
          const to = next(from);
          if (to === from || to !== (input.payload.variant === "resume" ? "active" : "suspended"))
            return { variant: "declined", decline: { code: "invalid_request", recovery: { variant: "none" } } };
          // Only a stop waits for work. What came in while the project was stopped needs the start to be delivered.
          const [item] = to === "suspended" ? await run(openItemId) : [];
          if (item) {
            const ticket = `open_item:${(await openTicket(run))?.ticket.identifier ?? item}`;
            return {
              variant: "declined",
              decline: {
                code: "unroutable",
                recovery: { variant: "ref", recoveryRef: validateId(ticket) ? ticket : item },
              },
            };
          }
          await run(sql.moveProject, projectId, lifecycle[to]);
          return {
            variant: "applied",
            resultingRef: {
              projectId,
              kind: "project",
              id: projectId,
              revision: String(row.version + 1),
              schemaId: "urn:factory:common:ProjectId:1",
              labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
              provenanceRef: input.commandId,
            },
          };
        });
      });
    },

    /** Recheck both grants even on replay. The project row excludes starts through receipt settlement. */
    async commitChange(
      ctx: ProjectContext,
      request: ProjectChangeRequest,
      proof: ProjectChangeProof,
      check: CheckProjectChange,
      guard?: QuestionGuard,
    ) {
      const { projectId } = ctx;
      const { owner, client } = repository(ctx);
      if (!owner || !client?.verifiedOwnerChannel || projectId === instanceProject)
        throw new ProvisionError("not_owner");
      const key = principalKey(client.actor);
      if (!key) throw new ProvisionError("invalid");
      const input = structuredClone({ request, proof });
      return scoped(projectId, async (run) => {
        await run(sql.lockSetup);
        await run(sql.lockDirectory);
        await verify(run, projectId, key, []);
        const [row] = await run(sql.projectRow, projectId);
        if (!row?.standard) throw new ProvisionError("not_available");
        return applyChange({ query: run }, ctx, client, row, input.request, input.proof, check, guard);
      });
    },

    /**
     * Close admission before checking idle. Each scope waits for starts already holding its row,
     * then checks work in a separate statement so it sees their commits. Evaluations count for
     * idle, but only standard projects can be set up. Never return a partial inventory.
     */
    async inventory(client: ClientPrincipal, ticketOf?: ProjectId) {
      if (!validateClientPrincipal(client) || !client.verifiedOwnerChannel) throw new ProvisionError("invalid");
      const ownerKey = principalKey(client.actor);
      if (!ownerKey) throw new ProvisionError("invalid");

      // A new installation has no owner grant until the first claim.
      const ids = () =>
        locked("", async (run) => {
          const entries = await run(sql.projectEntries);
          if (!entries.length && (await run(sql.installationClaimed))[0]) {
            if ((await run(sql.foreignOwner, ownerKey, instanceProject))[0]) throw new ProvisionError("not_owner");
            if (!(await run(sql.liveGrant, ownerKey, instanceProject, grantKind.owner))[0])
              throw new ProvisionError("identity_closed");
          }
          return entries;
        });
      const before = await ids();
      const projects: InventoryProject[] = [];
      const kinds = new Set<string>();
      for (const projectId of before) {
        const { standard, tag, version, stored, opened, openKinds, ticket, pool } = await scoped(
          projectId,
          async (run) => {
            await verify(run, projectId, ownerKey, []);
            const [row] = await run(sql.projectRow, projectId);
            if (!row) throw new ProvisionError("not_available");
            const [stored] = await run(sql.storedSetup);
            const opened = (await run(sql.everActive, projectId)).length > 0;
            const openKinds = row.tag === "archived" ? [] : await run(sql.openKinds);
            const [item] = projectId === ticketOf ? await run(openItemId) : [];
            const ticket = item && ((await openTicket(run))?.ticket.identifier ?? item);
            const [pool] = await run(installedPool);
            return { ...row, stored, opened, openKinds, ticket, pool };
          },
        );
        const failed = tag === "provisioning_failed";
        const step = failed ? stored?.failedStep : undefined;
        if (standard)
          projects.push({
            projectId,
            lifecycle: tag,
            ...(pool?.poolId === "main" && { places: pool.totalSlots }),
            version,
            openWork: openKinds.length > 0,
            openKinds,
            ...(ticket && { ticket }),
            ...(step && { step }),
            ...(stored && { setup: stored.setup }),
            ...(failed && !opened && !openKinds.length && { unused: true }),
          });
        for (const kind of openKinds) kinds.add(kind);
      }
      // A setup may have added a scope between transactions.
      if (!isDeepStrictEqual(before, await ids())) throw new ProvisionError("busy");
      return { projects, idle: kinds.size === 0, openKinds: [...kinds] };
    },

    /**
     * Runs a whole setup while no other one runs. Two at once would fail each other's steps. The work calls `held`
     * before each step, and it rejects once the lock is lost.
     */
    async exclusively<T>(work: (held: () => Promise<void>) => Promise<T>): Promise<T> {
      const lock = await claimSetup(options);
      if (!lock) throw new ProvisionError("busy");
      const held = () =>
        lock.check().catch(() => {
          throw new ProvisionError("lock_lost");
        });
      try {
        return await work(held);
      } finally {
        await lock.release();
      }
    },

    /** The command checks again under the lock after confirmation. */
    async archivePreview({ projectId, owner }: Pick<ProjectIdentities, "projectId" | "owner">) {
      const { ownerKey } = identities({ projectId, owner, services: [] });
      return locked(projectId, async (run) => {
        await verify(run, projectId, ownerKey, []);
        const [row] = await run(sql.projectRow, projectId);
        if (!row?.standard || (row.tag !== "active" && row.tag !== "suspended"))
          throw new ProvisionError("not_available");
        return { tag: row.tag, version: row.version, blockers: await run(blockers) };
      });
    },

    /**
     * Makes the project with its owner, or finds it. A repeated claim changes nothing. A changed file takes an active
     * project back into provisioning as long as no ticket is open. Every start holds the project's row until its ticket
     * is stored, so none can begin between this look and the change. Once a ticket was started, some parts of the file
     * are fixed and no protection gets looser. The services get their access only from a setup that finishes, but one that was closed is refused here.
     */
    async claim(input: ProjectClaim): Promise<ClaimedProject> {
      const claim = structuredClone(input);
      const { projectId, setup, digest, checked, loosened } = claim;
      const { ownerKey, members } = identities(claim);
      if (!sql.validSetup(setup) || !validateDigest(digest)) throw new ProvisionError("invalid");
      rejectNul(setup);
      return locked(projectId, async (run) => {
        if ((await run(sql.foreignOwner, ownerKey, projectId))[0]) throw new ProvisionError("not_owner");
        const [row] = await run(sql.projectRow, projectId);
        const [stored] = await run(sql.storedSetup);
        const used = (await run(sql.everStarted)).length > 0;
        let tag = row?.tag ?? "provisioning";
        if (row) {
          if (!row.standard || !stored || row.tag === "suspended" || row.tag === "archived")
            throw new ProvisionError("not_available");
          if (stored.digest !== digest) {
            if (!checked || (await run(hasOpenItem))[0])
              throw new ProvisionError("ticket_open", (await openTicket(run))?.ticket.identifier);
            const fixed = used ? fixedPart(stored.setup, setup) : undefined;
            if (fixed) throw new ProvisionError("fixed_part", fixed);
            if (used && loosened) throw new ProvisionError("loosened", loosened);
            if (tag === "active") {
              tag = "provisioning";
              await run(sql.moveProject, projectId, lifecycle[tag]);
            }
          }
        } else await run(sql.insertProject, projectId);
        await run(sql.addPrincipal, ownerKey);
        for (const project of [instanceProject, projectId]) await run(sql.addGrant, ownerKey, project, grantKind.owner);
        await verify(run, projectId, ownerKey, []);
        for (const member of members)
          if ((await run(sql.closedMember, member, projectId))[0]) throw new ProvisionError("identity_closed");
        if (stored?.digest !== digest) await run(sql.saveSetup, projectId, JSON.stringify(setup), digest.slice(7));
        const step = stored?.failedStep;
        return { projectId, tag, used, ...(step === undefined ? {} : { step }) };
      });
    },

    /**
     * Moves the project along its lifecycle. `next` is the settings domain's rule for the stored state. A setup
     * finishes with its settings: only then the services get their access, and only while every identity is open and
     * a release is active.
     */
    async move(
      input: ProjectIdentities,
      next: (state: ProjectPosition) => ProjectPosition,
      settings?: ResolvedSettings,
      automatic = false,
    ): Promise<ProjectPosition> {
      const { projectId } = input;
      const { ownerKey, members } = identities(input);
      if (
        settings !== undefined &&
        (!validateSettingsSnapshotResult(settings.snapshot) ||
          settings.snapshot.effectiveScope.projectId !== projectId ||
          !sql.validOwnerLayer(settings.ownerLayer))
      )
        throw new ProvisionError("invalid");
      return locked(projectId, async (run) => {
        const [row] = await run(sql.projectRow, projectId);
        const [stored] = await run(sql.storedSetup);
        if (!row?.standard || row.tag === "archived" || row.tag === "suspended" || !stored)
          throw new ProvisionError("not_available");
        const step = stored.failedStep;
        const from: ProjectPosition = { projectId, tag: row.tag, ...(step === undefined ? {} : { step }) };
        const to = { ...next({ ...from }) };
        if (
          to.projectId !== projectId ||
          (to.tag !== "provisioning" && to.tag !== "provisioning_failed" && to.tag !== "active")
        )
          throw new ProvisionError("invalid");
        if (to.tag === "active" && !settings) {
          if (from.tag === "active") return to;
          throw new ProvisionError("incomplete");
        }
        if (to.tag === "active") {
          const firstActivation =
            automatic && from.tag === "provisioning" && !(await run(sql.everActive, projectId))[0];
          for (const member of members) {
            await run(sql.addPrincipal, member);
            await run(sql.addGrant, member, projectId, grantKind.member);
          }
          await verify(run, projectId, ownerKey, members);
          if (!(await run(active))[0]) throw new ProvisionError("incomplete");
          if (firstActivation && !(await run(admissionPolicy))[0])
            await run(saveAdmissionPolicy, projectId, "auto", 1, 1, false);
        }
        if (to.tag !== from.tag) await run(sql.moveProject, projectId, lifecycle[to.tag]);
        const failed = to.tag === "provisioning_failed" ? (to.step ?? null) : null;
        const same = !settings || stored.snapshot?.snapshotRef.id === settings.snapshot.snapshotRef.id;
        if (failed !== (step ?? null) || !same)
          await run(
            sql.finishStep,
            failed,
            settings ? JSON.stringify(settings.snapshot) : null,
            settings ? JSON.stringify(settings.ownerLayer) : null,
          );
        return to;
      });
    },
  };
}
