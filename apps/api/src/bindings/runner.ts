import { validateProjectId } from "@acharapakha/factory-contracts";
import { hostStore, serveHostQuestions } from "@acharapakha/factory-features/session/api";
import { databaseLogin, gateway, openDatabase, optionalPort, StartError } from "./database.ts";
import { runnerKey } from "./scan.ts";

/**
 * Answers the runner's questions about live runs on their own loopback port, for the holder of the key in
 * `runner/key`. Without `FACTORY_RUNNER_PORT` there is no such address. Its connections are its own, so many tool
 * calls of agents can't hold up the check of a live run.
 */
export async function startRunnerAnswers(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env, "FACTORY_RUNNER_PORT");
  if (port === undefined) return undefined;
  const projectId = env.FACTORY_PROJECTS?.trim();
  if (!validateProjectId(projectId)) throw new StartError("FACTORY_PROJECTS must name the runner's one project");
  const key = await runnerKey(env);
  const principal = gateway(env);
  const { db, close } = await openDatabase(await databaseLogin(env), 2);
  try {
    const server = await serveHostQuestions(hostStore({ db, principal, projectId }), key, port);
    return {
      url: server.url,
      async close() {
        await server.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
