import { isAbsolute, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { approvalBindings } from "./approvals.ts";
import type { VisibleProjects } from "./capabilities.ts";
import { commandBindings, type Repositories } from "./commands.ts";
import { databaseLogin, openDatabase, StartError } from "./database.ts";
import { intakeBindings } from "./intake.ts";
import { logins } from "./logins.ts";
import { type OpenTracker, projectSource } from "./project-source.ts";
import { readApprovalCode } from "./step-up.ts";
import { workBindings } from "./work.ts";

const servingBuild = "api";

/**
 * The operations on items. Without `PGHOST` there are none. With it the database must work, and the installation must
 * have an owner, or the process stops.
 */
export async function openItems(
  env: NodeJS.ProcessEnv,
  tracker: OpenTracker,
  { approvalCode, passthrough }: { readonly approvalCode: boolean; readonly passthrough: boolean },
) {
  if (env.PGHOST === undefined) return undefined;
  const login = await databaseLogin(env);
  const owner = await logins.owner().catch(() => {
    throw new StartError("The logins in FACTORY_LOGIN_ROOT can't be read");
  });
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
  const source = await projectSource(tracker);
  const { db, close } = await openDatabase(login, 8);
  // With the mode on a program's login reaches the owner's projects, but only for approvals and its own receipts.
  const sponsor = passthrough ? owner : undefined;
  const approving: Repositories = { resolveScope: (principal, ref) => db.resolveScope(principal, ref, sponsor) };
  const bindings = [
    ...intakeBindings({ db, servingBuild, source }),
    ...workBindings(db, servingBuild),
    ...commandBindings(approving),
    // Before the first login there is nobody who could approve.
    ...(owner
      ? approvalBindings({
          repositories: approving,
          owner,
          approvalCode,
          passthrough,
          credentials: () => readApprovalCode(env),
          files: data === undefined ? undefined : fsArtifactStore({ root: join(data, "artifacts") }),
          servingBuild,
        })
      : []),
  ];
  // Clients choose among these. A project has no stored name, so its ID stands in for one.
  const visibleProjects: VisibleProjects = async (caller) =>
    (await db.listProjects(caller, sponsor)).map((projectId) => ({ projectId, name: `project-${projectId}` }));
  return { bindings, visibleProjects, close };
}
