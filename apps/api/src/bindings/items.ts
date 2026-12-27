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

/**
 * The operations on items. Without `PGHOST` there are none. With it the database must work, and the installation must
 * have an owner, or the process stops.
 */
export async function openItems(
  env: NodeJS.ProcessEnv,
  tracker: OpenTracker,
  { approvalCode, passthrough }: { readonly approvalCode: boolean; readonly passthrough: ProjectId | undefined },
) {
  const ready = projectReadiness(env, passthrough);
  if (env.PGHOST === undefined) return undefined;
  const login = await databaseLogin(env);
  const owner = await logins.owner().catch(() => {
    throw new StartError("The logins in FACTORY_LOGIN_ROOT can't be read");
  });
  // A standalone program login may name its one project through the switch alone.
  const archived = new Set(
    env.FACTORY_ARCHIVED_PROJECTS === undefined
      ? []
      : parseRunnerProjects(env.FACTORY_ARCHIVED_PROJECTS, "FACTORY_ARCHIVED_PROJECTS"),
  );
  const projects = new Set<string>(
    env.FACTORY_PROJECTS === undefined && (passthrough || archived.size)
      ? passthrough
        ? [passthrough]
        : []
      : parseRunnerProjects(env.FACTORY_PROJECTS),
  );
  for (const id of archived) {
    if (projects.has(id)) throw new StartError("An archived project cannot also be served for starts.");
    projects.add(id);
  }
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
  const checks = await openChecks(env, login.password);
  const passed = new Map<ProjectId, ReadonlySet<Digest>>();
  const checked: NonNullable<HostQuestions["checked"]> = async ({ projectId, passed: pins }) => {
    passed.set(projectId, new Set(pins));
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
  const configuredSource = await projectSource(tracker, db, env).catch(async (error: unknown) => {
    await close();
    throw error;
  });
  const source: typeof configuredSource = async (context) =>
    archived.has(context.projectId) ? undefined : configuredSource(context);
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
    (await approving.listProjects(caller)).map((projectId) => ({
      projectId,
      name: `project-${projectId}`,
      archived: archived.has(projectId),
    }));
  return { bindings, checks, checked, visibleProjects, archived, close };
}
