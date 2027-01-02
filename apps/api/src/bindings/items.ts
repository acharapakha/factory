import { isAbsolute, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { workspaceEditor } from "@acharapakha/factory-connectors/workspace-clone";
import type { ActorRef, ClientPrincipal, Digest, ProjectId } from "@acharapakha/factory-contracts";
import { scanJson } from "@acharapakha/factory-features/gateway/api";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import {
  isOwner,
  isProjectActive,
  type openRepositories,
  type ProjectContext,
  readItemIntake,
} from "@acharapakha/factory-platform-db";
import { admissionBindings } from "./admission.ts";
import { approvalBindings } from "./approvals.ts";
import { autoStarts } from "./auto-start.ts";
import type { VisibleProjects } from "./capabilities.ts";
import { chatReach } from "./chat-login.ts";
import { commandBindings } from "./commands.ts";
import { databaseLogin, gateway, openDatabase, POOLS, StartError } from "./database.ts";
import { handoffBindings } from "./handoffs.ts";
import { instanceProjects, projectAdmissionOpen } from "./instance-projects.ts";
import { currentTicket, intakeBindings } from "./intake.ts";
import { loginsFor } from "./logins.ts";
import { openVersions } from "./new-version.ts";
import { ownBindings } from "./own.ts";
import { planTickets } from "./plan-tickets.ts";
import { programReach } from "./program-reach.ts";
import { placeSources } from "./project-change.ts";
import { backgroundModelDiscovery, readProjectModelChoices } from "./project-models.ts";
import { projectSource } from "./project-source.ts";
import { type ProjectReadiness, parseRunnerProjects } from "./readiness.ts";
import { resultBindings } from "./result.ts";
import { ticketRoundScope } from "./round-scope.ts";
import { publishRoundSplit, settleRoundSplit } from "./round-split.ts";
import { runActionBindings } from "./run-actions.ts";
import { runnerSettings } from "./runner.ts";
import { openChecks } from "./scan.ts";
import { settingsBinding } from "./settings.ts";
import { spendBindings } from "./spend.ts";
import { readApprovalCode } from "./step-up.ts";
import { stepBindings } from "./steps.ts";
import { readRetroOwn, readSuggestions, suggestionBindings } from "./suggestions.ts";
import { talkBindings } from "./talk.ts";
import { chatChoices, ticketChatBindings } from "./ticket-chat.ts";
import { ticketBindings } from "./tickets.ts";
import { timingBindings } from "./timing.ts";
import { trackerDelivery } from "./tracker-updates.ts";
import { checkTrackers, type TrackerEntry } from "./trackers.ts";
import { watchBindings } from "./watch.ts";
import { ticketsBeforeRestart, workBindings } from "./work.ts";

const servingBuild = "api";
// Runners refresh every minute. Allow a missed refresh and time for a retry.
const passLifetimeMs = 150_000;

type Database = Pick<ReturnType<typeof openRepositories>, "resolveScope" | "listProjects">;

// This start serves only the listed projects. A grant elsewhere must never let a ticket start in another one.
export function servedProjects(database: Database, served: () => readonly ProjectId[]): Database {
  return {
    async resolveScope(caller, ref, sponsor) {
      if (!served().some((id) => id === ref)) return { ok: false, error: "not_found" };
      return database.resolveScope(caller, ref, sponsor);
    },
    async listProjects(caller) {
      const projects = served();
      return (await database.listProjects(caller)).filter((id) => projects.includes(id));
    },
  };
}

/**
 * The operations on items. Without `PGHOST` there are none. With it the database must work, and the installation must
 * have an owner, or the process stops.
 */
export async function openItems(
  env: NodeJS.ProcessEnv,
  trackers: readonly TrackerEntry[],
  {
    approvalCode,
    passthrough,
    criticalPaths,
  }: {
    readonly approvalCode: boolean;
    readonly passthrough: ProjectId | undefined;
    readonly criticalPaths: readonly string[];
  },
  readiness: ProjectReadiness,
  now = () => performance.now(),
) {
  if (env.PGHOST === undefined) return undefined;
  const logins = loginsFor(env);
  const { served, ready } = readiness;
  const login = await databaseLogin(env);
  const owner = await logins.owner().catch(() => {
    throw new StartError("The logins in FACTORY_LOGIN_ROOT can't be read");
  });
  const archived = new Set<ProjectId>(
    env.FACTORY_ARCHIVED_PROJECTS === undefined
      ? []
      : parseRunnerProjects(env.FACTORY_ARCHIVED_PROJECTS, "FACTORY_ARCHIVED_PROJECTS"),
  );
  if (!served && !archived.size) throw new StartError("FACTORY_PROJECTS must name at least one project");
  if (readiness.configured.some((id) => archived.has(id)))
    throw new StartError("An archived project cannot also be served for starts.");
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
  const requests = env.FACTORY_PROJECT_REQUESTS;
  if (requests !== undefined && !isAbsolute(requests))
    throw new StartError("FACTORY_PROJECT_REQUESTS must be an absolute folder.");
  const ownRoot = env.FACTORY_OWN_ROOT;
  if (ownRoot !== undefined && !isAbsolute(ownRoot))
    throw new StartError("FACTORY_OWN_ROOT must be an absolute folder.");
  const checks = await openChecks(env, login.password);
  const passes = new Map<ProjectId, { pins: ReadonlySet<Digest>; expiresAt: number }>();
  const passed = (projectId: ProjectId) => {
    const report = passes.get(projectId);
    return report && now() < report.expiresAt ? report.pins : undefined;
  };
  // An aborted request can still reach us after a withdrawal or a runner restart.
  const latest = new Map<ProjectId, { runnerStart: number; sequence: number }>();
  const checked: NonNullable<HostQuestions["checked"]> = async ({ projectId, runnerStart, sequence, passed: pins }) => {
    const last = latest.get(projectId);
    if (last && (runnerStart < last.runnerStart || (runnerStart === last.runnerStart && sequence <= last.sequence)))
      return true;
    latest.set(projectId, { runnerStart, sequence });
    if (pins.length) passes.set(projectId, { pins: new Set(pins), expiresAt: now() + passLifetimeMs });
    else passes.delete(projectId);
    return true;
  };
  const runner = runnerSettings(env);
  const { db: opened, close } = await openDatabase(login, POOLS.items, () => versions.paused());
  const database = chatReach(opened, logins.owner);
  const db = servedProjects(database, () => [...(served?.() ?? []), ...archived]);
  const files = data === undefined ? undefined : fsArtifactStore({ root: join(data, "artifacts") });
  const { tickets, statusDelivery } = await projectSource(trackers, db, env)
    .then(async (tickets) => {
      await checkTrackers(trackers, db, env, [...new Set([...readiness.configured, ...(served?.() ?? [])])]);
      return { tickets, statusDelivery: trackerDelivery(env, db, tickets, readiness.configured) };
    })
    .catch(async (error: unknown) => {
      await close();
      throw error;
    });
  const source = async (context: ProjectContext) => (archived.has(context.projectId) ? undefined : tickets(context));
  const plans = planTickets(env, db, source, data, files, checks, readiness.configured);
  const delivery = {
    start() {
      versions.start();
      statusDelivery.start();
      plans.start();
    },
    async stop() {
      await Promise.all([versions.stop(), statusDelivery.stop(), plans.stop()]);
    },
  };
  // Only approvals and a program's own receipts go through this.
  const approving = programReach(db, owner, passthrough, ready);
  const researchAvailable = !!files;
  const cleanJson = async (value: unknown) => (await scanJson(value, checks)) === "clean";
  const ownsInstance = async (who: ActorRef | ClientPrincipal) => {
    const instance = await opened.resolveScope(who, "_instance");
    return instance.ok && isOwner(instance.value);
  };
  const principal = gateway(env);
  const versions = await openVersions(env, ownsInstance, async (begun) => {
    const publication = readiness.publication();
    if (!publication) throw new Error("Cannot list served projects.");
    const open = await Promise.all(
      publication.served
        .filter((id) => !archived.has(id))
        .map(async (id) => {
          const scope = await db.resolveScope(principal, id);
          if (!scope.ok) throw new Error("Cannot read open tickets.");
          return ticketsBeforeRestart(scope.value, begun);
        }),
    );
    return {
      waitingFor: open.flatMap((group) => group.waitingFor),
      staysOpen: open.flatMap((group) => group.staysOpen),
    };
  });
  const admit = (id: ProjectId) => ready(id) && (!requests || projectAdmissionOpen(requests, id));
  const auto = autoStarts(env, db, source, {
    served: () => served?.() ?? [],
    ready: admit,
    passed,
    researchAvailable,
    ...(files && {
      suggestions: (context) => readSuggestions(context, null, files, cleanJson),
    }),
    ...(ownRoot !== undefined && {
      own: (entries) => readRetroOwn(ownRoot, entries, cleanJson),
    }),
  });
  const bindings = [
    ...versions.bindings,
    ...admissionBindings(db, servingBuild),
    settingsBinding(
      {
        resolveScope: (caller, ref) => (ref === "_instance" ? opened : db).resolveScope(caller, ref),
      },
      env,
    ),
    ...resultBindings(db, files, servingBuild),
    ...suggestionBindings(db, files, servingBuild, ownRoot === undefined ? undefined : { root: ownRoot, ownsInstance }),
    ...intakeBindings({ db, servingBuild, source, ready, admit, passed, researchAvailable }),
    ...workBindings(db, servingBuild, runner, data ? { data, ownsInstance } : undefined, async (context) =>
      archived.has(context.projectId) ? undefined : tickets.takeoverStatus(context),
    ),
    ...talkBindings(db, servingBuild),
    ...ticketChatBindings(db, servingBuild, chatChoices(env), files, runner, (id) =>
      id === passthrough && !approvalCode && ready(id) ? criticalPaths : undefined,
    ),
    ...(runner ? watchBindings(db, runner.activity, runner.output) : []),
    ...(data ? runActionBindings(db, ownsInstance, workspaceEditor(data), !!runner) : []),
    ...spendBindings(db),
    ...handoffBindings(db, servingBuild),
    ...timingBindings(db),
    ...stepBindings(db, servingBuild),
    ...commandBindings(approving),
    ...ticketBindings(db, source),
    ...instanceProjects({
      trackers,
      teamReader: tickets.teamReader,
      teamSignal: tickets.teamSignal,
      modelChoices: readProjectModelChoices(env, backgroundModelDiscovery(env, tickets.teamSignal)),
      data,
      owner: logins.owner,
      readiness,
      folder: requests,
      db,
      bootId: env.FACTORY_BOOT_ID,
      owned: {
        resolveScope: (caller, ref) => (ref === "_instance" ? opened : db).resolveScope(caller, ref),
      },
      placeSources: (file) => placeSources({ ...env, FACTORY_PROJECT_FILE: file }),
      ownsInstance,
      listProjects: (caller) => db.listProjects(caller),
    }),
    ...(ownRoot === undefined ? [] : ownBindings(ownRoot, ownsInstance)),
    // Before the first login there is nobody who could approve.
    ...(owner
      ? approvalBindings({
          repositories: {
            // Approvals check installation ownership separately from the grant on the served project.
            resolveScope: (caller, ref) =>
              ref === "_instance" ? database.resolveScope(caller, ref) : approving.resolveScope(caller, ref),
          },
          owner,
          approvalCode,
          ready,
          passthrough,
          criticalPaths,
          credentials: () => readApprovalCode(env),
          files,
          servingBuild,
        })
      : []),
  ];
  // Clients choose among these. A project has no stored name, so its ID stands in for one.
  const visibleProjects: VisibleProjects = async (caller) =>
    (await approving.listProjects(caller)).map((projectId) => ({
      projectId,
      name: `project-${projectId}`,
      archived: archived.has(projectId),
    }));
  async function publishSplit(
    context: ProjectContext,
    root: string,
    itemId: string,
    { round, parts }: Pick<Parameters<NonNullable<HostQuestions["split"]>>[0], "round" | "parts">,
  ) {
    const unavailable = () => parts.map(() => false);
    if (!(await isProjectActive(context))) return unavailable();
    const intake = await readItemIntake(context, itemId);
    const teamId = intake?.ticket.tracker?.teamId;
    if (!intake || !teamId || intake.ticket.objective.labels.sensitive) return unavailable();
    const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
    const setup = await source(context);
    if (setup?.project.connectorInstanceId !== connectorInstanceId) return unavailable();
    const publisher = setup.publisher(teamId);
    if (!publisher) return unavailable();
    const parent = await publisher.getIssue({ kind: "id", id: sourceObjectId });
    if (!parent.ok || parent.value.id !== sourceObjectId || parent.value.teamId !== teamId) return unavailable();
    return publishRoundSplit(publisher, root, itemId, round, connectorInstanceId, parent.value, parts);
  }
  return {
    bindings,
    checks,
    checked,
    roundScope:
      data === undefined
        ? undefined
        : async (context: ProjectContext, itemId: string, decision?: string) => {
            if (!(await isProjectActive(context))) return null;
            const intake = await readItemIntake(context, itemId);
            const teamId = intake?.ticket.tracker?.teamId;
            if (!intake || !teamId || intake.ticket.objective.labels.sensitive) return null;
            const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
            return ticketRoundScope(
              join(data, "round-scopes", context.projectId),
              [itemId, connectorInstanceId, sourceObjectId],
              decision,
              cleanJson,
              async () => {
                const setup = await source(context);
                return setup?.project.connectorInstanceId === connectorInstanceId ? setup.publisher(teamId) : undefined;
              },
            );
          },
    ticket: (context: ProjectContext, itemId: string) => currentTicket(context, itemId, source),
    split:
      data === undefined
        ? undefined
        : async (
            context: ProjectContext,
            itemId: string,
            { round, parts }: Parameters<NonNullable<HostQuestions["split"]>>[0],
          ) => {
            const root = join(data, "round-splits", context.projectId);
            return settleRoundSplit(root, itemId, async (pending, keep) => {
              const plan = { round, parts };
              if (pending && (pending.round !== round || JSON.stringify(pending.parts) !== JSON.stringify(parts)))
                return parts.map(() => false);
              if (pending?.confirmed) return parts.map(() => true);
              const unavailable = () => parts.map(() => false);
              if (!(await cleanJson(parts))) return unavailable();
              if (!pending) await keep(plan);
              const confirmed = await publishSplit(context, root, itemId, plan).catch(unavailable);
              if (confirmed.every(Boolean)) await keep({ ...plan, confirmed: true });
              return confirmed;
            });
          },
    pendingSplit:
      data === undefined
        ? undefined
        : async (context: ProjectContext, itemId: string, sensitive: boolean) => {
            const root = join(data, "round-splits", context.projectId);
            return settleRoundSplit(root, itemId, async (pending, keep) => {
              if (!pending) return { missing: [] };
              if (sensitive || !(await cleanJson(pending.parts))) return null;
              if (pending.confirmed) return { parts: pending.parts };
              const confirmed = await publishSplit(context, root, itemId, pending).catch(() =>
                pending.parts.map(() => false),
              );
              const missing = pending.parts.filter((_, index) => !confirmed[index]).map(({ title }) => title);
              if (missing.length) return { missing };
              await keep({ ...pending, confirmed: true });
              return { parts: pending.parts };
            });
          },
    runner,
    visibleProjects,
    archived,
    delivery,
    auto,
    stopReads: tickets.stopReads,
    async close() {
      await tickets.dispose();
      await close();
    },
  };
}
