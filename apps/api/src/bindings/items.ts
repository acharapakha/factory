import { isAbsolute, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import { admissionBindings } from "./admission.ts";
import { approvalBindings } from "./approvals.ts";
import type { VisibleProjects } from "./capabilities.ts";
import { commandBindings } from "./commands.ts";
import { databaseLogin, openDatabase, StartError } from "./database.ts";
import { intakeBindings } from "./intake.ts";
import { logins } from "./logins.ts";
import { programReach } from "./program-reach.ts";
import { type OpenTracker, projectSource } from "./project-source.ts";
import { openChecks } from "./scan.ts";
import { spendBindings } from "./spend.ts";
import { readApprovalCode } from "./step-up.ts";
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
  if (env.PGHOST === undefined) return undefined;
  const login = await databaseLogin(env);
  const owner = await logins.owner().catch(() => {
    throw new StartError("The logins in FACTORY_LOGIN_ROOT can't be read");
  });
  const project = env.FACTORY_PROJECTS?.trim();
  if (!validateProjectId(project) || !formats.uuid(project))
    throw new StartError("FACTORY_PROJECTS must name the one project served by the API");
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
  const checks = await openChecks(env);
  const source = await projectSource(tracker);
  const { db: database, close } = await openDatabase(login, 8);
  // A grant on another project must never let a start bypass this project's drain.
  const db: Pick<typeof database, "resolveScope" | "listProjects"> = {
    async resolveScope(caller, ref, sponsor) {
      if (ref !== project) return { ok: false, error: "not_found" };
      return database.resolveScope(caller, ref, sponsor);
    },
    async listProjects(caller) {
      return (await database.listProjects(caller)).filter((id) => id === project);
    },
  };
  // Only approvals and a program's own receipts go through this.
  const approving = programReach(db, owner, passthrough);
  const bindings = [
    ...admissionBindings(db, servingBuild),
    ...intakeBindings({ db, servingBuild, source }),
    ...workBindings(db, servingBuild),
    ...spendBindings(db),
    ...commandBindings(approving),
    ...ticketBindings(db, source),
    // Before the first login there is nobody who could approve.
    ...(owner
      ? approvalBindings({
          repositories: approving,
          owner,
          approvalCode,
          passthrough: passthrough !== undefined,
          credentials: () => readApprovalCode(env),
          files: data === undefined ? undefined : fsArtifactStore({ root: join(data, "artifacts") }),
          servingBuild,
        })
      : []),
  ];
  // Clients choose among these. A project has no stored name, so its ID stands in for one.
  const visibleProjects: VisibleProjects = async (caller) =>
    (await approving.listProjects(caller)).map((projectId) => ({ projectId, name: `project-${projectId}` }));
  return { bindings, checks, visibleProjects, close };
}
