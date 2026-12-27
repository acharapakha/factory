import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import {
  activityBuffer,
  type HostQuestions,
  hostStore,
  serveHostQuestions,
} from "@acharapakha/factory-features/session/api";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { databaseLogin, gateway, openDatabase, optionalPort, StartError } from "./database.ts";
import { runnerKey } from "./scan.ts";

export function parseRunnerProjects(raw: string | undefined): readonly ProjectId[] {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) throw new StartError("FACTORY_PROJECTS must name at least one project");
  const projectIds: ProjectId[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(",")) {
    const projectId = part.trim();
    if (!validateProjectId(projectId) || !formats.uuid(projectId))
      throw new StartError("FACTORY_PROJECTS names an invalid projectId");
    if (seen.has(projectId)) throw new StartError("FACTORY_PROJECTS names a project more than once");
    seen.add(projectId);
    projectIds.push(projectId);
  }
  return projectIds;
}

/** Both HTTP addresses use the same project list and the same window of live activity. */
export function runnerSettings(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env, "FACTORY_RUNNER_PORT");
  if (port === undefined) return undefined;
  return { port, projectIds: parseRunnerProjects(env.FACTORY_PROJECTS), activity: activityBuffer() };
}

/**
 * Answers the runner's questions about live runs on their own loopback port, for the holder of the key in
 * `runner/key`. Without `FACTORY_RUNNER_PORT` there is no such address. Its connections are its own, so many tool
 * calls of agents can't hold up the check of a live run.
 */
export async function startRunnerAnswers(
  env: NodeJS.ProcessEnv,
  checked?: HostQuestions["checked"],
  settings = runnerSettings(env),
) {
  if (!settings) return undefined;
  const { port, projectIds, activity } = settings;
  const key = await runnerKey(env);
  const principal = gateway(env);
  const login = await databaseLogin(env);
  const { db, ready, close } = await openDatabase(login, Math.min(8, Math.max(2, projectIds.length * 2)));
  const observations = openRepositories({ ...login, ready, max: 2 });
  try {
    for (const projectId of projectIds) {
      if (!(await db.resolveScope(principal, projectId)).ok)
        throw new StartError(
          `The API cannot open project ${projectId}. Check FACTORY_PROJECTS and the project's setup.`,
        );
    }
    const stores = new Map(
      projectIds.map((projectId) => [
        projectId,
        { ...hostStore({ db, principal, projectId, activity, observations }), ...(checked && { checked }) },
      ]),
    );
    const server = await serveHostQuestions(stores, key, port);
    return {
      url: server.url,
      async close() {
        await server.close();
        await Promise.all([observations.close(), close()]);
      },
    };
  } catch (error) {
    await Promise.all([observations.close(), close()]);
    throw error;
  }
}
