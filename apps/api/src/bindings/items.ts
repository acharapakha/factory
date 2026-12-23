import type { VisibleProjects } from "./capabilities.ts";
import { commandBindings } from "./commands.ts";
import { databaseLogin, openDatabase } from "./database.ts";
import { type IntakeSource, intakeBindings } from "./intake.ts";
import { workBindings } from "./work.ts";

const servingBuild = "api";

/** Nothing reads a project's setup yet, so every start is refused with `project_not_set_up`. */
const source = async (): Promise<IntakeSource | undefined> => undefined;

/** The operations on items. Without `PGHOST` there are none. With it the database must work, or the process stops. */
export async function openItems(env: NodeJS.ProcessEnv) {
  if (env.PGHOST === undefined) return undefined;
  const { db, close } = await openDatabase(await databaseLogin(env));
  const bindings = [
    ...intakeBindings({ db, servingBuild, source }),
    ...workBindings(db, servingBuild),
    ...commandBindings(db),
  ];
  // Clients choose among these. A project has no stored name, so its ID stands in for one.
  const visibleProjects: VisibleProjects = async (caller) =>
    (await db.listProjects(caller)).map((projectId) => ({ projectId, name: `project-${projectId}` }));
  return { bindings, visibleProjects, close };
}
