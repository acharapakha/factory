import { isAbsolute, join } from "node:path";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import type { Digest, ProjectId } from "@acharapakha/factory-contracts";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import { approvalBindings } from "./approvals.ts";
import type { VisibleProjects } from "./capabilities.ts";
import { commandBindings } from "./commands.ts";
import { databaseLogin, openDatabase, StartError } from "./database.ts";
import { intakeBindings } from "./intake.ts";
import { logins } from "./logins.ts";
import { programReach } from "./program-reach.ts";
import { type OpenTracker, projectSource } from "./project-source.ts";
import { runnerSettings } from "./runner.ts";
import { openChecks } from "./scan.ts";
import { spendBindings } from "./spend.ts";
import { readApprovalCode } from "./step-up.ts";
import { ticketBindings } from "./tickets.ts";
import { watchBindings } from "./watch.ts";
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
  const data = env.FACTORY_DATA_ROOT;
  if (data !== undefined && !isAbsolute(data)) throw new StartError("FACTORY_DATA_ROOT must be an absolute folder.");
  const checks = await openChecks(env);
  const passed = new Map<ProjectId, ReadonlySet<Digest>>();
  const checked: NonNullable<HostQuestions["checked"]> = async ({ projectId, passed: pins }) => {
    passed.set(projectId, new Set(pins));
    return true;
  };
  const source = await projectSource(tracker);
  const runner = runnerSettings(env);
  const { db, close } = await openDatabase(login, 8);
  // Only approvals and a program's own receipts go through this.
  const approving = programReach(db, owner, passthrough);
  const bindings = [
    ...intakeBindings({ db, servingBuild, source, passed }),
    ...workBindings(db, servingBuild),
    ...(runner ? watchBindings(db, runner) : []),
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
    (await approving.listProjects(caller)).map((projectId) => ({
      projectId,
      name: `project-${projectId}`,
      unavailable: runner && !runner.projectIds.includes(projectId) ? ["GetRunActivity"] : [],
    }));
  return { bindings, checks, checked, runner, visibleProjects, close };
}
