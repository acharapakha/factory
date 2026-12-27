import { isAbsolute, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import type { Digest, ProjectId } from "@acharapakha/factory-contracts";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import { admissionBindings } from "./admission.ts";
import { approvalBindings } from "./approvals.ts";
import type { VisibleProjects } from "./capabilities.ts";
import { commandBindings } from "./commands.ts";
import { databaseLogin, openDatabase, StartError } from "./database.ts";
import { intakeBindings } from "./intake.ts";
import { logins } from "./logins.ts";
import { programReach } from "./program-reach.ts";
import { type OpenTracker, projectSource } from "./project-source.ts";
import { parseRunnerProjects, projectReadiness } from "./readiness.ts";
import { resultBindings } from "./result.ts";
import { openChecks } from "./scan.ts";
import { spendBindings } from "./spend.ts";
import { readApprovalCode } from "./step-up.ts";
import { stepBindings } from "./steps.ts";
import { talkBindings } from "./talk.ts";
import { ticketBindings } from "./tickets.ts";
import { workBindings } from "./work.ts";

const servingBuild = "api";
// Runners refresh every minute. Allow a missed refresh and time for a retry.
const passLifetimeMs = 150_000;

/**
 * The operations on items. Without `PGHOST` there are none. With it the database must work, and the installation must
 * have an owner, or the process stops.
 */
export async function openItems(
  env: NodeJS.ProcessEnv,
  tracker: OpenTracker,
  { approvalCode, passthrough }: { readonly approvalCode: boolean; readonly passthrough: ProjectId | undefined },
  now = () => performance.now(),
) {
  const ready = projectReadiness(env, passthrough);
  if (env.PGHOST === undefined) return undefined;
  const login = await databaseLogin(env);
  const owner = await logins.owner().catch(() => {
    throw new StartError("The logins in FACTORY_LOGIN_ROOT can't be read");
  });
  // A standalone program login may name its one project through the switch alone.
  const projects = new Set<string>(
    env.FACTORY_PROJECTS === undefined && passthrough ? [passthrough] : parseRunnerProjects(env.FACTORY_PROJECTS),
  );
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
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
  const { db: database, close } = await openDatabase(login, 8);
  // An update drains the listed projects. A grant elsewhere must never let a start bypass it.
  const db: Pick<typeof database, "resolveScope" | "listProjects"> = {
    async resolveScope(caller, ref, sponsor) {
      if (!projects.has(ref)) return { ok: false, error: "not_found" };
      return database.resolveScope(caller, ref, sponsor);
    },
    async listProjects(caller) {
      return (await database.listProjects(caller)).filter((id) => projects.has(id));
    },
  };
  const source = await projectSource(tracker, db, env).catch(async (error: unknown) => {
    await close();
    throw error;
  });
  // Only approvals and a program's own receipts go through this.
  const approving = programReach(db, owner, passthrough, ready);
  const files = data === undefined ? undefined : fsArtifactStore({ root: join(data, "artifacts") });
  const bindings = [
    ...admissionBindings(db, servingBuild),
    ...resultBindings(db, files, servingBuild),
    ...intakeBindings({ db, servingBuild, source, ready, passed, researchAvailable: !!files }),
    ...workBindings(db, servingBuild),
    ...talkBindings(db, servingBuild),
    ...spendBindings(db),
    ...stepBindings(db, servingBuild),
    ...commandBindings(approving),
    ...ticketBindings(db, source),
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
          passthrough: passthrough !== undefined,
          credentials: () => readApprovalCode(env),
          files,
          servingBuild,
        })
      : []),
  ];
  // Clients choose among these. A project has no stored name, so its ID stands in for one.
  const visibleProjects: VisibleProjects = async (caller) =>
    (await approving.listProjects(caller)).map((projectId) => ({ projectId, name: `project-${projectId}` }));
  return { bindings, checks, checked, visibleProjects, close };
}
