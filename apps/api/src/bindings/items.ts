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
  const { db, close } = await openDatabase(await databaseLogin(env), 8);
  const bindings = [
    ...intakeBindings({ db, servingBuild, source }),
    ...workBindings(db, servingBuild),
    ...commandBindings(db),
  ];
  return { bindings, close };
}
