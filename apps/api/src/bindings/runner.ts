import {
  activityBuffer,
  type HostQuestions,
  hostStore,
  outputBuffer,
  serveHostQuestions,
} from "@acharapakha/factory-features/session/api";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { databaseLogin, gateway, openDatabase, optionalPort, POOLS, StartError } from "./database.ts";
import type { ProjectReadiness } from "./readiness.ts";
import { runnerKey } from "./scan.ts";
import { runPrices } from "./spend.ts";

/** Both HTTP addresses use the same window of live activity. */
export function runnerSettings(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env, "FACTORY_RUNNER_PORT");
  if (port === undefined) return undefined;
  return { port, activity: activityBuffer(), output: outputBuffer() };
}

/**
 * Answers the runner's questions about live runs on their own loopback port, for the holder of the key in
 * `runner/key`. Without `FACTORY_RUNNER_PORT` there is no such address. Its connections are its own, so many tool
 * calls of agents can't hold up the check of a live run.
 */
export async function startRunnerAnswers(
  env: NodeJS.ProcessEnv,
  { configured, served }: ProjectReadiness,
  checked?: HostQuestions["checked"],
  settings = runnerSettings(env),
  split?: Parameters<typeof hostStore>[0]["split"],
  roundScope?: Parameters<typeof hostStore>[0]["roundScope"],
  ticket?: Parameters<typeof hostStore>[0]["ticket"],
  pendingSplit?: Parameters<typeof hostStore>[0]["pendingSplit"],
) {
  if (!settings) return undefined;
  if (!served) throw new StartError("FACTORY_PROJECTS must name at least one project");
  const { port, activity, output } = settings;
  const projectIds = new Set([...configured, ...served()]);
  const key = await runnerKey(env);
  const principal = gateway(env);
  const login = await databaseLogin(env);
  const { db, ready, close } = await openDatabase(login, POOLS.runner);
  const observations = openRepositories({ ...login, ready, max: POOLS.observations });
  try {
    for (const projectId of projectIds) {
      if (!(await db.resolveScope(principal, projectId)).ok)
        throw new StartError(
          `The API cannot open project ${projectId}. Check FACTORY_PROJECTS and the project's setup.`,
        );
    }
    const stores = () =>
      new Map<string, HostQuestions>(
        served().map((projectId) => [
          projectId,
          hostStore({
            db,
            principal,
            projectId,
            checked,
            modelPrices: runPrices.models,
            ...(split && { split }),
            ...(pendingSplit && { pendingSplit }),
            ...(roundScope && { roundScope }),
            ...(ticket && { ticket }),
            activity,
            output,
            observations,
          }),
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
