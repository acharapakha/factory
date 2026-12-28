// Local owner command. Probe only the target stored by the broker for this operation, and take an answer about a found push.
import { openForOwner } from "../../apps/api/src/bindings/commands.ts";
import { databaseLogin, openDatabase } from "../../apps/api/src/bindings/database.ts";
import { clientAuth } from "../../apps/api/src/bindings/logins.ts";
import { clock } from "../../apps/worker/src/bindings/activities.ts";
import { githubCodeHost } from "../../packages/connectors/github/src/index.ts";
import { validateId, validateProjectId } from "../../packages/contracts/src/index.ts";
import { answerFoundPush, readRecovery, recoverShipment } from "../../packages/features/broker/src/activities/index.ts";
import { githubRepository } from "../../packages/features/projects/src/api/index.ts";
import { readProjectSetup } from "../../packages/platform-db/src/index.ts";
import { recheckText } from "./recheck-text.ts";

async function recheck(env: NodeJS.ProcessEnv) {
  const [projectId, operationId, word, commit] = process.argv.slice(2);
  if (!validateProjectId(projectId) || !validateId(operationId)) throw new Error();
  const answer = (word === "accept" || word === "by-hand") && commit ? ({ answer: word, commit } as const) : undefined;
  if (word !== undefined && !answer) throw new Error();
  const token = env.FACTORY_TOKEN ?? "";
  delete env.FACTORY_TOKEN;
  const login = await clientAuth(token).authenticate();
  if (!login.ok) throw new Error();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  try {
    const context = await openForOwner(db, login.value, projectId);
    if (!context) throw new Error();
    const [target, ...others] = (await readProjectSetup(context))?.setup.configuration.repos ?? [];
    const place = target && githubRepository(target);
    if (!target || !place || others.length) throw new Error();
    const { hostname, account, repo } = place;
    const host = githubCodeHost({ gh: { hostname, account, allowedRepos: [repo] } });
    try {
      const deps = {
        host,
        clock,
        context,
        connectorInstanceId: target.codeHostInstanceId,
        repositories: [{ ...repo, defaultBranch: target.baseRef }],
      };
      const before = await readRecovery(context, operationId);
      const outcome = await (answer ? answerFoundPush(deps, operationId, answer) : recoverShipment(deps, operationId));
      const { state, observations, found } = await readRecovery(context, operationId);
      const changed = state !== before.state;
      const recorded = changed || observations !== before.observations;
      return { outcome, text: recheckText([projectId, operationId], outcome, { changed, recorded, found, answer }) };
    } finally {
      await host.dispose();
    }
  } finally {
    await close();
  }
}

try {
  const { outcome, text } = await recheck(process.env);
  console.log(text);
  if (outcome !== "settled") process.exitCode = 1;
} catch {
  console.error("Could not verify the operation. Check the owner login, project and ended item.");
  process.exitCode = 1;
}
